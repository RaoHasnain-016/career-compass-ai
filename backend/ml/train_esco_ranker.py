"""Train a pairwise occupation retriever from the pinned English ESCO archive.

From backend: python -m ml.train_esco_ranker --archive PATH_TO_ZIP
Only NumPy is required in addition to the application's training environment.
"""

import argparse
from collections import Counter, defaultdict
import gzip
from hashlib import sha256
import json
from math import log
from pathlib import Path
import random

import numpy as np

from app.services.marketplace_matching_service import _terms
from app.services.occupation_ranker import MODEL_PATH, MODEL_VERSION, phrase_key
from ml.sync_global_occupations import ARCHIVE_SHA256, read_catalog

FEATURES = ["coverage", "title", "alias", "description", "skill_frequency", "exact_skill"]


def make_index(records, withheld):
    postings = defaultdict(list)
    for i, row in enumerate(records):
        skill_terms = {_terms(label) for label in row["skills"] if _terms(label)} - {
            _terms(label) for label in withheld.get(i, ())
        }
        skills = Counter(word for label in skill_terms for word in set(label))
        title = set(_terms(row["title"]))
        aliases = set(_terms(" ".join(row["aliases"])))
        body = set(_terms(row["description"]))
        for word in title | aliases | body | skills.keys():
            features = (1, int(word in title), int(word in aliases), int(word in body),
                        min(1.0, log(1 + skills[word]) / log(6)), 0)
            postings[word].append((i, features))
        for label in skill_terms:
            postings[phrase_key(label)].append((i, (0, 0, 0, 0, 0, 1)))
    index = {}
    for word, rows in postings.items():
        ids, values = zip(*rows)
        index[word] = (np.asarray(ids), np.asarray(values, dtype=np.float32))
    return index


def query_features(labels, index, rarity, count):
    words = set(_terms(" ".join(labels)))
    phrases = {phrase_key(tokens) for label in labels if (tokens := _terms(label))}
    matrix = np.zeros((count, len(FEATURES)))
    overlap = np.zeros(count)
    mass = 0.0
    for word in sorted(words | phrases):
        if word not in index:
            continue
        ids, values = index[word]
        if word in words:
            overlap[ids] += 1
        if word in rarity:
            mass += rarity[word]
            matrix[ids] += values * rarity[word]
    return matrix / max(mass, 1e-9), overlap


def profile_queries(row, held_out):
    remaining = sorted(set(row["skills"]) - set(held_out))
    listed = random.Random(f"listed:{row['occupation_id']}").sample(remaining, 3)
    return {
        "unlisted": held_out,
        "mixed": [*listed[:2], held_out[0]],
        "listed": listed,
    }


def fit_weights(pairs):
    differences = np.asarray(pairs)
    weights = np.ones(len(FEATURES))
    for _ in range(240):
        margins = np.einsum("ij,j->i", differences, weights)
        gradient = np.einsum("i,ij->j", 1 / (1 + np.exp(np.clip(margins, -40, 40))), differences) / len(differences)
        weights = np.maximum(0, weights + 0.6 * (gradient - 0.008 * weights))
    return weights / weights.sum()


def retrieval_rank(scores, target):
    if scores[target] <= 0:
        return len(scores) + 1
    return int((scores > scores[target]).sum() + (scores[:target] == scores[target]).sum() + 1)


