"""Exercise shortlist persistence and account isolation in a synthetic database."""

from unittest import TestCase
from unittest.mock import patch
from uuid import uuid4

import firebase_admin
from fastapi import FastAPI, Header, HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

with (
    patch.dict("os.environ", {"DATABASE_URL": "sqlite+pysqlite:///:memory:"}),
    patch("dotenv.load_dotenv"),
    patch.dict(firebase_admin._apps, {"[DEFAULT]": object()}),
):
    from app.models.saved_career_model import SavedCareer, SavedDiscoveryOption
    from app.models.user_model import User
    from app.routes import saved_career_routes as routes
    from app.services.marketplace_matching_service import analyze_marketplace


class CareerShortlistTests(TestCase):
    def setUp(self):
        engine = create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
        self.addCleanup(engine.dispose)
        self.career_id = uuid4()
        with engine.begin() as connection:
            User.__table__.create(connection)
            # PostgreSQL's career arrays are unused by these persistence checks.
            connection.execute(text("""
                CREATE TABLE careers (
                    career_id VARCHAR(32) PRIMARY KEY, title TEXT, field TEXT, overview TEXT,
                    required_education TEXT, required_skills TEXT, required_subjects TEXT,
                    related_interests TEXT, minimum_marks NUMERIC, future_scope TEXT,
                    difficulty_level TEXT, status BOOLEAN
                )
            """))
            connection.execute(text(
                "INSERT INTO careers (career_id, title, status) VALUES (:id, 'Synthetic career', TRUE)"
            ), {"id": self.career_id.hex})
            SavedCareer.__table__.create(connection)
            SavedDiscoveryOption.__table__.create(connection)
        with Session(engine) as db:
            for uid, role, status in (
                ("student-a", "student", "active"), ("student-b", "student", "active"),
                ("inactive", "student", "inactive"), ("admin", "admin", "active"),
            ):
                db.add(User(firebase_uid=uid, email=f"{uid}@example.invalid", full_name=uid, role=role, status=status))
            db.commit()

        def db_session():
            with Session(engine) as db:
                yield db

        def identity(x_fixture_user: str | None = Header(None)):
            if not x_fixture_user:
                raise HTTPException(401, "Sign in required.")
            return {"uid": x_fixture_user}

        app = FastAPI()
        app.include_router(routes.router)
        app.dependency_overrides[routes.get_db] = db_session
        app.dependency_overrides[routes.get_current_firebase_user] = identity
        self.client = self.enterContext(TestClient(app))
        self.first = {"X-Fixture-User": "student-a"}
        self.second = {"X-Fixture-User": "student-b"}

    def test_discovery_option_is_saved_once_and_remains_private(self):
        option = analyze_marketplace(None, mode="browse", limit=1)["results"][0]
        listing = "/saved-careers/discovery"
        path = f"{listing}/{option['id']}"
        self.assertEqual(self.client.get(listing).status_code, 401)
        for user in ("inactive", "admin"):
            self.assertEqual(self.client.put(path, headers={"X-Fixture-User": user}).status_code, 403)
        self.assertEqual(self.client.put(f"{listing}/missing-pathway", headers=self.first).status_code, 404)
        for _ in range(2):
            result = self.client.put(path, headers=self.first)
            self.assertEqual(result.status_code, 200)
            self.assertEqual(result.json()["saved_option"]["title"], option["title"])
        saved = self.client.get(listing, headers=self.first)
        self.assertEqual(saved.headers["cache-control"], "private, no-store")
        self.assertEqual([row["id"] for row in saved.json()["saved_options"]], [option["id"]])
        self.assertEqual(self.client.get(listing, headers=self.second).json()["saved_options"], [])
        self.assertEqual(self.client.delete(path, headers=self.second).status_code, 204)
        self.assertEqual(len(self.client.get(listing, headers=self.first).json()["saved_options"]), 1)
        for _ in range(2):
            self.assertEqual(self.client.delete(path, headers=self.first).status_code, 204)
        self.assertEqual(self.client.get(listing, headers=self.first).json()["saved_options"], [])

    def test_existing_career_bookmark_contract_and_ownership(self):
        listing = "/saved-careers"
        path = f"{listing}/{self.career_id}"
        saved = self.client.post(path, headers=self.first)
        self.assertEqual(saved.status_code, 200)
        self.assertEqual(saved.json()["saved_career"]["career_id"], str(self.career_id))
        self.assertEqual(self.client.post(path, headers=self.first).status_code, 400)
        self.assertEqual(len(self.client.get(listing, headers=self.first).json()["saved_careers"]), 1)
        self.assertEqual(self.client.get(listing, headers=self.second).json()["saved_careers"], [])
        self.assertEqual(self.client.delete(path, headers=self.second).status_code, 404)
        self.assertEqual(self.client.delete(path, headers=self.first).status_code, 200)
        self.assertEqual(self.client.get(listing, headers=self.first).json()["saved_careers"], [])
