"""Evaluate logged-free learning rankings using independently authored QA profiles."""
import argparse
import json
from math import log2
from pathlib import Path
from statistics import mean

from app.services.learning_service import foundation_courses, recommend_courses
from app.services.learning_sources import curated_courses


def discounted_gain(grades):
    return sum((2 ** grade - 1) / log2(rank + 2) for rank, grade in enumerate(grades))


def evaluate(catalog, profiles, k):
    rows = []
    returned = set()
    for case in profiles:
        labels = case["grades"]
        progress = case.get("progress", {})
        items = [{**item, "progress": progress.get(item["id"], {})} for item in catalog]
        signals = case["signals"]
        ranker = foundation_courses if case.get("cold_start") else recommend_courses
        top = ranker(items, signals)[:k]
        ordering = [item["id"] for item in top]
        grades = [labels.get(item_id, 0) for item_id in ordering]
        hits = len({item_id for item_id in ordering if labels.get(item_id, 0)})
        ideal = discounted_gain(sorted(labels.values(), reverse=True)[:k])
        returned.update(ordering)
        rows.append({
            "profile": case["id"],
            "retrieved": ordering,
            "precision_at_k": hits / k,
            "recall_at_k": hits / len(labels),
            "ndcg_at_k": discounted_gain(grades) / ideal if ideal else 0,
            "categories": len({item["category"] for item in top}),
            "duplicate_rate": (len(ordering) - len(set(ordering))) / len(ordering) if ordering else 0,
            "consistent": ordering == [item["id"] for item in ranker(list(reversed(items)), signals)[:k]],
        })
    return {
        "k": k,
        "catalog_size": len(catalog),
        "profiles": len(profiles),
        "precision_at_k": mean(row["precision_at_k"] for row in rows),
        "recall_at_k": mean(row["recall_at_k"] for row in rows),
        "ndcg_at_k": mean(row["ndcg_at_k"] for row in rows),
        "mean_unique_categories_at_k": mean(row["categories"] for row in rows),
        "coverage": len(returned) / len(catalog),
        "duplicate_rate": mean(row["duplicate_rate"] for row in rows),
        "consistent_profiles": sum(row["consistent"] for row in rows),
        "engagement_and_completion": "Not measured",
        "per_profile": rows,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--k", type=int, default=3)
    args = parser.parse_args()
    if args.k < 1:
        parser.error("--k must be positive")
    dataset = json.loads((Path(__file__).parent / "data" / "learning_evaluation.json").read_text(encoding="utf-8"))
    print(json.dumps(evaluate(curated_courses(), dataset["profiles"], args.k), indent=2))


if __name__ == "__main__":
    main()
