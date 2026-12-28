from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import patch

from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.models.global_occupation_model import GlobalOccupation
from app.services import occupation_ranker
from app.services.global_occupation_service import search_global_occupations
from app.services.marketplace_matching_service import _terms


MODEL = {
    "version": occupation_ranker.MODEL_VERSION,
    "ids": ["software", "sales", "inactive", "old"],
    "index": {
        "test": [1.0, [0, 100, 1, 200]],
        "@test software": [2.0, [0, 1000, 2, 1000, 3, 1000]],
    },
}


class OccupationRankerTests(TestCase):
    def test_artifact_contains_real_catalogue_and_held_out_results(self):
        model = occupation_ranker.load_model()
        self.assertEqual(len(model["ids"]), 3039)
        self.assertEqual(len(set(model["ids"])), len(model["ids"]))
        self.assertGreater(model["report"]["test_occupations"], 500)
        self.assertEqual(occupation_ranker.rank_terms({"unrecognizable-signal"}), {})
        self.assertTrue(occupation_ranker.rank_terms(set(_terms("programming"))))

    def test_exact_skill_outweighs_a_generic_word(self):
        scores = occupation_ranker.rank_terms({"test", "@test software"}, MODEL)
        self.assertGreater(scores["software"][0], scores["sales"][0])
        self.assertEqual(scores["software"][1], ["test software", "test"])

    def test_invalid_artifact_does_not_break_browsing(self):
        occupation_ranker.load_model.cache_clear()
        self.addCleanup(occupation_ranker.load_model.cache_clear)
        with TemporaryDirectory() as temp, patch.object(occupation_ranker, "MODEL_PATH", Path(temp) / "missing.gz"):
            self.assertEqual(occupation_ranker.rank_terms({"software"}), {})


class GlobalOccupationSearchTests(TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite+pysqlite:///:memory:")
        self.addCleanup(self.engine.dispose)
        GlobalOccupation.__table__.create(self.engine)
        self.db = self.enterContext(Session(self.engine))
        for uid, title, version, active in (
            ("software", "Software tester", "1.2.1", True),
            ("sales", "Sales adviser", "1.2.1", True),
            ("inactive", "Inactive entry", "1.2.1", False),
            ("old", "Archive entry", "previous", True),
        ):
            self.db.add(GlobalOccupation(occupation_id=uid, source_uri=f"https://example.invalid/{uid}",
                                         title=title, source_version=version, active=active))
        self.db.commit()
        self.profile = SimpleNamespace(skills=["Test Software"], favorite_subjects=None, interests="")

    @patch("app.services.global_occupation_service.load_model", return_value=MODEL)
    def test_personalized_rank_search_pagination_and_version_gate(self, _):
        result = search_global_occupations(self.db, profile=self.profile, matches_only=True, limit=1)
        self.assertEqual([item["id"] for item in result["results"]], ["software"])
        self.assertEqual(result["ranking_model"], occupation_ranker.MODEL_VERSION)
        self.assertEqual(result["match_count"], 2)
        self.assertFalse(result["results"][0]["local_route_verified"])
        page = search_global_occupations(self.db, profile=self.profile, matches_only=True, limit=1, offset=1)
        self.assertEqual([item["id"] for item in page["results"]], ["sales"])
        filtered = search_global_occupations(self.db, profile=self.profile, query="tester", matches_only=True)
        self.assertEqual(filtered["match_count"], 1)

    @patch("app.services.global_occupation_service.load_model", return_value=None)
    def test_browse_and_no_evidence_states(self, model):
        browse = search_global_occupations(self.db, query="")
        self.assertEqual(browse["match_count"], 3)
        self.assertTrue(all(item["match_score"] is None for item in browse["results"]))
        self.assertEqual(search_global_occupations(self.db, matches_only=True)["results"], [])
        model.assert_not_called()
        matches = search_global_occupations(self.db, profile=self.profile, matches_only=True)
        self.assertEqual(matches["results"], [])
        self.assertTrue(matches["ranking_unavailable"])
