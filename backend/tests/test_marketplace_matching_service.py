"""Offline tests of curriculum scope and the local catalog representation."""

from dataclasses import replace
import unittest
from unittest.mock import patch

from app.services import marketplace_matching_service as marketplace


class MarketplaceMatchingTests(unittest.TestCase):
    def setUp(self):
        self.matric = {"academic_level": "Matric", "country": "Pakistan"}

    def test_matric_direct_results_are_stage_specific_even_if_query_mentions_a_role(self):
        result = marketplace.analyze_marketplace(self.matric, mode="browse", limit=100)
        self.assertEqual(result["education_stage"], "school")
        self.assertEqual(result["country"], "PK")
        self.assertTrue(all(row["kind"] == "pathway" for row in result["results"]))
        self.assertIn("school-intermediate-pk", [row["id"] for row in result["results"]])

        result = marketplace.analyze_marketplace(self.matric, query="Biostatistics specialist", mode="match")
        self.assertNotIn("postgrad-biostatistics", [row["id"] for row in result["results"]])
        self.assertEqual(marketplace.analyze_marketplace(self.matric, kind="occupation")["match_count"], 0)

    def test_stage_policy_rejects_mislabeled_school_occupation_before_scoring(self):
        model, candidates, sources, version = marketplace._index()
        occupation = next(candidate for candidate in candidates if candidate.row["kind"] == "occupation")
        mistagged = replace(occupation, row={**occupation.row, "stages": ["school"]})
        with (
            patch.object(marketplace, "_index", return_value=(model, [mistagged], sources, version)),
            patch.object(marketplace, "_search_score", wraps=marketplace._search_score) as search_score,
        ):
            result = marketplace.analyze_marketplace(self.matric, query=occupation.row["title"], mode="browse")
            search_score.assert_not_called()
        self.assertEqual(result["eligible_count"], 0)

    def test_country_scope_and_catalog_mode_ignore_profile_for_ranking(self):
        profile = {**self.matric, "skills": ["CAD / Design"], "interests": ["How things work"]}
        pakistan = marketplace.analyze_marketplace(profile, limit=100, mode="browse")
        australia = marketplace.analyze_marketplace(profile, country="AU", limit=100, mode="browse")
        self.assertIn("school-dae-exploration", [row["id"] for row in pakistan["results"]])
        self.assertNotIn("school-dae-exploration", [row["id"] for row in australia["results"]])
        self.assertIn("school-vet-au", [row["id"] for row in australia["results"]])
        self.assertEqual(australia["country"], "AU")
        self.assertEqual(pakistan["scored_count"], 0)
        self.assertTrue(all(row["match_score"] is None and not row["evidence"] for row in pakistan["results"]))
        titles = [row["title"] for row in pakistan["results"]]
        self.assertEqual(titles, sorted(titles, key=str.casefold))

    def test_matric_profiles_get_distinct_pathways_and_explainable_fits(self):
        engineering = marketplace.analyze_marketplace({
            **self.matric, "favorite_subjects": ["Physics", "Maths"], "skills": ["Technical Drawing"],
            "interests": ["How things work"], "study_preference": "Career direction: Engineering",
        })
        health = marketplace.analyze_marketplace({
            **self.matric, "favorite_subjects": ["Biology", "Chemistry"], "interests": ["Biology & health", "Helping People"],
            "study_preference": "Career direction: Health & Science",
        })
        self.assertEqual(engineering["results"][0]["id"], "school-engineering-science")
        self.assertEqual(health["results"][0]["id"], "school-life-science")
        self.assertTrue(all(0 < row["match_score"] <= 100 and row["evidence"] for row in engineering["results"]))
        evidence = engineering["results"][0]["evidence"]
        self.assertIn({"type": "subject", "value": "Maths", "matched_term": "Mathematics"}, evidence)
        self.assertNotIn("Technical Drawing", engineering["results"][0]["skills_to_explore"])

    def test_exploring_and_cold_start_do_not_manufacture_scores(self):
        empty = marketplace.analyze_marketplace(self.matric)
        self.assertTrue(empty["needs_profile"])
        self.assertGreater(empty["eligible_count"], 0)
        self.assertEqual(empty["match_count"], 0)
        unknown = marketplace.analyze_marketplace({**self.matric, "skills": ["qxvzterm"]})
        self.assertTrue(unknown["needs_profile"])
        self.assertEqual(unknown["match_count"], 0)

        browse = marketplace.analyze_marketplace(None, mode="browse")
        self.assertEqual(browse["education_stage"], "exploring")
        self.assertTrue(browse["needs_profile"])
        self.assertGreater(browse["match_count"], 0)
        self.assertTrue(all(row["kind"] == "pathway" for row in browse["results"]))
        self.assertEqual(marketplace.analyze_marketplace(None, query="qxvzterm", mode="browse")["match_count"], 0)

    def test_missing_model_preserves_browse_without_using_a_rule_rank(self):
        profile = {**self.matric, "favorite_subjects": ["Biology", "Chemistry"]}
        with patch.object(marketplace, "load_matchmesh_ranker", return_value=None) as load_model:
            analysis = marketplace.analyze_marketplace(profile)
            self.assertEqual(analysis["method"]["status"], "unavailable")
            self.assertEqual(analysis["results"], [])
            catalog = marketplace.analyze_marketplace(profile, mode="browse")
            self.assertEqual(catalog["method"]["status"], "browse")
            self.assertTrue(catalog["results"])
            self.assertTrue(all(row["match_score"] is None and not row["evidence"] for row in catalog["results"]))
            load_model.assert_called_once()

    def test_trained_model_uses_eligible_knowledge_and_compares_route_types(self):
        business = marketplace.analyze_marketplace({
            **self.matric, "favorite_subjects": ["Economics", "Business Studies"],
            "skills": ["Bookkeeping", "Spreadsheet basics"], "interests": ["Entrepreneurship", "Bookkeeping"],
            "study_preference": "Career direction: Business",
        })
        self.assertEqual(business["method"]["status"], "trained")
        self.assertGreaterEqual(business["analysis"]["route_count"], 2)
        self.assertIn("school-icom-pk", [row["id"] for row in business["results"][:3]])
        self.assertTrue(all(row["why"] and row["source"]["url"] for row in business["results"][:3]))
        self.assertTrue(all(row["kind"] == "pathway" for row in business["results"]))

    def test_specialist_search_and_stable_pagination(self):
        profile = {"academic_level": "Undergraduate", "country": "US", "skills": ["User research", "Web development"]}
        focused = marketplace.analyze_marketplace(profile, query="web accessibility", mode="browse")
        self.assertEqual(focused["results"][0]["id"], "undergrad-accessibility")
        self.assertIsNotNone(focused["results"][0]["source"]["url"])

        all_results = marketplace.analyze_marketplace(profile, mode="browse", limit=100)
        first = marketplace.analyze_marketplace(profile, mode="browse", limit=4)
        second = marketplace.analyze_marketplace(profile, mode="browse", limit=4, offset=4)
        self.assertEqual(first["results"] + second["results"], all_results["results"][:8])
        selected = all_results["fields"][0]
        filtered = marketplace.analyze_marketplace(profile, field=selected["value"], mode="browse")
        self.assertEqual(filtered["fields"], first["fields"])
        self.assertEqual(filtered["match_count"], selected["count"])

    def test_stage_and_fit_ignore_unverified_marks(self):
        profile = {"academic_level": "Diploma / DAE", "country": "PK", "skills": ["Technical Drawing", "CAD / Design"],
                   "interests": ["Built environment"], "study_preference": "Education stream: Civil Technology"}
        first = marketplace.analyze_marketplace({**profile, "marks_cgpa": 3.5})
        second = marketplace.analyze_marketplace({**profile, "marks_cgpa": 90})
        self.assertEqual(first["education_stage"], "diploma")
        self.assertEqual(first["results"][0]["id"], "diploma-cad-bim")
        self.assertEqual(first["results"], second["results"])

    def test_local_model_weights_are_fitted_from_catalog_text_and_co_occurrence(self):
        corpus = [
            {"title": "Spectrometry calibration", "field": "Science", "description": "",
             "subjects": [], "skills": ["Spectrometry"], "interests": []},
            {"title": "Spectrometry standards", "field": "Science", "description": "",
             "subjects": [], "skills": ["Calibration"], "interests": []},
            {"title": "Field recording", "field": "Science", "description": "",
             "subjects": [], "skills": ["Mapping"], "interests": []},
        ]
        model = marketplace._CorpusModel(corpus)
        self.assertGreater(model.weights["mapping"], model.weights["science"])
        self.assertNotIn("calibration", model.vector(["spectrometry"]))
        self.assertIn("calibration", model.vector(["spectrometry"], expand=True))
        self.assertEqual(model.vector(["qxvzterm"], expand=True), {})


if __name__ == "__main__":
    unittest.main()
