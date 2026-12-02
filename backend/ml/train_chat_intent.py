"""Fit the multilingual intent model used by the local chat router."""

import argparse
from collections import Counter, defaultdict
from dataclasses import asdict, dataclass
from hashlib import sha256
from itertools import product
import json
from math import log
from pathlib import Path

from app.services.chat_intent_service import (
    ClassificationHead, INTENTS, LANGUAGES, MODEL_FORMAT, MODEL_PATH,
    feature_vector, text_features, unit_vector, word_tokens,
)


DATASET_PATH = Path(__file__).resolve().parent / "data" / "chat_intents.json"
SPLITS = ("train", "validation", "test")
CHAR_WEIGHTS = (0.0, 0.15, 0.35, 0.65, 1.0)
TARGET_PRECISION = {"intent": 0.85, "language": 0.97}
CENTROID_LIMIT = 700


@dataclass(frozen=True)
class Example:
    text: str
    intent: str
    language: str


def load_examples(dataset):
    seen_groups = set()
    seen_messages = set()
    splits = {split: [] for split in SPLITS}
    for case in dataset["cases"]:
        group, split, intent, messages = (case[field] for field in ("group_id", "split", "intent", "messages"))
        if split not in splits or intent not in INTENTS or not isinstance(group, str) or not group.strip():
            raise ValueError(f"Invalid group, split or intent in {group!r}.")
        if group in seen_groups:
            raise ValueError(f"Duplicate scenario group {group!r}. Keep all language variants in one record.")
        if set(messages) != set(LANGUAGES):
            raise ValueError(f"Missing or invalid language in {group!r}.")
        seen_groups.add(group)
        for language, text in messages.items():
            fingerprint = tuple(word_tokens(text)) if isinstance(text, str) else ()
            if not fingerprint or fingerprint in seen_messages:
                raise ValueError(f"Missing or duplicate normalized message in {group!r}.")
            seen_messages.add(fingerprint)
            splits[split].append(Example(text, intent, language))
    if not all({row.intent for row in rows} == set(INTENTS) for rows in splits.values()):
        raise ValueError("Every split must contain every intent.")
    return splits


def fit_centroids(rows, char_weight, contrast):
    features = [text_features(row.text, char_weight) for row in rows]
    counts = Counter(key for vector in features for key in vector)
    idf = {key: round(1 + log((len(rows) + 1) / (count + 1)), 6) for key, count in sorted(counts.items())}
    vectors = [feature_vector(vector, idf) for vector in features]
    heads = {}
    for axis in ("intent", "language"):
        centroids = defaultdict(Counter)
        sizes = Counter(getattr(row, axis) for row in rows)
        aggregate = Counter()
        for row, vector in zip(rows, vectors, strict=True):
            centroids[getattr(row, axis)].update(vector)
            aggregate.update(vector)
        heads[axis] = {}
        for label, centroid in centroids.items():
            count = sizes[label]
            if axis == "intent" and contrast:
                centroid = {
                    key: centroid[key] / count - contrast * (total - centroid[key]) / (len(rows) - count)
                    for key, total in aggregate.items()
                }
            largest = sorted(centroid.items(), key=lambda item: (-abs(item[1]), item[0]))[:CENTROID_LIMIT]
            heads[axis][label] = {key: round(value, 7) for key, value in unit_vector(dict(largest)).items()}
    return idf, heads


def expected(row, axis):
    label = getattr(row, axis)
    return None if label == "other" else label


def measure(labels, predictions):
    pairs = list(zip(labels, predictions, strict=True))
    accepted = [(true, predicted) for true, predicted in pairs if predicted is not None]
    classes = set(labels) | set(predictions)
    correct = sum(true == predicted for true, predicted in pairs)
    by_class = []
    for label in classes:
        hits = sum(true == predicted == label for true, predicted in pairs)
        total = sum((true == label) + (predicted == label) for true, predicted in pairs)
        by_class.append(2 * hits / total)
    rejected = [predicted is None for true, predicted in pairs if true is None]
    return {
        "messages": len(pairs),
        "accuracy": round(correct / len(pairs), 6),
        "macro_f1": round(sum(by_class) / len(by_class), 6),
        "accepted": len(accepted),
        "accepted_precision": round(sum(true == predicted for true, predicted in accepted) / len(accepted), 6)
        if accepted else 0.0,
        "out_of_scope_rejection": round(sum(rejected) / len(rejected), 6) if rejected else None,
    }


