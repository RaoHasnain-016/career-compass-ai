"""Synthetic SQLite tests for the learning HTTP boundary and recommendation layer."""

import os
import unittest
from datetime import timedelta
from types import SimpleNamespace
from unittest.mock import Mock, patch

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
    from app.services.learning_sources import curated_courses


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

    def test_recommendation_feedback_is_private_reversible_and_does_not_complete_lessons(self):
        path = "/learning/courses/harvard-cs50p"
        response = self.client.put(f"{path}/state", headers=self.student, json={"recommendation_feedback": "too_advanced"})
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["progress"]["recommendation_feedback"], "too_advanced")
        self.assertEqual(response.json()["progress"]["lessons_completed"], 0)
        self.assertIsNone(self.client.get(path, headers=self.other).json()["progress"]["recommendation_feedback"])
        cleared = self.client.put(f"{path}/state", headers=self.student, json={"recommendation_feedback": "clear"})
        self.assertIsNone(cleared.json()["progress"]["recommendation_feedback"])
        self.assertNotIn("notes", self.client.get(path, headers=self.student).json())
        self.assertEqual(self.client.get("/learning/hub", headers=self.student).json()["achievements"], [])
        removed = self.client.put(f"{path}/notes", headers=self.student, json={"lesson_id": "week-0", "text": ""})
        self.assertEqual(removed.json()["notes"], {})
        missing = self.client.put(f"{path}/notes", headers=self.student,
                                  json={"lesson_id": "unlisted", "text": "Notes"})
        self.assertEqual(missing.status_code, 404)

    def test_approved_video_playback_position_is_private_and_separate_from_completion(self):
        path = "/learning/courses/harvard-cs50p"
        detail = self.client.get(path, headers=self.student).json()
        self.assertEqual(detail["lessons"][0]["playback"], {
            "provider": "youtube", "url": "https://www.youtube.com/watch?v=JP7ITIXGpHk", "approved": True,
        })
        self.client.put(f"{path}/notes", headers=self.student, json={"lesson_id": "week-0", "text": "Review functions."})
        payload = {"lesson_id": "week-0", "position_seconds": 62.376, "duration_seconds": 200}
        self.assertEqual(self.client.put(f"{path}/playback", json=payload).status_code, 401)
        self.assertEqual(self.client.put(f"{path}/playback", headers=self.admin, json=payload).status_code, 403)
        self.assertEqual(self.client.put(f"{path}/playback", headers=self.student,
                                         json={**payload, "position_seconds": -1}).status_code, 422)
        self.assertEqual(self.client.put(f"{path}/playback", headers=self.student,
                                         json={**payload, "lesson_id": "missing"}).status_code, 404)
        response = self.client.put(f"{path}/playback", headers=self.student, json=payload)
        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.headers["cache-control"], "private, no-store")
        position = response.json()["playback"]
        self.assertEqual(position["position_seconds"], 62.38)
        owner = self.client.get(f"{path}/studio", headers=self.student).json()
        self.assertEqual(owner["notes"], {"week-0": "Review functions."})
        self.assertEqual(owner["playback"], {"week-0": position})
        self.assertEqual(self.client.get(f"{path}/studio", headers=self.other).json()["playback"], {})

        opened = self.client.put(f"{path}/state", headers=self.student, json={"action": "open", "lesson_id": "week-1"})
        self.assertEqual(opened.status_code, 200, opened.text)
        response = self.client.put(f"{path}/playback", headers=self.student,
                                   json={**payload, "position_seconds": 205})
        self.assertEqual(response.json()["playback"]["position_seconds"], 200)
        progress = self.client.get(path, headers=self.student).json()["progress"]
        self.assertEqual(progress["last_lesson_id"], "week-1")
        self.assertEqual(progress["completed_lesson_ids"], [])

    def test_admin_playback_approval_rejects_private_links_and_requires_review(self):
        path = "/learning/admin/courses/harvard-cs50p"
        lesson = {"id": "week-0", "title": "Introduction", "source_url": "https://cs50.harvard.edu/python/weeks/0/"}
        media = {"provider": "html5", "url": "https://media.example.org/lesson.webm", "approved": True}
        def edits(playback):
            return {"lessons": [{**lesson, "playback": playback}]}
        self.assertEqual(self.client.put(path, headers=self.student, json=edits(media)).status_code, 403)
        for invalid in (
            {**media, "approved": False},
            {**media, "url": "https://media.example.org/lesson.webm?access=private"},
            {**media, "url": "https://me:secret@media.example.org/lesson.webm"},
            {**media, "url": "https://example.org/third-party-player"},
            {**media, "captions_url": "https://other.example.org/lesson.vtt", "captions_language": "en"},
            {"provider": "vimeo", "url": "https://vimeo.com/123456?h=private", "approved": True},
            {"provider": "youtube", "url": "https://www.youtube.com.example.org/watch?v=JP7ITIXGpHk", "approved": True},
        ):
            with self.subTest(invalid=invalid):
                self.assertEqual(self.client.put(path, headers=self.admin, json=edits(invalid)).status_code, 422)
        approved = {**media, "captions_url": "https://media.example.org/lesson.vtt", "captions_language": "en"}
        saved = self.client.put(path, headers=self.admin, json=edits(approved))
        self.assertEqual(saved.status_code, 200, saved.text)
        self.assertEqual(saved.json()["lessons"][0]["playback"], approved)
        self.assertEqual(saved.json()["publication_status"], "draft")
        self.assertEqual(saved.json()["verification_status"], "unverified")

    def test_new_lesson_records_first_explicit_publication_after_review(self):
        course_id = "harvard-cs50p"
        student_path = f"/learning/courses/{course_id}"
        admin_path = f"/learning/admin/courses/{course_id}"
        added = {"id": "qa-new-lecture", "title": "Practice exercise", "source_url": "https://example.org/new-lecture"}

        def saved_content():
            with Session(self.engine) as db:
                return db.get(LearningCourse, course_id).content

        self.assertNotIn("lesson_publication", saved_content())
        detail = self.client.get(student_path, headers=self.student).json()
        lessons = [{key: lesson[key] for key in ("id", "title", "source_url")} for lesson in detail["lessons"]]
        drafted = self.client.put(admin_path, headers=self.admin, json={"lessons": [*lessons, added]})
        self.assertEqual(drafted.status_code, 200, drafted.text)
        self.assertEqual(drafted.json()["publication_status"], "draft")
        self.assertEqual(saved_content()["lesson_publication"], dict.fromkeys(lesson["id"] for lesson in lessons))
        self.assertNotIn("latest_lesson_publication", saved_content())
        denied = self.client.put(admin_path, headers=self.admin, json={"publication_status": "published"})
        self.assertEqual(denied.status_code, 422)
        reviewed = self.client.post(f"/learning/admin/review/{course_id}", headers=self.admin)
        self.assertEqual(reviewed.status_code, 200, reviewed.text)
        self.assertNotIn("latest_lesson_publication", saved_content())

        published = self.client.put(admin_path, headers=self.admin, json={"publication_status": "published"})
        self.assertEqual(published.status_code, 200, published.text)
        now = saved_content()
        history = now["lesson_publication"]
        self.assertIsNone(history[lessons[0]["id"]])
        self.assertIsNotNone(service.aware_date(history[added["id"]]))
        self.assertEqual(history[added["id"]], now["latest_lesson_publication"])
        detail = self.client.get(student_path, headers=self.student).json()
        self.assertEqual(detail["lessons"][-1]["id"], added["id"])
        self.assertNotIn("lesson_publication", detail)
        self.assertNotIn("latest_lesson_publication", detail)
        repeated = self.client.put(admin_path, headers=self.admin, json={"publication_status": "published"})
        self.assertEqual(repeated.status_code, 200)
        self.assertEqual(saved_content()["lesson_publication"], history)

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
        feedback = response.json()["feedback"][-1]
        self.assertEqual((feedback["selected_answer"], feedback["correct_answer"]), ("else", "elif"))
        self.assertTrue(feedback["recommended_revision"])
        self.assertEqual(checks["attempts"][0]["attempt_id"], response.json()["attempt_id"])
        summary = self.client.get("/learning/hub", headers=self.student).json()["assessment_summary"]
        self.assertEqual((summary["attempted_courses"], summary["latest_score"], summary["latest_total"]), (1, 2, 3))
        self.assertEqual(self.client.get("/learning/hub", headers=self.other).json()["assessment_summary"]["attempted_courses"], 0)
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

    def test_portfolio_requires_own_evidence_and_explicit_completion(self):
        path = "/learning/courses/career-compass-web-project"
        self.assertEqual(self.client.get("/learning/portfolio").status_code, 401)
        self.assertEqual(self.client.get("/learning/portfolio", headers=self.admin).status_code, 403)
        self.assertEqual(self.client.put(f"{path}/portfolio", headers=self.student, json={"listed": True}).status_code, 422)
        created = self.client.put(f"{path}/project", headers=self.student, json={
            "summary": "Built my first accessible page.", "reflection": "I checked keyboard navigation.",
        }).json()["project"]
        self.assertEqual(created["status"], "submitted")
        self.assertEqual(created["reflection"], "I checked keyboard navigation.")
        self.assertFalse(created["in_portfolio"])
        self.assertEqual(self.client.put(f"{path}/portfolio", headers=self.student, json={"listed": True}).status_code, 422)
        lessons = self.client.get(path, headers=self.student).json()["lessons"]
        for lesson in lessons:
            self.assertEqual(self.client.put(f"{path}/state", headers=self.student, json={
                "action": "complete", "lesson_id": lesson["id"],
            }).status_code, 200)
        saved = self.client.put(f"{path}/portfolio", headers=self.student, json={"listed": True})
        self.assertEqual(saved.status_code, 200, saved.text)
        self.assertTrue(saved.json()["project"]["in_portfolio"])
        self.assertEqual(saved.json()["project"]["status"], "completed")
        own = self.client.get("/learning/portfolio", headers=self.student).json()["projects"]
        self.assertEqual([item["id"] for item in own], ["career-compass-web-project"])
        self.assertEqual(self.client.get("/learning/portfolio", headers=self.other).json(), {"projects": []})
        self.assertEqual(self.client.put(f"{path}/portfolio", headers=self.other, json={"listed": False}).status_code, 422)
        archived = self.client.put("/learning/admin/courses/career-compass-web-project", headers=self.admin,
                                   json={"publication_status": "archived"})
        self.assertEqual(archived.status_code, 200)
        archived_entry = self.client.get("/learning/portfolio", headers=self.student).json()["projects"][0]
        self.assertFalse(archived_entry["available"])
        self.assertIsNone(archived_entry["progress"])
        self.assertEqual(self.client.put(f"{path}/portfolio", headers=self.student, json={"listed": False}).status_code, 200)
        self.assertEqual(self.client.get("/learning/portfolio", headers=self.student).json(), {"projects": []})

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

    def test_planner_uses_private_study_days_and_reschedules_unfinished_tasks(self):
        request = {"weekly_minutes": 120, "weekly_target": 1, "study_days": [6, 2]}
        invalid = self.client.put("/learning/planner", headers=self.student, json={**request, "study_days": [0]})
        self.assertEqual(invalid.status_code, 422)
        created = self.client.put("/learning/planner", headers=self.student, json=request)
        self.assertEqual(created.status_code, 200, created.text)
        plan = created.json()["plan"]
        self.assertEqual(plan["study_days"], [2, 6])
        task = plan["weeks"][0]["tasks"][0]
        self.assertEqual(task["scheduled_day"], 2)
        move = {"course_id": task["course_id"], "lesson_id": task["lesson_id"], "week_number": 1, "study_day": 6}
        endpoint = "/learning/planner/reschedule"
        self.assertEqual(self.client.put(endpoint, headers=self.other, json=move).status_code, 404)
        self.assertEqual(self.client.put(endpoint, headers=self.student, json={**move, "study_day": 4}).status_code, 422)
        self.assertEqual(self.client.put(endpoint, headers=self.student, json={**move, "week_number": 2}).status_code, 422)
        saved = self.client.put(endpoint, headers=self.student, json=move)
        self.assertEqual(saved.status_code, 200, saved.text)
        self.assertEqual(saved.json()["plan"]["weeks"][0]["tasks"][0]["scheduled_day"], 6)
        plan = self.client.get("/learning/planner", headers=self.student).json()["plan"]
        self.assertEqual(plan["weeks"][0]["tasks"][0]["scheduled_day"], 6)
        self.client.put(f"/learning/courses/{task['course_id']}/state", headers=self.student,
                        json={"action": "complete", "lesson_id": task["lesson_id"]})
        self.assertEqual(self.client.put(endpoint, headers=self.student, json=move).status_code, 422)
        self.assertEqual(self.client.get("/learning/planner", headers=self.other).json()["plan"], None)

    def test_catalog_skill_career_facets_and_published_path_sequence(self):
        response = self.client.get("/learning/catalog", headers=self.student, params={
            "skill": "web accessibility", "career": "Design", "sort": "recommended",
        }).json()
        self.assertIn("Design", response["facets"]["career_fields"])
        self.assertIn("web accessibility", response["facets"]["skills"])
        self.assertEqual({item["id"] for item in response["items"]}, {
            "w3c-accessible-web-design", "career-compass-web-project",
        })
        path = "/learning/courses/mdn-web-foundations"
        sequence = self.client.get(path, headers=self.student).json()["learning_path_sequence"]
        self.assertEqual([step["id"] for step in sequence], [
            "mdn-web-foundations", "w3c-accessible-web-design", "career-compass-web-project",
        ])
        self.client.put("/learning/admin/courses/w3c-accessible-web-design", headers=self.admin,
                        json={"publication_status": "archived"})
        sequence = self.client.get(path, headers=self.student).json()["learning_path_sequence"]
        self.assertNotIn("w3c-accessible-web-design", [step["id"] for step in sequence])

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

    def test_hub_and_filtered_catalog_keep_profile_and_practical_learning_separate(self):
        signals = {
            "academic_level": "Matric", "subjects": ["Computer Science"], "gaps": ["Python"],
            "career_fields": ["Technology"], "career_goal": "Computing pathway", "learning_priority": "skill_gaps",
        }
        with patch.object(service, "learning_signals", return_value=signals), patch.object(routes, "learning_signals", return_value=signals):
            home = self.client.get("/learning/hub", headers=self.student).json()
            video_results = self.client.get("/learning/catalog", headers=self.student, params={
                "collection": "profile", "format": "video",
            }).json()
            practical = self.client.get("/learning/catalog", headers=self.student, params={"collection": "practical"}).json()
        self.assertEqual(home["learner_context"]["learning_priority"], "skill_gaps")
        self.assertIn("Python", home["learner_context"]["target_skills"])
        self.assertIn("harvard-cs50-scratch", {item["id"] for item in home["personalized_formats"]["course"]})
        self.assertNotIn("harvard-cs50-web", {item["id"] for item in home["personalized_formats"]["course"]})
        self.assertIn("harvard-html-css-video", {item["id"] for item in home["personalized_formats"]["video"]})
        self.assertEqual({item["id"] for item in home["personalized_formats"]["video"]},
                         {item["id"] for item in video_results["items"]})
        self.assertTrue(all(item.get("practical_course") for item in practical["items"]))
        self.assertIn("hubspot-digital-marketing", {item["id"] for item in practical["items"]})
        self.assertEqual(practical["total"], 6)

    def test_catalog_filtering_and_manual_review(self):
        filtered = self.client.get("/learning/catalog", headers=self.student, params={
            "q": "programming python", "format": "course", "category": "Programming", "is_free": "true",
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
    def test_active_plan_provides_the_gap_instead_of_the_highest_scoring_unselected_plan(self):
        profile = SimpleNamespace(
            academic_level="Bachelor", class_degree="BBA", country="Pakistan", selected_career_id="active",
            skills=["Business writing"], favorite_subjects=["Business"], weak_subjects=["Accounting"], interests=["Marketing"],
            study_preference="Project-based learning | Learning priority: skill_gaps",
        )
        top_match = SimpleNamespace(career_id="top", field="Technology", title="Developer", required_skills=["Python"])
        active = SimpleNamespace(career_id="active", field="Business", title="Marketer",
                                 required_skills=["Business writing", "Digital marketing"])
        db = Mock()
        db.scalar.return_value = profile
        db.execute.side_effect = [[top_match], Mock(first=Mock(return_value=active))]
        db.scalars.return_value = [["Marketing research"]]
        signals = service.learning_signals(db, "student")
        self.assertEqual(signals["career_goal"], "Marketer")
        self.assertEqual(signals["career_fields"], ["Business"])
        self.assertEqual(signals["gaps"], ["digital marketing"])
        self.assertEqual(signals["roadmap_skills"], ["Marketing research"])
        self.assertEqual(signals["learning_priority"], "skill_gaps")

    def test_learning_focus_reorders_supported_items_without_admitting_unrelated_content(self):
        items = [
            {"id": "biology", "title": "Biology overview", "format": "article", "skills": ["Biology"]},
            {"id": "code", "title": "Programming basics", "format": "course", "skills": ["Python"]},
            {"id": "unrelated", "title": "Bookkeeping", "format": "video", "skills": ["Accounting"],
             "progress": {"last_accessed_at": "2026-01-02"}},
        ]
        signals = {"gaps": ["Python"], "weak_subjects": ["Biology"]}
        balanced = service.recommend_courses(items, signals, profile_only=True)
        focused = service.recommend_courses(items, {**signals, "learning_priority": "school_subjects"}, profile_only=True)
        self.assertEqual([item["id"] for item in balanced], ["code", "biology"])
        self.assertEqual([item["id"] for item in focused], ["biology", "code"])
        self.assertEqual(focused[0]["recommendation_evidence"]["subjects_to_strengthen"], ["Biology"])
        self.assertIn("marked as difficult", focused[0]["reason"])

    def test_catalog_recommendations_differ_by_subject_goal_and_current_skill_gap(self):
        catalog = curated_courses()
        profiles = (
            ({"academic_level": "Bachelor", "academic_fields": ["Computer Science"],
              "career_fields": ["Technology"], "gaps": ["python", "programming"],
              "career_goal": "Software Developer", "career_goal_field": "Technology"}, "harvard-cs50p", "python"),
            ({"academic_level": "Intermediate", "academic_fields": ["Pre-Medical"],
              "subjects": ["Biology", "Chemistry"], "career_fields": ["Medical"],
              "gaps": ["health science"]}, "openstax-biology", "health science"),
            ({"academic_level": "Bachelor", "academic_fields": ["Business Administration"],
              "subjects": ["Accounting"], "career_fields": ["Business", "Finance"],
              "gaps": ["bookkeeping", "finance"]}, "openstax-accounting", "bookkeeping"),
        )
        for signals, expected, gap in profiles:
            with self.subTest(expected=expected):
                top = service.recommend_courses(catalog, signals)[0]
                self.assertEqual(top["id"], expected)
                evidence = top["recommendation_evidence"]
                self.assertIn(gap, evidence["missing_skills"])
                self.assertTrue(evidence["skills_developed"])
                self.assertEqual(evidence["career_title"], signals.get("career_goal"))

    def test_cold_start_and_completion_do_not_repeat_courses(self):
        catalog = curated_courses()
        self.assertEqual(service.recommend_courses(catalog, {}), [])
        self.assertTrue(service.foundation_courses(catalog, {}))
        for item in catalog:
            if item["id"] == "harvard-cs50p":
                item["progress"] = {"completed_at": "2026-01-01"}
        signals = {"academic_level": "Bachelor", "gaps": ["Python"], "career_fields": ["Technology"]}
        available = service.recommend_courses([*catalog, *catalog], signals)
        self.assertNotIn("harvard-cs50p", [item["id"] for item in available])
        self.assertEqual(len(available), len({item["id"] for item in available}))
        self.assertNotIn("harvard-cs50p", [item["id"] for item in service.foundation_courses(catalog, signals)])

    def test_advanced_courses_require_every_explicit_prerequisite(self):
        items = [
            {"id": "advanced", "title": "Advanced Python", "skills": ["Python"], "format": "course",
             "academic_levels": ["undergraduate"], "difficulty": "advanced",
             "prerequisites": ["Practice writing functions"], "prerequisite_skills": ["Python", "Unit testing"]},
            {"id": "missing-details", "title": "Advanced Project", "skills": ["Python"], "format": "project",
             "difficulty": "advanced"},
        ]
        criteria = {"academic_level": "Bachelor", "gaps": ["Python"], "skills": ["Python"]}
        self.assertEqual(service.recommend_courses(items, criteria), [])
        eligible = service.recommend_courses(items, {**criteria, "skills": ["Python", "Unit testing"]})
        self.assertEqual([item["id"] for item in eligible], ["advanced"])
        self.assertEqual(eligible[0]["recommendation_evidence"]["missing_prerequisites"], [])
        self.assertEqual(service.recommend_courses(items, {**criteria, "academic_level": "Matric"}), [])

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
