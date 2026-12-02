"""Fit and evaluate MatchMesh from separately grouped relevance judgments."""

import argparse
from collections import Counter, defaultdict
from dataclasses import dataclass
from hashlib import sha256
from itertools import combinations, product
import json
from math import log2, sqrt, sumprod
from pathlib import Path

from app.services import marketplace_matching_service as market
from app.services.education_stage_service import education_stage
from app.services.matchmesh_ranker import (
    FEATURE_NAMES, FEATURE_VERSION, MODEL_PATH, MatchMeshRanker, load_matchmesh_ranker, sigmoid,
)
from ml.train_career_ranker import _average_metrics, _profile_metrics


DATASET = Path(__file__).resolve().parent / "data" / "matchmesh_judgments.json"
SPLITS = ("train", "validation", "test")
# Historical MatchMesh text rank. Kept here for offline comparison only.
BASELINE_WEIGHTS = (0.23, 0.32, 0.31, 0.14)


@dataclass(frozen=True)
class Judgment:
    entry_id: str
    title: str
    label: int
    features: tuple[float, ...]
    baseline: float
    grounded: bool


@dataclass(frozen=True)
class Case:
    scenario_id: str
    group_id: str
    stage: str
    country: str | None
    judgments: tuple[Judgment, ...]


def _baseline(features, vectors, evidence):
    available = sum(weight for index, weight in enumerate(BASELINE_WEIGHTS) if market.CHANNELS[index] in vectors)
    affinities = [max(features[index + 1], 0.72 * features[index + 2]) for index in range(0, 16, 4)]
    affinities[-1] = max(affinities[-1], 0.85 * features[16])
    score = sum(a * w for a, w in zip(affinities, BASELINE_WEIGHTS)) / available * (0.8 + 0.2 * available) if available else 0.0
    return score if score >= 0.15 and evidence else 0.0


def load_cases(dataset):
    model, candidates, _, _ = market._index()
    by_id = {candidate.row["id"]: candidate for candidate in candidates}
    groups = {}
    scenarios = set()
    profiles = {}
    splits = defaultdict(list)
    for row in dataset["cases"]:
        split, scenario, group = row["split"], row["scenario_id"], row["group_id"]
        if split not in SPLITS or not group or not scenario or scenario in scenarios or groups.setdefault(group, split) != split:
            raise ValueError(f"Invalid or overlapping scenario split: {scenario}")
        scenarios.add(scenario)
        profile = row["profile"]
        fingerprint = json.dumps(profile, sort_keys=True)
        if profiles.setdefault(fingerprint, group) != group:
            raise ValueError(f"Duplicate profile in different scenario families: {scenario}")
        stage = education_stage(profile.get("academic_level"))
        country = market._scope(profile.get("country"))
        signals, _ = market._profile_signals(profile)
        vectors = market._profile_vectors(model, signals)
        judgments = []
        for entry_id, label in row["judgments"].items():
            candidate = by_id.get(entry_id)
            if type(label) is not int or not 0 <= label <= 3 or not candidate or not market._eligible(candidate, stage, country):
                raise ValueError(f"Invalid judged option: {scenario}/{entry_id}")
            features, evidence = market._fit_features(model, signals, vectors, candidate, stage)
            judgments.append(Judgment(entry_id, candidate.row["title"], label, tuple(features),
                                      _baseline(features, vectors, evidence), bool(evidence)))
        grades = {judgment.label for judgment in judgments}
        if len(grades) < 2 or max(grades) < 2 or min(grades) >= 2:
            raise ValueError(f"Case needs relevant and weak alternatives: {scenario}")
        splits[split].append(Case(scenario, group, stage, country, tuple(judgments)))
    if any(not splits[split] for split in SPLITS):
        raise ValueError("Training, validation, and test cases are all required.")
    return splits


def _weighted_examples(cases, *, balance_stages):
    pointwise = []
    pairwise = []
    stage_counts = Counter(case.stage for case in cases)
    case_weights = [1 / sqrt(stage_counts[case.stage]) if balance_stages else 1.0 for case in cases]
    total_weight = sum(case_weights)
    for case, case_weight in zip(cases, case_weights, strict=True):
        weight = case_weight / total_weight
        for row in case.judgments:
            pointwise.append((row.features, row.label / 3, weight / len(case.judgments)))
        pairs = [(higher, lower) for higher, lower in combinations(sorted(case.judgments, key=lambda row: -row.label), 2)
                 if higher.label != lower.label]
        total_gap = sum(higher.label - lower.label for higher, lower in pairs)
        for higher, lower in pairs:
            difference = tuple(a - b for a, b in zip(higher.features, lower.features, strict=True))
            pairwise.append((difference, weight * (higher.label - lower.label) / total_gap))
    return pointwise, pairwise


def fit(cases, *, penalty, pair_strength, balance_stages=False, steps=280):
    pointwise, pairwise = _weighted_examples(cases, balance_stages=balance_stages)
    weights = [0.0] * len(FEATURE_NAMES)
    intercept = 0.0
    for _ in range(steps):
        gradient = [penalty * weight for weight in weights]
        intercept_gradient = 0.0
        for features, target, importance in pointwise:
            score = sigmoid(intercept + sumprod(weights, features))
            residual = (score - target) * importance
            intercept_gradient += residual
            for index, value in enumerate(features):
                gradient[index] += residual * value
        if pair_strength:
            for difference, importance in pairwise:
                margin = sumprod(weights, difference)
                residual = pair_strength * importance * sigmoid(-margin)
                for index, value in enumerate(difference):
                    gradient[index] -= residual * value
        intercept -= 0.6 * intercept_gradient
        weights = [weight - 0.6 * change for weight, change in zip(weights, gradient)]
    return MatchMeshRanker(tuple(weights), intercept, 0.5, "1.1.0")


