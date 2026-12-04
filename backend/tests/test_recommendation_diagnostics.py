"""Check aggregate reporting and role restrictions through the HTTP boundary."""

import os
import unittest
from types import SimpleNamespace
from unittest.mock import patch

import firebase_admin
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

with (
    patch.dict(os.environ, {"DATABASE_URL": "sqlite+pysqlite:///:memory:"}),
    patch("dotenv.load_dotenv"),
    patch.dict(firebase_admin._apps, {"[DEFAULT]": object()}),
):
    from app.routes import admin_routes as routes


class RecommendationDiagnosticsTests(unittest.TestCase):
    def setUp(self):
        engine = create_engine(
            "sqlite+pysqlite:///:memory:",
            poolclass=StaticPool,
            connect_args={"check_same_thread": False},
        )
        self.addCleanup(engine.dispose)
        # The endpoint only queries these scalar columns. Keeping the test schema
        # small leaves the production profile arrays on PostgreSQL.
        with engine.begin() as db:
            statements = [
                "CREATE TABLE users (user_id TEXT PRIMARY KEY, role TEXT, status TEXT)",
                "CREATE TABLE student_profiles (user_id TEXT PRIMARY KEY, academic_level TEXT)",
                "CREATE TABLE careers (career_id TEXT PRIMARY KEY, status BOOL)",
                "CREATE TABLE recommendations (recommendation_id TEXT PRIMARY KEY, user_id TEXT, career_id TEXT)",
                """
                INSERT INTO users VALUES ('a','student','active'), ('b','student','active'),
                  ('c','student','active'), ('d','student','active'), ('e','student','inactive'),
                  ('f','admin','active')
                """,
                """
                INSERT INTO student_profiles VALUES ('b','Matric'), ('c','Diploma'), ('d','Diploma'),
                  ('e','Bachelor'), ('f','Bachelor')
                """,
                "INSERT INTO careers VALUES ('active', TRUE), ('archived', FALSE)",
                """
                INSERT INTO recommendations VALUES ('1','b','active'), ('2','c','active'), ('3','c','active'),
                  ('4','d','archived'), ('5','e','active'), ('6','f','active')
                """,
            ]
            for sql in statements:
                db.exec_driver_sql(sql)

        def session():
            with Session(engine) as db:
                yield db

        app = FastAPI()
        app.include_router(routes.router)
        app.dependency_overrides[routes.get_db] = session
        app.dependency_overrides[routes.get_current_firebase_user] = lambda: {"uid": "synthetic"}
        self.account = SimpleNamespace(role="admin", status="active")
        self.enterContext(patch.object(routes, "get_current_db_user", return_value=self.account))
        self.client = self.enterContext(TestClient(app))

    def test_reports_only_aggregate_counts_for_active_students(self):
        response = self.client.get("/admin/recommendation-diagnostics")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["cache-control"], "private, no-store")
        self.assertEqual(response.json(), {
            "active_careers": 1,
            "profile_required": 1,
            "study_pathways": 1,
            "with_matches": 1,
            "without_matches": 1,
        })

    def test_requires_active_administrator(self):
        self.account.role = "student"
        self.assertEqual(self.client.get("/admin/recommendation-diagnostics").status_code, 403)
        self.account.role = "admin"
        self.account.status = "inactive"
        self.assertEqual(self.client.get("/admin/recommendation-diagnostics").status_code, 403)
