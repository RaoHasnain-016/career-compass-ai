"""Synthetic SQLite tests for the learning HTTP boundary and recommendation layer."""

import os
import unittest
from datetime import timedelta
from unittest.mock import patch

import firebase_admin
from fastapi import FastAPI, Header, HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

with (
    patch.dict(os.environ, {"DATABASE_URL": "sqlite+pysqlite:///:memory:"}),
    patch("dotenv.load_dotenv"),
    patch.dict(firebase_admin._apps, {"[DEFAULT]": object()}),
):
    from app.models.learning_model import LearningCourse, LearningPlan, LearningState
    from app.models.resource_model import LearningResource
    from app.models.user_model import User
    from app.routes import learning_routes as routes
    from app.services import learning_service as service
    from app.services import learning_studio as studio


class LearningHubApiTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite+pysqlite:///:memory:", connect_args={"check_same_thread": False}, poolclass=StaticPool,
        )
        self.addCleanup(self.engine.dispose)
        with self.engine.begin() as connection:
            for model in (User, LearningCourse, LearningState, LearningPlan, LearningResource):
                model.__table__.create(connection)
            connection.execute(text("CREATE TABLE student_profiles (user_id CHAR(32), academic_level VARCHAR(50))"))
        self.student, self.other, self.inactive, self.admin = ({"X-Student": name} for name in ("a", "b", "closed", "mod"))
        with Session(self.engine) as db:
            for uid, role, status in (("a", "student", "active"), ("b", "student", "active"),
                                      ("closed", "student", "inactive"), ("mod", "admin", "active")):
                db.add(User(firebase_uid=uid, email=f"{uid}@example.org", full_name=uid, status=status, role=role))
            db.commit()
            service.seed_learning_catalog(db)

        def get_db():
            with Session(self.engine) as db:
                yield db

        def mock_identity(x_student: str | None = Header(None)):
            if not x_student:
                raise HTTPException(401, "No test user")
            return {"uid": x_student}

        self.enterContext(patch.object(service, "learning_signals", return_value={}))
        self.enterContext(patch.object(routes, "learning_signals", return_value={}))
        self.enterContext(patch.object(studio, "learning_signals", return_value={}))
        self.enterContext(patch.object(studio, "planner_context", return_value=("exploring", [])))
        app = FastAPI()
        app.include_router(routes.router)
        app.dependency_overrides[routes.get_db] = get_db
        app.dependency_overrides[routes.get_current_firebase_user] = mock_identity
        self.client = self.enterContext(TestClient(app))

    def test_role_scope_and_cold_start(self):
        self.assertEqual(self.client.get("/learning/hub").status_code, 401)
        self.assertEqual(self.client.get("/learning/hub", headers=self.inactive).status_code, 403)
        self.assertEqual(self.client.get("/learning/hub", headers=self.admin).status_code, 403)
        self.assertEqual(self.client.get("/learning/admin/courses", headers=self.student).status_code, 403)
        response = self.client.get("/learning/hub", headers=self.student)
        self.assertEqual(response.headers["cache-control"], "private, no-store")
        hub = response.json()
        self.assertFalse(hub["personalized"])
        self.assertTrue(hub["foundations"])
        self.assertEqual(hub["continue_learning"], [])
        self.assertEqual(hub["stats"]["lessons_completed"], 0)
        self.assertEqual(hub["achievements"], [])

    def test_lesson_notes_are_private_and_do_not_open_a_lesson(self):
        path = "/learning/courses/harvard-cs50p"
        response = self.client.put(f"{path}/notes", headers=self.student, json={
            "lesson_id": "week-0", "text": "Try the examples again after the lecture.",
        })
        self.assertEqual(response.status_code, 200, response.text)
        self.assertIn("week-0", response.json()["notes"])
        self.assertEqual(self.client.get(f"{path}/studio", headers=self.other).json()["notes"], {})
        self.assertNotIn("notes", self.client.get(path, headers=self.student).json())
        self.assertEqual(self.client.get("/learning/hub", headers=self.student).json()["achievements"], [])
        removed = self.client.put(f"{path}/notes", headers=self.student, json={"lesson_id": "week-0", "text": ""})
        self.assertEqual(removed.json()["notes"], {})
        missing = self.client.put(f"{path}/notes", headers=self.student,
                                  json={"lesson_id": "unlisted", "text": "Notes"})
        self.assertEqual(missing.status_code, 404)

    def test_knowledge_check_scores_server_side_and_records_the_attempt(self):
        path = "/learning/courses/harvard-cs50p"
        check = self.client.get(f"{path}/studio", headers=self.student).json()["knowledge_check"]
        self.assertIsNone(check["latest_result"])
        self.assertFalse(any("answer" in question or "correct" in question for question in check["questions"]))
        invalid = self.client.post(f"{path}/knowledge-check", headers=self.student,
                                   json={"version": check["version"], "answers": {"return": "value"}})
        self.assertEqual(invalid.status_code, 422)
        response = self.client.post(f"{path}/knowledge-check", headers=self.student, json={
            "version": check["version"], "answers": {"return": "value", "range": "zero", "branch": "else"},
        })
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["score"], 2)
        self.assertTrue(response.json()["passed"])
        checks = self.client.get(f"{path}/studio", headers=self.student).json()["knowledge_check"]
        self.assertEqual(checks["latest_result"]["attempt_id"], response.json()["attempt_id"])
        self.assertIsNone(self.client.get(f"{path}/studio", headers=self.other).json()["knowledge_check"]["latest_result"])
        self.assertEqual([item["id"] for item in self.client.get("/learning/hub", headers=self.student).json()[
            "achievements"]], ["first-check"])
        self.assertEqual(self.client.get(path, headers=self.student).json()["progress"]["lessons_completed"], 0)

    def test_project_evidence_is_self_submitted_and_private(self):
        path = "/learning/courses/career-compass-web-project"
        invalid = self.client.put(f"{path}/project", headers=self.student, json={
            "summary": "Built my first accessible page.", "evidence_url": "http://example.org/project",
        })
        self.assertEqual(invalid.status_code, 422)
        response = self.client.put(f"{path}/project", headers=self.student, json={
            "summary": "Built my first accessible page.", "evidence_url": "https://example.org/project",
        })
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["project"]["evidence_url"], "https://example.org/project")
        self.assertEqual(self.client.get(path, headers=self.student).json()["progress"]["lessons_completed"], 0)
        self.assertIsNone(self.client.get(f"{path}/studio", headers=self.other).json()["project"])

    def test_planner_reuses_real_lessons_and_reads_only_owners_progress(self):
        params = {"weekly_minutes": 120, "weekly_target": 2}
        self.assertIsNone(self.client.get("/learning/planner", headers=self.student).json()["plan"])
        invalid = self.client.put("/learning/planner", headers=self.student, json={**params, "career_id": "unlisted"})
        self.assertEqual(invalid.status_code, 422)
        created = self.client.put("/learning/planner", headers=self.student, json=params)
        self.assertEqual(created.status_code, 200, created.text)
        plan = created.json()["plan"]
        self.assertTrue(plan["available_tasks"])
        self.assertTrue(all(len(week["tasks"]) <= 2 for week in plan["weeks"]))
        target = plan["weeks"][0]["tasks"][0]
        state = self.client.put(f"/learning/courses/{target['course_id']}/state", headers=self.student,
                                json={"action": "complete", "lesson_id": target["lesson_id"]})
        self.assertEqual(state.status_code, 200)
        self.assertEqual(self.client.get("/learning/planner", headers=self.student).json()["plan"]["completed_tasks"], 1)
        self.assertIsNone(self.client.get("/learning/planner", headers=self.other).json()["plan"])
        archived = self.client.put(f"/learning/admin/courses/{target['course_id']}", headers=self.admin,
                                   json={"publication_status": "archived"})
        self.assertEqual(archived.status_code, 200)
        task = self.client.get("/learning/planner", headers=self.student).json()["plan"]["weeks"][0]["tasks"][0]
        self.assertFalse(task["available"])
        self.assertNotIn("lesson_title", task)

    def test_role_scoped_catalog_metadata_and_verified_filters(self):
        path = "/learning/admin/courses/harvard-cs50p"
        self.assertEqual(self.client.get("/learning/admin/overview", headers=self.student).status_code, 403)
        updated = self.client.put(path, headers=self.admin, json={
            "featured": True, "image_alt": "A laptop and notebook", "image_source": "Original artwork",
            "image_license": "For use within the learning platform",
        })
        self.assertEqual(updated.status_code, 200, updated.text)
        catalog = self.client.get("/learning/catalog?featured=true&sort=verified", headers=self.student).json()
        self.assertEqual(catalog["total"], 1)
        self.assertEqual(catalog["items"][0]["image_alt"], "A laptop and notebook")
        overview = self.client.get("/learning/admin/overview", headers=self.admin).json()
        self.assertTrue(overview["publication"]["published"])
        self.assertTrue(overview["verification"]["verified"])

    def test_completion_resume_and_saving_are_explicit_idempotent_and_private(self):
        path = "/learning/courses/harvard-cs50p"
        resource = self.client.get(path, headers=self.student).json()
        lesson_ids = [lesson["id"] for lesson in resource["lessons"]]
        self.assertEqual(lesson_ids[:2], ["week-0", "week-1"])
        self.assertEqual(lesson_ids[-1], "final-project")
        self.assertEqual(len(lesson_ids), 11)
        self.assertEqual(self.client.put(f"{path}/state", headers=self.student, json={"action": "complete"}).status_code, 422)
        self.assertEqual(self.client.put(f"{path}/state", headers=self.student,
                                        json={"action": "complete", "lesson_id": "bogus"}).status_code, 404)
        opened = self.client.put(f"{path}/state", headers=self.student,
                                 json={"action": "open", "lesson_id": lesson_ids[0], "saved": True}).json()["progress"]
        self.assertEqual(opened["percentage"], 0)
        self.assertEqual(opened["last_lesson_id"], lesson_ids[0])
        for _ in range(2):
            marked = self.client.put(f"{path}/state", headers=self.student,
                                     json={"action": "complete", "lesson_id": lesson_ids[0]}).json()["progress"]
            self.assertEqual(marked["completed_lesson_ids"], lesson_ids[:1])
        self.assertTrue(marked["saved"])
        other = self.client.get(path, headers=self.other).json()["progress"]
        self.assertEqual(other["completed_lesson_ids"], [])
        self.assertIsNone(other["last_accessed_at"])
        self.assertFalse(other["saved"])
        for lesson_id in lesson_ids[1:]:
            done = self.client.put(f"{path}/state", headers=self.student,
                                   json={"action": "complete", "lesson_id": lesson_id}).json()["progress"]
        self.assertEqual(done["percentage"], 100)
        self.assertTrue(done["completed_at"])
        stats = self.client.get("/learning/hub", headers=self.student).json()["stats"]
        self.assertEqual((stats["completed"], stats["active_learning_days"]), (1, 1))
        self.assertIn("python", stats["skills_covered"])
        reopened = self.client.put(f"{path}/state", headers=self.student,
                                   json={"action": "reopen", "lesson_id": lesson_ids[-1]}).json()["progress"]
        self.assertIsNone(reopened["completed_at"])
        self.assertEqual(reopened["lessons_completed"], 10)

    def test_catalog_filtering_and_manual_review(self):
        filtered = self.client.get("/learning/catalog", headers=self.student, params={
            "q": "programming python", "format": "course", "is_free": "true",
        }).json()
        self.assertEqual([item["id"] for item in filtered["items"]], ["harvard-cs50p"])
        self.assertIn("course", filtered["facets"]["formats"])
        payload = {
            "title": "Test article", "provider": "Test publisher", "format": "article",
            "category": "Practice", "source_url": "https://example.org/article",
        }
        create_path = "/learning/admin/courses"
        self.assertEqual(self.client.post(create_path, headers=self.admin, json={
            **payload, "source_url": "javascript:alert(1)",
        }).status_code, 422)
        result = self.client.post(create_path, headers=self.admin, json=payload)
        self.assertEqual(result.status_code, 201)
        identifier = result.json()["id"]
        self.assertEqual(result.json()["lesson_count"], 1)
        edit_path = f"{create_path}/{identifier}"
        detail_path = f"/learning/courses/{identifier}"
        self.assertEqual(self.client.get(detail_path, headers=self.student).status_code, 404)
        self.assertEqual(self.client.put(edit_path, headers=self.admin,
                                        json={"publication_status": "published"}).status_code, 422)
        reviewed = self.client.post(f"/learning/admin/review/{identifier}", headers=self.admin).json()
        self.assertEqual(reviewed["verification_status"], "reviewed")
        published = self.client.put(edit_path, headers=self.admin, json={"publication_status": "published"})
        self.assertEqual(published.status_code, 200)
        self.assertEqual(self.client.get(detail_path, headers=self.student).status_code, 200)
        changed = self.client.put(edit_path, headers=self.admin, json={"source_url": "https://example.org/new"})
        self.assertEqual(changed.json()["publication_status"], "draft")
        self.assertEqual(changed.json()["lessons"][0]["source_url"], "https://example.org/new")
        self.assertEqual(self.client.get(detail_path, headers=self.student).status_code, 404)

    def test_provider_drafts_refresh_and_purge_leave_personal_state_available_for_reimport(self):
        playlist_id = "PLabcdefghijk"
        ident = f"youtube-{playlist_id}"
        provider_result = {
            "id": ident, "title": "Playlist", "description": "Provider data", "provider": "YouTube",
            "source_url": f"https://www.youtube.com/playlist?list={playlist_id}", "format": "playlist",
            "last_verified_at": service.utc_now().isoformat(), "thumbnail_url": "https://i.ytimg.com/a.jpg",
            "lessons": [{"id": "abcde123456", "title": "Video", "source_url": "https://www.youtube.com/watch?v=abcde123456"}],
        }
        with patch.object(routes, "fetch_youtube_playlist", return_value=provider_result):
            imported = self.client.post(f"/learning/admin/import/{playlist_id}", headers=self.admin)
        self.assertEqual(imported.status_code, 201)
        self.assertEqual(imported.json()["publication_status"], "draft")
        admin_path = f"/learning/admin/courses/{ident}"
        detail = f"/learning/courses/{ident}"
        self.assertEqual(self.client.get(detail, headers=self.student).status_code, 404)
        update = self.client.put(admin_path, headers=self.admin, json={
            "publication_status": "published", "category": "Practice", "skills": ["Example skill"],
        })
        self.assertEqual(update.status_code, 200)
        self.client.put(f"{detail}/state", headers=self.student, json={"action": "complete", "lesson_id": "abcde123456"})
        with Session(self.engine) as db:
            db.get(LearningCourse, ident).last_verified_at = service.utc_now() - timedelta(days=30)
            db.commit()
        self.assertEqual(self.client.get(detail, headers=self.student).status_code, 404)
        with Session(self.engine) as db:
            self.assertEqual(service.purge_expired_provider_metadata(db), 1)
            course = db.get(LearningCourse, ident)
            self.assertEqual(course.verification_status, "expired")
            self.assertEqual(course.content["skills"], ["Example skill"])
            self.assertEqual(course.content["lessons"], [])
            self.assertNotIn("thumbnail_url", course.content)
            self.assertEqual(db.query(LearningState).one().completed_lesson_ids, ["abcde123456"])
        with patch.object(routes, "fetch_youtube_playlist", return_value=provider_result):
            refresh = self.client.post(f"/learning/admin/refresh/{ident}", headers=self.admin)
        self.assertEqual(refresh.status_code, 200)
        self.assertEqual(refresh.json()["skills"], ["Example skill"])
        self.client.put(admin_path, headers=self.admin, json={"publication_status": "published"})
        self.assertEqual(self.client.get(detail, headers=self.student).json()["progress"]["percentage"], 100)