def selected(row_scores, head):
    label, _ = head.select(row_scores)
    return None if label == "other" else label


def score_rows(head, rows, idf, char_weight):
    return [head.scores(feature_vector(text_features(row.text, char_weight), idf)) for row in rows]


def tune_head(axis, centroids, rows, idf, char_weight):
    labels = [expected(row, axis) for row in rows]
    scores = score_rows(ClassificationHead(centroids, 0, 0), rows, idf, char_weight)
    best = None
    for floor, margin in product((0.04, 0.07, 0.1, 0.14, 0.19, 0.25, 0.32), (0.0, 0.012, 0.026, 0.05, 0.08, 0.12)):
        head = ClassificationHead(centroids, floor, margin)
        result = measure(labels, [selected(row_scores, head) for row_scores in scores])
        precision, rejection = result["accepted_precision"], result["out_of_scope_rejection"] or 0.0
        enough_predictions = result["accepted"] >= len(rows) * 0.6
        safe_precision = precision >= TARGET_PRECISION[axis] and enough_predictions
        safe_rejection = rejection >= 2 / 3 if axis == "intent" else True
        quality = safe_precision and safe_rejection, precision, result["macro_f1"], rejection, floor, margin
        if best is None or quality > best[0]:
            best = quality, head
    return best


def evaluate(heads, rows, idf, char_weight):
    return {
        axis: measure([expected(row, axis) for row in rows], [
            selected(scores, head) for scores in score_rows(head, rows, idf, char_weight)
        ])
        for axis, head in heads.items()
    }


def train(data, output):
    raw = data.read_text(encoding="utf-8")
    dataset = json.loads(raw)
    rows = load_examples(dataset)
    trials = []
    for weight, contrast in product(CHAR_WEIGHTS, (0.0, 0.5, 1.0)):
        idf, centroids = fit_centroids(rows["train"], weight, contrast)
        tuned = {axis: tune_head(axis, head, rows["validation"], idf, weight) for axis, head in centroids.items()}
        quality = tuple(tuned[axis][0][:4] for axis in ("intent", "language"))
        trials.append((quality, weight, contrast, idf, {axis: pair[1] for axis, pair in tuned.items()}))
    _, weight, contrast, idf, heads = max(trials, key=lambda trial: trial[0])
    _, _, _, words_idf, words_heads = trials[0]
    summary = {
        "scope": "Authored fictional utterances grouped across languages by scenario",
        "dataset_version": dataset["dataset_version"],
        "dataset_sha256": sha256(raw.encode("utf-8")).hexdigest(),
        "validation_precision_target": TARGET_PRECISION,
        "selected": {"char_weight": weight, "contrast": contrast,
                     **{axis: {"min_similarity": head.min_similarity, "min_margin": head.min_margin}
                        for axis, head in heads.items()}},
        "splits": {split: {"messages": len(examples), "scenario_groups": len(examples) // len(LANGUAGES)}
                   for split, examples in rows.items()},
        "validation": evaluate(heads, rows["validation"], idf, weight),
        "test": evaluate(heads, rows["test"], idf, weight),
        "word_only_test": evaluate(words_heads, rows["test"], words_idf, 0.0),
        "test_by_language": {
            language: evaluate(heads, [row for row in rows["test"] if row.language == language], idf, weight)
            for language in LANGUAGES
        },
    }
    artifact = {"format": MODEL_FORMAT, "char_weight": weight, "contrast": contrast,
                **{axis: asdict(head) for axis, head in heads.items()}, "idf": idf, "evaluation": summary}
    output.parent.mkdir(parents=True, exist_ok=True)
    temporary = output.with_suffix(".tmp")
    temporary.write_text(json.dumps(artifact, ensure_ascii=False, sort_keys=True, separators=(",", ":")) + "\n",
                         encoding="utf-8")
    temporary.replace(output)
    return summary


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dataset", type=Path, default=DATASET_PATH)
    parser.add_argument("--output", type=Path, default=MODEL_PATH)
    args = parser.parse_args()
    print(json.dumps(train(args.dataset, args.output), indent=2))


if __name__ == "__main__":
    main()
