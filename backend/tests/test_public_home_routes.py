"""Isolated checks for the public homepage's publisher data boundary."""

from datetime import datetime, timedelta, timezone
import unittest

from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.models.education_update_model import EducationOpportunity, EducationSource
from app.models.learning_model import LearningCourse
from app.routes import public_home_routes as public
from app.services.education_updates_service import HEC, SOURCES


class PublicHomeTests(unittest.TestCase):
    def test_stats_exclude_inactive_careers_and_count_each_roadmap_once(self):
        engine = create_engine(
            "sqlite+pysqlite:///:memory:", poolclass=StaticPool, connect_args={"check_same_thread": False},
        )
        self.addCleanup(engine.dispose)
        # Test only the fields used by the aggregate, without Postgres ARRAY columns.
        with engine.begin() as conn:
            conn.execute(text("CREATE TABLE careers (career_id TEXT PRIMARY KEY, status BOOLEAN)"))
            conn.execute(text("CREATE TABLE roadmap_stages (career_id TEXT, status BOOLEAN)"))
            conn.execute(text("INSERT INTO careers VALUES ('a', true), ('b', true), ('c', false)"))
            conn.execute(text("INSERT INTO roadmap_stages VALUES ('a', true), ('a', true), ('b', false), ('c', true)"))
        with self.client_for(engine) as client:
            self.assertEqual(client.get("/public/stats").json(), {"career_count": 2, "roadmap_count": 1})

    def test_learning_catalog_includes_current_public_entries_and_excludes_private_rows(self):
        engine = create_engine(
            "sqlite+pysqlite:///:memory:", poolclass=StaticPool, connect_args={"check_same_thread": False},
        )
        self.addCleanup(engine.dispose)
        LearningCourse.__table__.create(engine)
        now = datetime.now(timezone.utc)
        base = {
            "provenance": "curated", "publication_status": "published", "verification_status": "verified",
            "created_at": now - timedelta(days=1),
            "content": {"title": "Recent course", "provider": "Sample publisher", "format": "course",
                        "category": "Data", "skills": ["SQL"], "lessons": [{"id": "lesson"}],
                        "moderator_fields": {"sample": "internal"}},
        }
        with Session(engine) as db:
            for name, overrides in (
                ("recent", {}), ("old", {"created_at": now - timedelta(days=40)}),
                ("draft", {"publication_status": "draft"}), ("unverified", {"verification_status": "unverified"}),
                ("other", {"provenance": "manual"}), ("scheduled", {"published_at": now + timedelta(days=1)}),
            ):
                db.add(LearningCourse(id=name, source_url=f"https://example.org/{name}", **{**base, **overrides}))
            db.commit()
        with self.client_for(engine) as client:
            response = client.get("/public/learning")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["cache-control"], "public, max-age=300")
        items = response.json()["items"]
        self.assertEqual({item["id"] for item in items}, {"old", "recent", "other"})
        self.assertEqual(response.json()["total_count"], 3)
        recent = next(item for item in items if item["id"] == "recent")
        self.assertEqual(recent["lesson_count"], 1)
        self.assertNotIn("moderator_fields", items[0])

    def test_featured_feed_balances_formats_before_limiting(self):
        engine = create_engine(
            "sqlite+pysqlite:///:memory:", poolclass=StaticPool, connect_args={"check_same_thread": False},
        )
        self.addCleanup(engine.dispose)
        LearningCourse.__table__.create(engine)
        now = datetime.now(timezone.utc)
        with Session(engine) as db:
            for index, kind in enumerate(("video", "video", "video", "video", "article", "project", "course")):
                db.add(LearningCourse(
                    id=f"item-{index}", source_url=f"https://example.org/{index}", provenance="curated",
                    publication_status="published", verification_status="verified", created_at=now - timedelta(days=index),
                    content={"title": f"Item {index}", "provider": "Publisher", "format": kind, "category": "Data"},
                ))
            db.commit()
        with self.client_for(engine) as client:
            result = client.get("/public/learning?limit=4").json()
        self.assertEqual(result["total_count"], 7)
        self.assertEqual({item["format"] for item in result["items"]}, {"video", "article", "project", "course"})

    def client_for(self, engine):
        def get_test_db():
            with Session(engine) as db:
                yield db

        app = FastAPI()
        app.include_router(public.router)
        app.dependency_overrides[public.get_db] = get_test_db
        return TestClient(app)

    def test_only_current_verified_headlines_from_official_publishers_are_public(self):
        engine = create_engine(
            "sqlite+pysqlite:///:memory:", poolclass=StaticPool, connect_args={"check_same_thread": False},
        )
        self.addCleanup(engine.dispose)
        EducationSource.__table__.create(engine)
        EducationOpportunity.__table__.create(engine)
        now = datetime.now(timezone.utc)
        _, name, url, access_method = SOURCES[0]
        with Session(engine) as db:
            db.add(EducationSource(source_id=HEC, name=name, url=url, country="Pakistan", access_method=access_method))
            db.flush()
            base = {
                "source_id": HEC, "summary": "Unnecessary detail for this surface", "category": "scholarship",
                "status": "published", "published_at": now - timedelta(hours=1),
                "last_verified_at": now, "deadline": now.date() + timedelta(days=2),
            }
            notices = (
                ("Official scholarship", {"url": "https://www.hec.gov.pk/scholarship"}),
                ("Official notice without dates", {"url": "https://www.hec.gov.pk/entry-test", "published_at": None, "deadline": None}),
                ("Draft", {"status": "draft"}),
                ("Unverified", {"last_verified_at": None}),
                ("Stale", {"last_verified_at": now - timedelta(days=31)}),
                ("Expired", {"expires_at": now - timedelta(minutes=10)}),
                ("Past deadline", {"deadline": now.date() - timedelta(days=2)}),
                ("Future", {"published_at": now + timedelta(days=1)}),
                ("Institution only", {"institution": "Sample campus"}),
                ("Unrelated URL", {"url": "https://example.org/not-publisher"}),
                ("Invalid URL", {"url": "http://www.hec.gov.pk/insecure"}),
            )
            for index, (title, overrides) in enumerate(notices):
                values = {**base, "url": f"https://www.hec.gov.pk/notice-{index}", **overrides}
                db.add(EducationOpportunity(title=title, **values))
            db.commit()

        with self.client_for(engine) as client:
            response = client.get("/public/education")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["cache-control"], "public, max-age=60")
        items = response.json()["items"]
        self.assertEqual([item["title"] for item in items], ["Official scholarship", "Official notice without dates"])
        self.assertEqual(items[0]["category"], "Scholarships")
        self.assertEqual(set(items[0]), {"title", "category", "url", "source", "published_at", "deadline"})
        self.assertIsNone(items[1]["published_at"])
        self.assertIsNone(items[1]["deadline"])