def train(archive, output):
    rows = {r["occupation_id"]: r for r in read_catalog(archive.read_bytes())}
    records = sorted(rows.values(), key=lambda r: (r["title"], r["occupation_id"]))
    ids = [r["occupation_id"] for r in records]
    n = len(records)
    # Entire occupations are held out of weight fitting. Query phrases are
    # removed from each occupation document throughout fitting and evaluation.
    groups = np.array([int(sha256(uid.encode()).hexdigest()[:8], 16) % 10 for uid in ids])
    test_ids = groups % 5 == 0
    valid_ids = groups == 1
    train_ids = ~(test_ids | valid_ids)
    withheld = {}
    for i, row in enumerate(records):
        if len(row["skills"]) >= 6:
            withheld[i] = random.Random(ids[i]).sample(sorted(row["skills"]), 3)
    index = make_index(records, withheld)
    rarity = {}
    for word, (positions, _) in index.items():
        df = int(train_ids[positions].sum())
        if df and df < train_ids.sum() * 0.5:
            rarity[word] = log(1 + train_ids.sum() / df)
    pairs, unlisted_pairs = [], []
    for i, labels in withheld.items():
        if not train_ids[i]:
            continue
        # Train on both catalog skill names and related terms not listed for the role.
        for cohort, example in profile_queries(records[i], labels).items():
            matrix, overlap = query_features(example, index, rarity, n)
            for signal in (overlap, matrix[:, 1:4].sum(axis=1), matrix[:, 4:].sum(axis=1)):
                signal[~train_ids] = -1
                signal[i] = -1
                negatives = np.argsort(-signal, kind="stable")[:4]
                differences = matrix[i] - matrix[negatives]
                pairs.extend(differences)
                if cohort == "unlisted":
                    unlisted_pairs.extend(differences)
    general_weights, related_weights = fit_weights(pairs), fit_weights(unlisted_pairs)
    blends = np.linspace(0, 1, 11)
    candidates = np.stack([(1 - blend) * general_weights + blend * related_weights for blend in blends], axis=1)
    validation_ranks = defaultdict(lambda: [[] for _ in blends])
    for i, labels in withheld.items():
        if not valid_ids[i]:
            continue
        for cohort, example in profile_queries(records[i], labels).items():
            matrix, _ = query_features(example, index, rarity, n)
            for ranks, scores in zip(validation_ranks[cohort], (matrix @ candidates).T):
                ranks.append(retrieval_rank(scores, i))
    # Give each profile type equal weight and prefer a model that also works
    # for students whose labels are not exact matches in the catalogue.
    by_cohort = np.array([[np.mean(1 / np.asarray(ranks)) for ranks in values]
                          for values in validation_ranks.values()])
    best = int((0.7 * by_cohort.mean(axis=0) + 0.3 * by_cohort.min(axis=0)).argmax())
    weights = candidates[:, best]
    ranks = defaultdict(lambda: {"overlap": [], "trained": []})
    for i, labels in withheld.items():
        if not test_ids[i]:
            continue
        for cohort, example in profile_queries(records[i], labels).items():
            matrix, overlap = query_features(example, index, rarity, n)
            for method, scores in [("overlap", overlap), ("trained", matrix @ weights)]:
                # Tie order matches the service's title/ID tie-break.
                ranks[cohort][method].append(retrieval_rank(scores, i))
    metrics = {
        cohort: {
            method: {f"top_{k}": round(sum(r <= k for r in values) / len(values), 4) for k in (1, 3, 10)}
            for method, values in methods.items()
        }
        for cohort, methods in ranks.items()
    }
    report = {"archive_sha256": ARCHIVE_SHA256, "occupation_count": n,
              "train_profiles": sum(bool(train_ids[i]) for i in withheld),
              "validation_occupations": sum(bool(valid_ids[i]) for i in withheld),
              "test_occupations": len(ranks["unlisted"]["trained"]), "training_pairs": len(pairs),
              "related_blend": float(blends[best]),
              "features": FEATURES,
              "weights": weights.tolist(), "evaluation": metrics,
              "benchmark": "Retrieve the source occupation among all English ESCO entries. Three synthetic profiles per held-out occupation: three removed labels, two listed and one removed, or three listed. No student outcomes."}
    # Rebuild production documents with all reviewed skill links after evaluation.
    full_index = make_index(records, {})
    packed = {}
    for word, (positions, values) in full_index.items():
        df = len(positions)
        if df >= n * 0.5:
            continue
        strengths = np.rint((values @ weights) * 1000).astype(int)
        mask = strengths > 0
        postings = np.column_stack((positions[mask], strengths[mask])).ravel().tolist()
        if postings:
            packed[word] = [round(log(1 + n / df), 6), postings]
    payload = {"version": MODEL_VERSION, "report": report, "ids": ids, "index": packed}
    data = json.dumps(payload, sort_keys=True, separators=(",", ":")).encode()
    output.write_bytes(gzip.compress(data, compresslevel=6, mtime=0))
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--archive", type=Path, required=True)
    parser.add_argument("--output", type=Path, default=MODEL_PATH)
    args = parser.parse_args()
    train(args.archive, args.output)
