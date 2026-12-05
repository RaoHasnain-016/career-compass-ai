"""Verify study progression, what-if routes, and access to student recommendations."""

from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import Mock, patch
from uuid import uuid4

import firebase_admin
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.services import marketplace_matching_service as market
from app.services.pathway_plan_service import _graph, build_pathway_recommendations

with (
    patch.dict("os.environ", {"DATABASE_URL": "sqlite+pysqlite:///:memory:"}),
    patch("dotenv.load_dotenv"),
    patch.dict(firebase_admin._apps, {"[DEFAULT]": object()}),
):
    from app.routes import recommendation_routes as routes


COMPUTING_PROFILE = {
    "academic_level": "Matric",
    "class_degree": "Class 10",
    "country": "Pakistan",
    "favorite_subjects": ["Computer Science", "Mathematics"],
    "weak_subjects": ["Biology"],
    "interests": ["Software & apps", "Technology"],
    "skills": ["Programming"],
}


def walk(stages):
    for stage in stages:
        yield stage
        yield from walk(stage["branches"])


class PathwayRecommendationTests(TestCase):
    def test_matric_computing_starts_with_ics_and_branches_into_degrees(self):
        payload = build_pathway_recommendations(COMPUTING_PROFILE)
        best = payload["primary_paths"][0]
        self.assertEqual(payload["ranking_source"], "trained")
        self.assertEqual(best["id"], "school-ics-pk")
        self.assertTrue(best["why"])
        self.assertTrue(best["evidence"])
        prep, intermediate = best["stages"]
        self.assertEqual(prep["stage"], "Secondary school")
        self.assertNotIn("Programming", prep["skills"])
        self.assertIn("Programming", prep["recorded_skills"])
        self.assertEqual(prep["stage_code"], "school")
        self.assertEqual(intermediate["stage"], "Senior secondary")
        self.assertIn("Mathematics", intermediate["subjects"])
        self.assertEqual(
            {branch["id"] for branch in intermediate["branches"]},
            {"bs-cs-pk", "bs-se-pk", "bs-data-ai-pk", "bs-security-pk"},
        )
        for bachelor in intermediate["branches"]:
            self.assertEqual(bachelor["stage"], "Undergraduate study")
            self.assertTrue(bachelor["skills"] and bachelor["requirements"] and bachelor["sources"])
            self.assertTrue(bachelor["branches"][0]["outcomes"])

    def test_biology_what_if_has_conditions_without_changing_profile(self):
        original_weak_subjects = list(COMPUTING_PROFILE["weak_subjects"])
        payload = build_pathway_recommendations(COMPUTING_PROFILE)
        medical = next(row for row in payload["alternatives"] if row["id"] == "school-fsc-pre-medical-pk")
        self.assertIn("Biology", medical["requirements"][0])
        self.assertEqual(medical["plan"]["evidence"], [])
        self.assertIn("marked for improvement", medical["requirements"][0])
        self.assertNotIn(medical["id"], [row["id"] for row in payload["primary_paths"]])
        degree = next(node for node in walk(medical["plan"]["stages"]) if node["id"] == "medical-degree-pk")
        self.assertIn("MDCAT", degree["requirements"][0])
        self.assertIn("Chemistry", degree["requirements"][0])
        self.assertEqual(COMPUTING_PROFILE["weak_subjects"], original_weak_subjects)

    def test_country_scope_avoids_pakistani_admission_routes_elsewhere(self):
        payload = build_pathway_recommendations({**COMPUTING_PROFILE, "country": "India"})
        self.assertEqual(payload["country"], "IN")
        self.assertTrue(payload["primary_paths"])
        for plan in payload["primary_paths"]:
            self.assertTrue(all(not node["id"].endswith("-pk") for node in walk(plan["stages"])))
        self.assertFalse(payload["alternatives"])

    def test_diploma_has_applied_and_conditional_degree_outcomes(self):
        payload = build_pathway_recommendations({
            "academic_level": "Diploma / DAE", "country": "Pakistan",
            "favorite_subjects": ["Computer Science", "Networks"], "skills": ["Troubleshooting"],
            "interests": ["IT support", "Networking"], "study_preference": "Education stream: Computer / IT Technology",
        })
        best = payload["primary_paths"][0]
        self.assertEqual(best["id"], "diploma-it-support")
        self.assertEqual(best["stages"][0]["stage"], "Diploma or vocational training")
        nodes = {node["id"]: node for node in walk(best["stages"])}
        self.assertIn("IT support technician", nodes["technical-practice"]["outcomes"])
        self.assertIn("title on your diploma", nodes["dae-degree-pk"]["requirements"][0])

    def test_intermediate_data_profile_prioritizes_data_degree_branch(self):
        payload = build_pathway_recommendations({
            "academic_level": "Intermediate", "country": "Pakistan", "class_degree": "ICS",
            "favorite_subjects": ["Mathematics", "Statistics"], "skills": ["Data Analysis", "Python"],
            "interests": ["Data & AI", "Statistics"],
        })
        best = payload["primary_paths"][0]
        self.assertEqual(best["stages"][0]["stage"], "Senior secondary")
        self.assertEqual(best["stages"][-1]["branches"][0]["id"], "bs-data-ai-pk")

    def test_degree_students_get_career_outcomes_from_their_current_stage(self):
        for level, stage, course, direction, expected in (
            ("Bachelor", "Undergraduate study", "BS Computer Science", "Technology", "undergrad-software-development"),
            ("Master", "Postgraduate study", "MS Computer Science", "Advanced technical role", "postgrad-ai-evaluation"),
        ):
            with self.subTest(level=level):
                payload = build_pathway_recommendations({
                    "academic_level": level, "country": "Pakistan", "class_degree": course,
                    "favorite_subjects": ["Programming", "Machine Learning", "Data Science"], "skills": ["Programming", "Python"],
                    "interests": ["Software Engineering", "Machine Learning", "AI systems"],
                    "study_preference": f"Career direction: {direction} | Education stream: Computer Science",
                })
                best = payload["primary_paths"][0]
                self.assertEqual(best["id"], expected)
                self.assertEqual(best["stages"][0]["stage"], stage)
                self.assertEqual(best["stages"][-1]["stage"], "Career outcome")
                self.assertTrue(best["stages"][-1]["outcomes"])

    def test_missing_or_unsupported_profile_has_no_personalized_paths(self):
        missing = build_pathway_recommendations(None)
        self.assertEqual(missing["status"], "profile_needed")
        self.assertEqual(missing["primary_paths"], [])
        self.assertEqual(missing["alternatives"], [])
        with patch.object(market, "load_matchmesh_ranker", return_value=None):
            unavailable = build_pathway_recommendations(COMPUTING_PROFILE)
        self.assertEqual(unavailable["status"], "limited_evidence")
        self.assertEqual(unavailable["primary_paths"], [])

    def test_graph_references_are_scoped_and_acyclic(self):
        graph = _graph()
        _, indexed, _, _ = market._index()
        catalog = {candidate.row["id"]: candidate.row for candidate in indexed}

        def check(ident, country, stack=()):
            self.assertNotIn(ident, stack)
            self.assertTrue(country == "PK" or not ident.endswith("-pk"))
            node = graph["nodes"][ident]
            self.assertTrue(node["title"] and node["requirements"])
            self.assertTrue(all(source in graph["sources"] for source in node.get("sources", [])))
            for child in node.get("branches", []):
                check(child, country, (*stack, ident))

        for country, roots in graph["links"].items():
            for root, branches in roots.items():
                self.assertIn(root, catalog)
                for branch in branches:
                    check(branch, country)
        for scenarios in graph["alternatives"].values():
            for item in scenarios:
                root = catalog[item["root"]]
                self.assertIn(item["stage"], root["stages"])
                self.assertEqual(item["field"], root["field"])
                self.assertTrue(item["requirements"])
                self.assertTrue(all(ident in catalog for ident in item.get("related_to", [])))


