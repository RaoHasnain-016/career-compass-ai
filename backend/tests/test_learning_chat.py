import os
from types import SimpleNamespace
import unittest
from unittest.mock import patch

import firebase_admin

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
