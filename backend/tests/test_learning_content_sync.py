"""Publisher import and synchronization lifecycle tests with synthetic data."""

from datetime import datetime, timedelta, timezone
import os
import unittest
from unittest.mock import Mock, patch

import firebase_admin
from fastapi import FastAPI, Header, HTTPException
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, func, select
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

with (
    patch.dict(os.environ, {"DATABASE_URL": "sqlite+pysqlite:///:memory:"}),
    patch("dotenv.load_dotenv"),
    patch.dict(firebase_admin._apps, {"[DEFAULT]": object()}),
):
    from app.models.learning_model import LearningCourse, LearningState
    from app.models.learning_sync_model import LearningSyncSource
    from app.models.user_model import User
    from app.routes import learning_routes as routes
    from app.services import learning_feeds as feeds
    from app.services import learning_service as catalog
    from app.services import learning_sync as sync
    from app.services.learning_sources import LearningSourceError


NOW = datetime(2026, 12, 4, tzinfo=timezone.utc)
RSS = b"""<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <language>en-gb</language>
    <item><title>Python tutorial</title>
      <link>https://www.w3.org/blog/python-tutorial/?from=feed</link>
      <source>W3C Blog</source><pubDate>Thu, 03 Dec 2026 08:00:00 GMT</pubDate>
      <description><![CDATA[<img src="https://invalid.example/rights-unknown.jpg">Full publisher copy.]]></description>
    </item>
    <item><title>Python tutorial</title>
      <link>https://www.w3.org/blog/python-tutorial/#top</link>
    </item>
    <item><title>External link</title><link>https://other.example/article/</link></item>
  </channel>
</rss>"""


class LearningContentSyncTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine(
            "sqlite+pysqlite:///:memory:", connect_args={"check_same_thread": False}, poolclass=StaticPool,
        )
        self.addCleanup(self.engine.dispose)
        with self.engine.begin() as connection:
            LearningCourse.__table__.create(connection)
            User.__table__.create(connection)
            LearningState.__table__.create(connection)
            sync.setup_learning_sync_schema(connection)
            sync.setup_learning_sync_schema(connection)
        self.db = self.enterContext(Session(self.engine))
        self.enterContext(patch.object(sync, "utc_now", return_value=NOW))
        self.enterContext(patch.object(catalog, "utc_now", return_value=NOW))

    def test_rss_import_deduplicates_and_keeps_new_content_in_review(self):
        with patch.object(feeds, "_feed_bytes", return_value=RSS):
            first = sync.sync_learning_source(self.db, "w3c")
            second = sync.sync_learning_source(self.db, "w3c", force=True)
        self.assertIsNone(sync.sync_learning_source(self.db, "w3c"))
        self.assertEqual(first["last_counts"], {
            "discovered": 3, "new": 1, "duplicates": 1, "rejected": 1, "refreshed": 0,
            "broken": 0, "expired": 0, "temporary_failures": 0,
        })
        self.assertEqual(second["last_counts"]["duplicates"], 2)
        self.assertEqual(second["total_imported"], 1)
        self.assertEqual(first["next_run_at"], "2026-12-04T12:00:00+00:00")
        article = self.db.scalar(select(LearningCourse))
        self.assertEqual(article.source_url, "https://www.w3.org/blog/python-tutorial/")
        self.assertEqual(article.content["provider_published_at"], "2026-12-03T08:00:00+00:00")
        self.assertEqual(article.content["skills"], ["Python"])
        self.assertEqual(article.content["description"], "")
        self.assertNotIn("thumbnail_url", article.content)
        self.assertEqual(article.publication_status, "draft")
        self.assertEqual(catalog.load_catalog(self.db, None), [])

    def test_crossref_search_is_bounded_deduplicated_and_never_claims_free_access(self):
        from app.services import learning_feeds as feeds

        work = {
            "DOI": "10.1234/biology.paper.1", "title": ["Biology foundations for clinical practice"],
            "publisher": "Example Journal", "subject": ["Biology", "Health science"],
            "published": {"date-parts": [[2026, 4, 2]]},
        }
        response = Mock(status_code=200)
        response.json.return_value = {"message": {"items": [work]}}
        with patch.object(feeds.requests, "get", return_value=response) as request, patch.object(feeds, "sleep"):
            discovered, articles = feeds.fetch_crossref_articles(mailto="learning@example.org")

        self.assertEqual(discovered, 60)
        self.assertEqual(len(articles), 1)
        article = articles[0]
        self.assertEqual(article["provider"], "Crossref")
        self.assertEqual(article["source_url"], "https://doi.org/10.1234/biology.paper.1")
        self.assertIsNone(article["is_free"])
        self.assertEqual(article["academic_levels"], ["undergraduate", "postgraduate"])
        self.assertEqual(article["provider_published_at"], "2026-04-02T00:00:00+00:00")
        self.assertEqual(request.call_count, 5)
        self.assertTrue(all(call.kwargs["params"]["mailto"] == "learning@example.org" for call in request.call_args_list))
        self.assertTrue(all(call.kwargs["params"]["rows"] == feeds.CROSSREF_RESULT_LIMIT for call in request.call_args_list))

    def test_crossref_results_enter_review_before_student_catalog(self):
        article = {
            "id": "crossref-0123456789abcdef01234567", "source_url": "https://doi.org/10.1234/example.paper",
            "title": "Engineering education", "description": "Publisher access terms vary.", "provider": "Crossref",
            "format": "article", "category": "Engineering", "skills": ["Engineering"],
            "career_fields": ["Engineering"], "academic_levels": ["undergraduate", "postgraduate"],
            "lessons": [{"id": "article", "title": "Engineering education", "source_url": "https://doi.org/10.1234/example.paper"}],
        }
        with patch.object(sync, "fetch_crossref_articles", return_value=(60, [article])):
            first = sync.sync_learning_source(self.db, "crossref")
            again = sync.sync_learning_source(self.db, "crossref", force=True)

        self.assertEqual(first["last_counts"]["new"], 1)
        self.assertEqual(first["last_counts"]["rejected"], 59)
        self.assertEqual(again["last_counts"]["duplicates"], 1)
        self.assertEqual(self.db.scalar(select(LearningCourse)).publication_status, "draft")
        self.assertEqual(catalog.load_catalog(self.db, None), [])

        stored = self.db.scalar(select(LearningCourse))
        stored.publication_status = "published"
        stored.verification_status = "reviewed"
        self.db.commit()
        visible = catalog.load_catalog(self.db, None)
        self.assertEqual([item["id"] for item in visible], [article["id"]])

    def test_external_xml_declaration_is_rejected(self):
        xml = b'<!DOCTYPE rss [<!ENTITY local SYSTEM "file:///example.txt">]>' + RSS
        with patch.object(feeds, "_feed_bytes", return_value=xml):
            report = sync.sync_learning_source(self.db, "w3c")
        self.assertEqual(report["status"], "retry_scheduled")
        self.assertEqual(report["last_counts"]["temporary_failures"], 1)
        self.assertEqual(self.db.scalar(select(func.count()).select_from(LearningCourse)), 0)

    def test_transport_failures_keep_approved_content_and_follow_backoff(self):
        with patch.object(feeds, "_feed_bytes", return_value=RSS):
            sync.sync_learning_source(self.db, "w3c")
        article = self.db.scalar(select(LearningCourse))
        article.publication_status = "published"
        article.published_at = NOW - timedelta(days=4)
        article.verification_status = "reviewed"
        self.db.commit()

        with patch.object(feeds, "_feed_bytes", side_effect=LearningSourceError("unavailable", "Timed out.")):
            first = sync.sync_learning_source(self.db, "w3c", force=True)
            second = sync.sync_learning_source(self.db, "w3c", force=True)
        self.assertEqual(first["next_run_at"], "2026-12-04T00:05:00+00:00")
        self.assertEqual(second["next_run_at"], "2026-12-04T00:10:00+00:00")
        self.assertEqual(second["last_success_at"], "2026-12-04T00:00:00+00:00")
        self.assertEqual(second["last_failure_at"], "2026-12-04T00:00:00+00:00")
        self.assertEqual(catalog.load_catalog(self.db, None)[0]["id"], article.id)

        with patch.object(feeds, "_feed_bytes", return_value=RSS):
            recovered = sync.sync_learning_source(self.db, "w3c", force=True)
        self.assertEqual(recovered["status"], "succeeded")
        self.assertEqual(recovered["failure_count"], 0)
        self.assertIsNone(recovered["last_error"])
        self.assertEqual(catalog.load_catalog(self.db, None)[0]["catalog_added_at"], "2026-11-30T00:00:00+00:00")

    def test_queue_and_source_lease_prevent_duplicate_work(self):
        queued = sync.queue_learning_sync(self.db, "w3c")
        self.assertEqual(queued["status"], "queued")
        token = sync._claim(self.db, "w3c", NOW, force=False)
        self.assertTrue(token)
        with Session(self.engine) as contender:
            with self.assertRaises(sync.LearningSyncUnavailable) as raised:
                sync.queue_learning_sync(contender, "w3c")
            self.assertEqual(raised.exception.status_code, 409)
            contender.rollback()
            self.assertIsNone(sync._claim(contender, "w3c", NOW, force=False))
            self.assertTrue(sync._claim(contender, "w3c", NOW + sync.SYNC_LEASE, force=False))
        sync.set_sync_source_enabled(self.db, "w3c", False)
        self.assertIsNone(sync.sync_learning_source(self.db, "w3c"))

    def test_youtube_retains_approved_order_when_temporarily_unreachable(self):
        course = LearningCourse(
            id="youtube-PLabcdef0123456789", source_url="https://www.youtube.com/playlist?list=PLabcdef0123456789",
            provenance="youtube", publication_status="published", verification_status="verified",
            last_verified_at=NOW - timedelta(days=2),
            content={"title": "Original title", "format": "playlist", "skills": ["Python"],
                     "moderator_fields": ["skills"], "lessons": [{"id": "a", "title": "Course lesson A"}]},
        )
        self.db.add(course)
        self.db.commit()
        self.enterContext(patch.dict(os.environ, {"YOUTUBE_API_KEY": "synthetic-test", "LEARNING_YOUTUBE_CHANNEL_IDS": ""}))
        with patch.object(sync, "fetch_youtube_playlist", side_effect=LearningSourceError("unavailable", "Timed out.")):
            failed = sync.sync_learning_source(self.db, "youtube", force=True)
        self.assertEqual(failed["status"], "retry_scheduled")
        self.assertEqual(course.content["title"], "Original title")
        self.assertEqual(course.content["lessons"][0]["id"], "a")
        self.assertEqual(course.publication_status, "published")

        replacement = {"source_url": course.source_url, "title": "Updated title", "format": "playlist",
                       "last_verified_at": NOW.isoformat(), "lessons": [{"id": "a", "title": "Updated lesson A"}]}
        with patch.object(sync, "fetch_youtube_playlist", return_value=replacement):
            refreshed = sync.sync_learning_source(self.db, "youtube", force=True)
        self.assertEqual(refreshed["last_counts"]["refreshed"], 1)
        self.assertEqual(course.content["title"], "Updated title")
        self.assertEqual(course.content["skills"], ["Python"])
        self.assertEqual(course.publication_status, "published")

    def test_recent_additions_use_approval_date_and_exclude_old_entries(self):
        for item_id, added_at in [("old", NOW - timedelta(days=36)), ("recent", NOW - timedelta(days=2))]:
            self.db.add(LearningCourse(
                id=item_id, source_url=f"https://www.w3.org/blog/{item_id}/", provenance="publisher",
                publication_status="published", verification_status="reviewed", published_at=added_at,
                content={"title": item_id, "format": "article", "provider": "W3C Blog"},
            ))
        self.db.commit()
        with patch.object(catalog, "learning_signals", return_value={}), patch.object(catalog, "_assessment_snapshot", return_value=({}, {})), patch.object(catalog, "learning_achievements", return_value=[]):
            hub = catalog.build_learning_hub(self.db, None)
        self.assertEqual([entry["id"] for entry in hub["recently_added"]], ["recent"])
        self.assertEqual(hub["recently_added"][0]["catalog_added_at"], "2026-12-02T00:00:00+00:00")

    def test_status_queue_and_controls_require_active_admin(self):
        for uid, role in [("moderator", "admin"), ("learner", "student")]:
            self.db.add(User(firebase_uid=uid, email=f"{uid}@example.test", role=role, status="active", full_name=uid))
        self.db.commit()

        def test_db():
            with Session(self.engine) as db:
                yield db

        def test_identity(x_identity: str | None = Header(None)):
            if not x_identity:
                raise HTTPException(401)
            return {"uid": x_identity}

        app = FastAPI()
        app.include_router(routes.router)
        app.dependency_overrides[routes.get_db] = test_db
        app.dependency_overrides[routes.get_current_firebase_user] = test_identity
        client = self.enterContext(TestClient(app))
        endpoint = "/learning/admin/sync"
        self.assertEqual(client.get(endpoint).status_code, 401)
        self.assertEqual(client.post(f"{endpoint}/w3c", headers={"X-Identity": "learner"}).status_code, 403)
        admin = {"X-Identity": "moderator"}
        self.assertEqual(client.get(endpoint, headers=admin).status_code, 200)
        self.assertEqual(client.post(f"{endpoint}/w3c", headers=admin).status_code, 202)
        self.assertFalse(client.put(f"{endpoint}/w3c", headers=admin, json={"enabled": False}).json()["enabled"])
        self.assertEqual(client.post(f"{endpoint}/w3c", headers=admin).status_code, 409)