def _rank_key(scored_row):
    fit, row = scored_row
    return -fit, row.title.casefold(), row.entry_id


def evaluate(cases, score):
    metrics = []
    for case in cases:
        labels = [row.label for _, row in sorted(((score(row), row) for row in case.judgments), key=_rank_key)]
        metrics.append({**_profile_metrics(labels), "best_label_at_1": int(labels[0] == max(labels))})
    return _average_metrics(metrics)


def select_minimum_fit(cases, ranker):
    scores = {row: ranker.predict(row.features) for case in cases for row in case.judgments}

    def quality(threshold):
        metrics = evaluate_grounded(cases, scores.__getitem__, threshold)
        return metrics["ndcg_at_3"], metrics["best_label_at_1"], metrics["precision_at_3"], threshold

    return max((n / 100 for n in range(10, 91)), key=quality)


def evaluate_grounded(cases, score, threshold):
    def dcg(labels):
        return sum((2 ** label - 1) / log2(index + 2) for index, label in enumerate(labels[:3]))

    records = []
    for case in cases:
        scored = [(score(row), row) for row in case.judgments if row.grounded]
        recommendations = [row.label for fit, row in sorted(scored, key=_rank_key) if fit >= threshold]
        expected = [row.label for row in case.judgments]
        relevant = sum(label >= 2 for label in recommendations[:3])
        records.append({
            "ndcg_at_3": dcg(recommendations) / dcg(sorted(expected, reverse=True)),
            "recall_at_3": relevant / sum(label >= 2 for label in expected),
            "precision_at_3": relevant / min(3, len(recommendations)) if recommendations else 0.0,
            "profiles_with_matches": int(bool(recommendations)),
            "best_label_at_1": int(bool(recommendations) and recommendations[0] == max(expected)),
        })
    return _average_metrics(records)


def train(dataset_path, output, reference_path=None):
    dataset_text = dataset_path.read_text(encoding="utf-8")
    dataset = json.loads(dataset_text)
    cases = load_cases(dataset)
    trials = []
    for penalty, pair_strength, balance in product((0.003, 0.02, 0.08, 0.2), (0.0, 0.5, 1.0), (False, True)):
        model = fit(cases["train"], penalty=penalty, pair_strength=pair_strength, balance_stages=balance)
        threshold = select_minimum_fit(cases["validation"], model)
        metrics = evaluate_grounded(cases["validation"], lambda row: model.predict(row.features), threshold)
        quality = (metrics["ndcg_at_3"], metrics["best_label_at_1"], metrics["precision_at_3"])
        trials.append((quality, penalty, pair_strength, balance, model, threshold))
    _, penalty, pair_strength, balance, ranker, minimum_fit = max(trials, key=lambda trial: trial[0])
    catalog_digest = market._catalog_digest()
    reference = load_matchmesh_ranker(catalog_digest, reference_path) if reference_path else None
    if reference_path and reference is None:
        raise ValueError("The reference ranker must match the current catalog and feature schema.")

    def compare(sample):
        if not sample:
            return None
        comparison = {
            "catalog_text_baseline": evaluate(sample, lambda row: row.baseline),
            "trained": evaluate(sample, lambda row: ranker.predict(row.features)),
            "catalog_text_baseline_with_evidence_and_threshold": evaluate_grounded(sample, lambda row: row.baseline, 0.15),
            "trained_with_evidence_and_threshold": evaluate_grounded(sample, lambda row: ranker.predict(row.features), minimum_fit),
        }
        if reference:
            score = lambda row: reference.predict(row.features)
            comparison["reference"] = evaluate(sample, score)
            comparison["reference_with_evidence_and_threshold"] = evaluate_grounded(sample, score, reference.minimum_fit)
        return comparison

    artifact = {
        "model_version": ranker.version, "feature_version": FEATURE_VERSION, "features": list(FEATURE_NAMES),
        "catalog_sha256": catalog_digest, "dataset_sha256": sha256(dataset_text.encode()).hexdigest(),
        "dataset_version": dataset["dataset_version"], "weights": list(ranker.weights),
        "intercept": ranker.intercept, "minimum_fit": minimum_fit,
        "training": {"l2_penalty": penalty, "pairwise_strength": pair_strength, "balance_stages": balance,
                     "splits": {split: {"profiles": len(group), "scenario_families": len({case.group_id for case in group}),
                                        "judgments": sum(len(case.judgments) for case in group),
                                        "stages": dict(Counter(case.stage for case in group))} for split, group in cases.items()}},
        "evaluation": {"scope": "Explicitly judged options for synthetic profiles",
                       "validation": compare(cases["validation"]), "test": compare(cases["test"]),
                       "school_test": compare([case for case in cases["test"] if case.stage == "school"])},
    }
    if reference:
        artifact["evaluation"]["reference_model"] = {
            "version": reference.version,
            "sha256": sha256(reference_path.read_text(encoding="utf-8").encode("utf-8")).hexdigest(),
        }
    output.parent.mkdir(parents=True, exist_ok=True)
    temporary = output.with_suffix(".tmp")
    temporary.write_text(json.dumps(artifact, indent=2) + "\n", encoding="utf-8")
    temporary.replace(output)
    return artifact


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dataset", type=Path, default=DATASET)
    parser.add_argument("--output", type=Path, default=MODEL_PATH)
    parser.add_argument("--reference", type=Path, help="Frozen compatible model for an offline comparison")
    args = parser.parse_args()
    artifact = train(args.dataset, args.output, args.reference)
    print(json.dumps({"output": str(args.output), "training": artifact["training"], "evaluation": artifact["evaluation"]}, indent=2))


if __name__ == "__main__":
    main()
