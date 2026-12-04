from datetime import datetime, timedelta, timezone
from uuid import uuid4
import unittest

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.database import get_db
from app.models.chat_model import ChatMessage
from app.models.user_model import User
from app.routes.chatbot_routes import conversation_boundary, recent_chat_messages, router
from app.utils.auth_dependency import get_current_firebase_user


class ChatConversationTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite+pysqlite:///:memory:", poolclass=StaticPool, connect_args={"check_same_thread": False},
        )
        self.addCleanup(self.engine.dispose)
        User.__table__.create(self.engine)
        ChatMessage.__table__.create(self.engine)
        self.student = uuid4()
        self.other = uuid4()
        self.cutoff = uuid4()
        self.newest = uuid4()
        self.foreign_message = uuid4()
        now = datetime(2025, 10, 20, 12, tzinfo=timezone.utc)
        with Session(self.engine) as db:
            db.add_all([
                User(user_id=self.student, firebase_uid="local-student", full_name="Test Student", email="student@example.test"),
                User(user_id=self.other, firebase_uid="local-other", full_name="Other Student", email="other@example.test"),
                ChatMessage(user_id=self.student, question="Older study question", response="Older guidance", created_at=now),
                ChatMessage(user_id=self.student, message_id=self.cutoff, question="Previous chat", response="Previous answer",
                            created_at=now + timedelta(minutes=1)),
                ChatMessage(user_id=self.student, message_id=self.newest, question="Current conversation", response="Recent guidance",
                            created_at=now + timedelta(minutes=2)),
                ChatMessage(user_id=self.other, message_id=self.foreign_message, question="Another account's question",
                            response="Private conversation", created_at=now + timedelta(minutes=3)),
            ])
            db.commit()

        def test_db():
            with Session(self.engine) as db:
                yield db

        app = FastAPI()
        app.include_router(router)
        app.dependency_overrides[get_db] = test_db
        app.dependency_overrides[get_current_firebase_user] = lambda: {"uid": "local-student"}
        self.client = TestClient(app)
        self.addCleanup(self.client.close)

    def test_boundary_excludes_older_and_unowned_turns(self):
        with Session(self.engine) as db:
            cut = conversation_boundary(db, self.student, self.cutoff)
            rows = recent_chat_messages(db, self.student, cut)
            self.assertEqual([row.message_id for row in rows], [self.newest])
            self.assertEqual(len(recent_chat_messages(db, self.student)), 3)

    def test_history_and_history_limit_preserve_account_scope(self):
        response = self.client.get("/chatbot/history")
        self.assertEqual(response.status_code, 200)
        messages = response.json()["history"]
        self.assertEqual([row["question"] for row in messages], [
            "Older study question", "Previous chat", "Current conversation",
        ])
        limited = self.client.get("/chatbot/history?limit=2").json()["history"]
        self.assertEqual([row["message_id"] for row in limited], [str(self.cutoff), str(self.newest)])
        self.assertEqual(self.client.get("/chatbot/history?limit=101").status_code, 422)

    def test_foreign_and_unknown_cutoffs_are_indistinguishable(self):
        for message_id in (self.foreign_message, uuid4()):
            with self.subTest(message_id=message_id):
                response = self.client.post("/chatbot/ask", json={"message": "Hi", "context_after_id": str(message_id)})
                self.assertEqual(response.status_code, 404)
                self.assertEqual(response.json(), {"detail": "Previous conversation could not be found."})
        bad = self.client.post("/chatbot/ask", json={"message": "Hi", "context_after_id": "not-a-uuid"})
        self.assertEqual(bad.status_code, 422)

    def test_owned_cutoff_works_without_deleting_existing_messages(self):
        response = self.client.post("/chatbot/ask", json={
            "message": "Hi", "context_after_id": str(self.cutoff),
        })
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["reply_mode"], "casual_chat")
        self.assertEqual(len(self.client.get("/chatbot/history").json()["history"]), 4)