class PathwayRecommendationApiTests(TestCase):
    def setUp(self):
        self.db = Mock()
        self.user = SimpleNamespace(user_id=uuid4(), role="student", status="active")
        self.db.query.return_value.filter.return_value.first.return_value = self.user
        self.db.scalar.return_value = SimpleNamespace(**COMPUTING_PROFILE)
        self.app = FastAPI()
        self.app.include_router(routes.router)
        self.app.dependency_overrides[routes.get_db] = lambda: self.db
        self.client = self.enterContext(TestClient(self.app))

    def test_requires_an_active_student(self):
        self.assertEqual(self.client.get("/recommendations/pathways").status_code, 401)
        self.app.dependency_overrides[routes.get_current_firebase_user] = lambda: {"uid": "test-student"}
        self.user.role = "admin"
        self.assertEqual(self.client.get("/recommendations/pathways").status_code, 403)
        self.user.role, self.user.status = "student", "blocked"
        self.assertEqual(self.client.get("/recommendations/pathways").status_code, 403)
        self.db.scalar.assert_not_called()

    def test_uses_own_profile_and_sends_private_cache_policy(self):
        self.app.dependency_overrides[routes.get_current_firebase_user] = lambda: {"uid": "test-student"}
        response = self.client.get(
            "/recommendations/pathways", params={"user_id": str(uuid4()), "country": "India"},
        )
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["Cache-Control"], "private, no-store")
        self.assertEqual(response.json()["country"], "PK")
        statement = self.db.scalar.call_args.args[0]
        self.assertEqual(list(statement.compile().params.values()), [self.user.user_id])
