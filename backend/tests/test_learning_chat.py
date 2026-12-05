import os
from types import SimpleNamespace
import unittest
from unittest.mock import patch
from uuid import UUID

import firebase_admin
from fastapi import HTTPException
from pydantic import ValidationError

with (
    patch.dict(os.environ, {"DATABASE_URL": "sqlite+pysqlite:///:memory:"}),
    patch("dotenv.load_dotenv"),
    patch.dict(firebase_admin._apps, {"[DEFAULT]": object()}),
):
    from app.routes import chatbot_routes
from app.schemas.chatbot_schema import ChatbotRequest
from app.services import learning_chat


def course(course_id, title, **fields):
    return {
        "id": course_id, "title": title, "provider": "Example University",
        "source_url": f"https://example.edu/{course_id}", "format": "course", **fields,
    }


class LearningChatTests(unittest.TestCase):
    def setUp(self):
        self.python = course("python-course", "Python Foundations", reason="Matches a subject you selected: Python.")
        self.sql = course("sql-course", "SQL Foundations")
        self.home = {
            "recommendations": [self.python, self.sql], "foundations": [],
            "recently_added": [self.sql], "continue_learning": [],
        }
        self.hub = self.enterContext(patch("app.services.learning_service.build_learning_hub", return_value=self.home))

    def test_plan_uses_only_known_records_and_keeps_title_links_in_history(self):
        reply, evidence = learning_chat.answer_learning_question("db", "student", "Build a learning plan for this month.")
        self.hub.assert_called_once_with("db", "student")
        self.assertIn("[Python Foundations](/learning/item/python-course)", reply)
        self.assertIn("Matches a subject you selected: Python.", reply)
        self.assertEqual([source["url"] for source in evidence["items"]], ["https://example.edu/python-course", "https://example.edu/sql-course"])
        self.assertEqual(learning_chat.previous_learning_id([SimpleNamespace(response=reply)], "What about the second one?"), "sql-course")
        self.assertIsNone(learning_chat.previous_learning_id([SimpleNamespace(response="Unrelated reply."), SimpleNamespace(response=reply)], "Why?"))

    def test_selected_course_reads_authenticated_progress(self):
        details = dict(self.python, lessons=[{"id": "intro", "title": "Introduction"}, {"id": "practice", "title": "Practice"}],
                       progress={"last_accessed_at": "2026-11-01", "lessons_completed": 1, "completed_lesson_ids": ["intro"]})
        with patch("app.services.learning_service.build_learning_course", return_value=details) as fetch:
            reply, evidence = learning_chat.answer_learning_question("db", "student", "How long does it take?", "python-course")
        fetch.assert_called_once_with("db", "student", "python-course")
        self.assertIn("1 of 2 lessons", reply)
        self.assertIn("Next unchecked lesson: Practice.", reply)
        self.assertIn("no verified total duration", reply)
        self.assertEqual(len(evidence["items"]), 1)

    def test_unpublished_or_invalid_course_does_not_generate_a_link(self):
        with patch("app.services.learning_service.build_learning_course", return_value=None):
            reply, evidence = learning_chat.answer_learning_question("db", "student", "Explain this course", "hidden")
        self.assertNotIn("/learning/item/", reply)
        self.assertIn("couldn’t find that course", reply)
        self.assertEqual(evidence["items"], [])
        self.hub.assert_not_called()

    def test_named_request_handles_no_matches_without_inventing_content(self):
        with (
            patch("app.services.learning_service.load_catalog", return_value=[self.python, self.sql]),
            patch("app.services.learning_service.learning_signals", return_value={}),
        ):
            reply, evidence = learning_chat.answer_learning_question("db", "student", "Find courses for Marine Archaeology")
        self.assertIn("couldn’t find a suitable published item", reply)
        self.assertEqual(evidence["items"], [])

    def test_chat_route_passes_its_own_user_and_course_to_grounded_handler(self):
        db = object()
        request = ChatbotRequest(message="Why should I start this course?", learning_course_id="python-course")
        with (
            patch.object(chatbot_routes, "get_current_db_user", return_value=SimpleNamespace(
                user_id="authenticated-student", role="student", status="active",
            )),
            patch.object(chatbot_routes, "answer_learning_question", return_value=("Supported reply", {"items": []})) as answer,
            patch.object(chatbot_routes, "save_chat_reply", return_value={"reply_mode": "learning_guidance"}) as save,
        ):
            response = chatbot_routes.ask_chatbot(request, {"uid": "firebase"}, db)
        answer.assert_called_once_with(db, "authenticated-student", request.message, "python-course")
        self.assertEqual(save.call_args.args[3].mode, "learning_guidance")
        self.assertEqual(response["reply_mode"], "learning_guidance")

    def test_lesson_context_reports_catalog_limits_and_preserves_its_source(self):
        details = dict(self.python, lessons=[{"id": "intro", "title": "Introduction",
                                             "source_url": "https://example.edu/python/intro"}])
        with patch("app.services.learning_service.build_learning_course", return_value=details) as fetch:
            reply, evidence = learning_chat.answer_learning_lesson("db", "owner", "python-course", "intro")
        fetch.assert_called_once_with("db", "owner", "python-course")
        self.assertIn("no lesson outline or transcript", reply)
        self.assertEqual(evidence["items"][0]["url"], "https://example.edu/python/intro")

    def test_hidden_education_opportunity_has_no_details_or_links(self):
        key = UUID("00000000-0000-4000-8000-000000000001")
        with patch("app.services.education_updates_service.visible_education_opportunity", return_value=None) as fetch:
            reply, evidence = learning_chat.answer_education_opportunity("db", "owner", key)
        fetch.assert_called_once_with("db", "owner", key)
        self.assertIn("unavailable", reply)
        self.assertEqual(evidence["items"], [])

    def test_scoped_lesson_requires_active_student_and_course(self):
        with self.assertRaises(ValidationError):
            ChatbotRequest(message="Help with this lesson", learning_lesson_id="intro")
        request = ChatbotRequest(message="Help with this lesson", learning_course_id="python-course", learning_lesson_id="intro")
        with (
            patch.object(chatbot_routes, "get_current_db_user", return_value=SimpleNamespace(
                user_id="disabled-student", role="student", status="inactive",
            )),
            patch.object(chatbot_routes, "answer_learning_lesson") as answer,
            self.assertRaises(HTTPException) as denied,
        ):
            chatbot_routes.ask_chatbot(request, {"uid": "firebase"}, object())
        self.assertEqual(denied.exception.status_code, 403)
        answer.assert_not_called()

    def test_saved_scholarship_question_filters_owners_verified_saved_education(self):
        item = {"title": "Learning scholarship", "source": "University", "url": "https://example.edu/apply", "deadline": "2027-01-22"}
        with (
            patch("app.services.education_updates_service.load_audience", return_value="audience") as audience,
            patch("app.services.education_updates_service.education_feed", return_value={"items": [item]}) as feed,
        ):
            reply, evidence = learning_chat.answer_saved_education("db", "owner", "Show my saved scholarships.")
        audience.assert_called_once_with("db", "owner")
        feed.assert_called_once_with("db", "owner", "audience", category="scholarship", only_saved=True, limit=3)
        self.assertIn("2027-01-22", reply)
        self.assertEqual(evidence["items"][0]["url"], item["url"])

    def test_practice_result_uses_actual_score_instead_of_course_completion(self):
        reply, evidence = learning_chat.answer_learning_question("db", "student", "Show my practice scores.")
        self.assertIn("no saved knowledge-check scores", reply)
        self.home["assessment_summary"] = {"latest_score": 2, "latest_total": 3}
        reply, evidence = learning_chat.answer_learning_question("db", "student", "Show my practice scores.")
        self.assertIn("2 of 3 correct answers", reply)
        self.assertEqual(evidence["items"], [])

    def test_suggested_lesson_uses_current_published_curriculum_and_private_progress(self):
        details = dict(self.python, lessons=[{"id": "intro", "title": "Introduction"}, {"id": "loops", "title": "Loops"}],
                       progress={"completed_lesson_ids": ["intro"]})
        with patch("app.services.learning_service.build_learning_course", return_value=details) as fetch:
            reply, _ = learning_chat.answer_learning_question("db", "student", "Suggest my next available lesson.", "python-course")
        fetch.assert_called_once_with("db", "student", "python-course")
        self.assertIn("[Loops](/learning/item/python-course?lesson=loops)", reply)
        self.assertNotIn("Introduction", reply)

    def test_saved_weekly_plan_excludes_completed_or_unavailable_lessons(self):
        next_task = {"course_id": "python-course", "course_title": "Python Foundations", "lesson_id": "loops",
                     "lesson_title": "Loops", "available": True, "completed": False, "scheduled_day": 6, "duration_minutes": 15}
        plan = {"weekly_minutes": 120, "study_days": [2, 6], "weeks": [{"number": 1, "tasks": [
            {**next_task, "lesson_title": "Already checked", "completed": True},
            {**next_task, "lesson_title": "Archived lesson", "available": False}, next_task,
        ]}]}
        with patch("app.services.learning_studio.read_planner", return_value={"plan": plan}) as fetch:
            reply, _ = learning_chat.answer_learning_question("db", "student", "Create a weekly learning plan.")
        fetch.assert_called_once_with("db", "student")
        self.assertIn("120 minutes", reply)
        self.assertIn("Tuesday, Saturday", reply)
        self.assertIn("[Loops](/learning/item/python-course?lesson=loops)", reply)
        self.assertNotIn("Archived lesson", reply)
        self.assertNotIn("Already checked", reply)

    def test_assessment_preparation_keeps_questions_and_answers_private(self):
        from app.services.learning_checks import CHECKS

        real_course = course("harvard-cs50p", "CS50P")
        with patch("app.services.learning_service.build_learning_course", return_value=real_course) as fetch:
            reply, evidence = learning_chat.answer_learning_question(
                "db", "student", "Help me prepare for this knowledge check.", "harvard-cs50p",
            )
        fetch.assert_called_once_with("db", "student", "harvard-cs50p")
        self.assertIn("Start with Python", reply)
        self.assertEqual(evidence["items"][1]["url"], CHECKS["harvard-cs50p"]["source_url"])
        for _, prompt, options, _, _ in CHECKS["harvard-cs50p"]["questions"]:
            self.assertNotIn(prompt, reply)
            for _, label in options:
                if " " in label:
                    self.assertNotIn(label, reply)
