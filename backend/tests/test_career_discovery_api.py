"""Exercise discovery through FastAPI with synthetic profiles and mocked identity."""

from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import Mock, patch
from uuid import uuid4

import firebase_admin
from fastapi import FastAPI, Request
from fastapi.testclient import TestClient

with (
    patch.dict("os.environ", {"DATABASE_URL": "sqlite+pysqlite:///:memory:"}),
    patch("dotenv.load_dotenv"),
    patch.dict(firebase_admin._apps, {"[DEFAULT]": object()}),
):
    from app.routes import career_discovery_routes as routes


class CareerDiscoveryApiTests(TestCase):
    def setUp(self):
        self.db = Mock()
        self.student = SimpleNamespace(user_id=uuid4(), role="student", status="active")
        self.db.query.return_value.filter.return_value.first.return_value = self.student
        self.db.scalar.return_value = SimpleNamespace(
            academic_level="Matric", class_degree="Class 10", country="Pakistan",
            favorite_subjects=["Computer Science", "Mathematics"], weak_subjects=[],
            skills=["Programming"], interests=["Technology"], study_preference="",
        )
        app = FastAPI()
        app.include_router(routes.router)
        app.dependency_overrides[routes.get_db] = lambda: self.db
        self.app = app
        self.client = self.enterContext(TestClient(app))

    def sign_in(self):
        def identity(request: Request):
            return {"uid": request.headers["X-Test-Uid"]}

        self.app.dependency_overrides[routes.get_current_firebase_user] = identity

    def get(self, view, **params):
        return self.client.get(
            f"/career-discovery/{view}", params=params, headers={"X-Test-Uid": "synthetic-student"},
        )

    def test_requires_authentication_before_loading_student(self):
        self.assertEqual(self.get("matches").status_code, 401)
        self.db.query.assert_not_called()

    def test_only_active_students_may_read_discovery(self):
        self.sign_in()
        self.student.role = "admin"
        self.assertEqual(self.get("catalog").status_code, 403)
        self.student.role = "student"
        self.student.status = "blocked"
        self.assertEqual(self.get("matches").status_code, 403)
        self.db.scalar.assert_not_called()

    def test_reads_current_student_and_keeps_matric_results_at_school_stage(self):
        self.sign_in()
        response = self.get("matches", academic_level="Postgraduate", user_id=str(uuid4()))
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["Cache-Control"], "private, no-store")
        statement = self.db.scalar.call_args.args[0]
        self.assertIn("student_profiles.user_id =", str(statement.whereclause))
        self.assertEqual(list(statement.compile().params.values()), [self.student.user_id])
        payload = response.json()
        self.assertEqual(payload["education_stage"], "school")
        self.assertTrue(payload["results"])
        self.assertTrue(all(row["kind"] == "pathway" for row in payload["results"]))

    def test_browse_is_stage_safe_and_profile_scores_are_private_to_analysis(self):
        self.sign_in()
        browse = self.get("catalog", limit=2)
        self.assertEqual(browse.status_code, 200)
        results = browse.json()["results"]
        self.assertEqual(len(results), 2)
        self.assertTrue(all(row.get("match_score") is None for row in results))
        occupations = self.get("catalog", country="US", kind="occupation").json()
        self.assertEqual(occupations["results"], [])

    def test_global_matches_are_private_and_use_the_saved_student_profile(self):
        self.assertEqual(self.get("global-occupations", matches_only=True).status_code, 401)
        self.sign_in()
        with patch.object(routes, "search_global_occupations", return_value={"results": []}) as search:
            response = self.get("global-occupations", matches_only="true", user_id=str(uuid4()))
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.headers["Cache-Control"], "private, no-store")
            self.assertIs(search.call_args.kwargs["profile"], self.db.scalar.return_value)
            self.assertIs(search.call_args.kwargs["matches_only"], True)
            self.student.status = "blocked"
            self.assertEqual(self.get("global-occupations").status_code, 403)
            search.assert_called_once()

    def test_saved_education_aliases_stay_in_their_stages(self):
        self.sign_in()
        for label, stage in (
            ("Matric / Technical", "school"), ("Grade 10", "school"), ("F.Sc", "senior_secondary"),
            ("Higher Secondary", "senior_secondary"), ("Graduation", "undergraduate"),
            ("Post graduation", "postgraduate"),
        ):
            with self.subTest(label=label):
                self.db.scalar.return_value.academic_level = label
                response = self.get("catalog")
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.json()["education_stage"], stage)

    def test_validates_paging_and_search_inputs(self):
        self.sign_in()
        for params in ({"limit": 37}, {"offset": -1}, {"query": "x" * 161}, {"kind": "degree"}):
            with self.subTest(params=params):
                self.assertEqual(self.get("catalog", **params).status_code, 422)
        self.db.scalar.assert_not_called()
