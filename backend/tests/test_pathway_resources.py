"""Exercise personalized resource discovery with synthetic students and no external APIs."""

from types import SimpleNamespace
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import Mock, patch
from uuid import uuid4

import firebase_admin
from fastapi import FastAPI
from fastapi.testclient import TestClient

with (
    patch.dict("os.environ", {"DATABASE_URL": "sqlite+pysqlite:///:memory:"}),
    patch("dotenv.load_dotenv"),
    patch.dict(firebase_admin._apps, {"[DEFAULT]": object()}),
):
    from app.routes import resource_routes as routes


class PathwayResourcesTests(TestCase):
    def setUp(self):
        self.db = Mock()
        self.account = SimpleNamespace(user_id=uuid4(), role="student", status="active")
        self.db.query.return_value.filter.return_value.first.return_value = self.account
        self.db.scalar.return_value = SimpleNamespace(
            academic_level="Matric", country="Pakistan", class_degree="Class 10",
            favorite_subjects=["Computer Science", "Mathematics"], weak_subjects=["Biology"],
            interests=["Software & apps", "Technology"], skills=["Programming"],
        )
        self.db.scalars.return_value = []
        self.app = FastAPI()
        self.app.include_router(routes.router)
        self.app.dependency_overrides[routes.get_db] = lambda: self.db
        self.client = self.enterContext(TestClient(self.app))
        self.video_lookup = self.enterContext(patch.object(routes, "recommend_video_courses", return_value=[]))

    def sign_in(self):
        self.app.dependency_overrides[routes.get_current_firebase_user] = lambda: {"uid": "synthetic-student"}

    def get_pathway(self, **params):
        return self.client.get("/resources/pathways", params={"live": False, **params})

    def test_guest_and_blocked_student_cannot_access_personalized_resources(self):
        self.assertEqual(self.get_pathway().status_code, 401)
        self.sign_in()
        self.account.status = "blocked"
        self.assertEqual(self.get_pathway().status_code, 403)
        self.db.scalar.assert_not_called()

    def test_defaults_to_ics_and_supplies_real_articles_without_a_career_record(self):
        self.sign_in()
        response = self.get_pathway()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["Cache-Control"], "private, no-store")
        data = response.json()
        self.assertIsNone(data["career"]["career_id"])
        self.assertEqual(data["pathway_id"], "school-ics-pk")
        self.assertIn("Data Analysis", data["missing_skills"])
        self.assertNotIn("Programming", data["missing_skills"])
        self.assertTrue(all(item["url"].startswith("https://") for item in data["recommended_resources"]))
        self.assertIn("Getting started with statistics", [item["title"] for item in data["recommended_resources"]])
        topics = self.video_lookup.call_args.args[3]
        self.assertIn("Mathematics", topics)
        self.assertFalse(self.video_lookup.call_args.kwargs["live"])

    def test_biology_articles_and_data_topics_follow_the_selected_branch(self):
        self.sign_in()
        medical = self.get_pathway(pathway_id="school-fsc-pre-medical-pk", stage_id="medical-degree-pk").json()
        computing = self.get_pathway(pathway_id="school-ics-pk", stage_id="bs-data-ai-pk").json()
        self.assertEqual(medical["career"]["title"], "MBBS or BDS")
        self.assertIn("Biology", medical["required_skills"])
        self.assertIn("The science of biology", [item["title"] for item in medical["recommended_resources"]])
        self.assertEqual(computing["stage_id"], "bs-data-ai-pk")
        self.assertIn("Probability", computing["missing_skills"])
        self.assertNotIn("Biology", computing["required_skills"])

    def test_rejects_unrelated_pathway_or_branch(self):
        self.sign_in()
        self.assertEqual(self.get_pathway(pathway_id="postgrad-ai-evaluation").status_code, 404)
        self.assertEqual(self.get_pathway(pathway_id="school-ics-pk", stage_id="medical-degree-pk").status_code, 404)
        self.video_lookup.assert_not_called()

    def test_incomplete_profile_returns_actionable_empty_state(self):
        self.sign_in()
        self.db.scalar.return_value = None
        self.assertEqual(self.get_pathway().json()["status"], "profile_needed")
        self.video_lookup.assert_not_called()

    def test_resource_changes_require_active_admin(self):
        self.assertEqual(self.client.delete(f"/resources/{uuid4()}").status_code, 401)
        self.sign_in()
        self.assertEqual(self.client.delete(f"/resources/{uuid4()}").status_code, 403)
        self.db.commit.assert_not_called()

    def test_direct_browser_link_loads_the_resources_screen(self):
        with TemporaryDirectory() as directory:
            index = Path(directory) / "index.html"
            index.write_text("<div id='root'></div>", encoding="utf-8")
            with patch.object(routes, "FRONTEND_INDEX", index):
                response = self.client.get("/resources?pathwayId=school-ics-pk", headers={"Accept": "text/html"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["Vary"], "Accept")
        self.assertIn("text/html", response.headers["content-type"])
        self.assertIn("id='root'", response.text)
        self.db.query.assert_not_called()