class LearningRelevanceTests(unittest.TestCase):
    def test_recorded_education_stream_matches_shared_discipline(self):
        items = [
            {"id": "programming", "title": "Programming", "skills": ["Python"], "format": "course",
             "career_fields": ["Technology"], "academic_levels": ["senior_secondary"]},
            {"id": "business", "title": "Business", "skills": ["Accounting"], "format": "project",
             "career_fields": ["Business"]},
        ]
        ranked = service.recommend_courses(items, {"academic_level": "Intermediate", "academic_fields": ["ICS"]})
        self.assertEqual([item["id"] for item in ranked], ["programming"])
        self.assertEqual(ranked[0]["learning_groups"], ["academic"])
        self.assertIn("ICS", ranked[0]["reason"])

    def test_stage_gap_explanation_and_dismissal(self):
        items = [
            {"id": "web", "title": "Web", "skills": ["HTML"], "format": "path", "career_fields": ["Technology"]},
            {"id": "python", "title": "Python", "skills": ["Python"], "format": "course", "career_fields": ["Technology"]},
            {"id": "advanced", "title": "Advanced Python", "skills": ["Python"], "format": "course",
             "academic_levels": ["undergraduate"]},
            {"id": "dismissed", "title": "Python Basics", "skills": ["Python"], "format": "course",
             "progress": {"dismissed": True}},
            {"id": "unrelated", "title": "Bookkeeping", "skills": ["Bookkeeping"], "format": "course"},
        ]
        ranked = service.recommend_courses(items, {
            "academic_level": "Matric", "gaps": ["python"], "career_fields": ["Technology"],
        })
        self.assertEqual([item["id"] for item in ranked], ["python", "web"])
        self.assertIn("python", ranked[0]["why"])
        self.assertEqual(service.recommend_courses(items, {}), [])
