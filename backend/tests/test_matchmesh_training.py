import json
import unittest

from ml.train_matchmesh import Case, DATASET, Judgment, evaluate_grounded, load_cases


class MatchMeshTrainingTests(unittest.TestCase):
    def test_dataset_keeps_scenario_families_disjoint_across_splits(self):
        data = json.loads(DATASET.read_text(encoding="utf-8"))
        cases = load_cases(data)
        groups = [{case.group_id for case in split} for split in cases.values()]
        self.assertEqual(sum(len(group) for group in groups), len(set().union(*groups)))
        self.assertEqual(
            {case.stage for case in cases["test"]},
            {"school", "senior_secondary", "diploma", "undergraduate", "postgraduate", "exploring"},
        )

    def test_identical_profile_cannot_be_added_under_another_family(self):
        data = json.loads(DATASET.read_text(encoding="utf-8"))
        duplicate = {
            **data["cases"][0],
            "scenario_id": "copy-of-training-profile",
            "group_id": "different-family",
            "split": "test",
        }
        data["cases"].append(duplicate)
        with self.assertRaisesRegex(ValueError, "Duplicate profile"):
            load_cases(data)

    def test_grounded_evaluation_uses_runtime_tiebreak_and_counts_abstention(self):
        case = Case("sample", "sample", "school", "PK", (
            Judgment("a", "Zebra", 0, (), 0.0, True),
            Judgment("z", "Alpha", 3, (), 0.0, True),
            Judgment("b", "Hidden", 2, (), 0.0, False),
        ))
        ranked = evaluate_grounded([case], lambda row: 0.5, 0.4)
        self.assertEqual(ranked["best_label_at_1"], 1.0)
        self.assertEqual(ranked["recall_at_3"], 0.5)

        abstained = evaluate_grounded([case], lambda row: 0.5, 0.6)
        self.assertEqual(abstained["best_label_at_1"], 0.0)
        self.assertEqual(abstained["profiles_with_matches"], 0.0)
