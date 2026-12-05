"""Deterministic checks for education refresh leases, retries and read freshness."""

from datetime import datetime, timedelta, timezone
import os
import unittest
from unittest.mock import patch

from sqlalchemy import create_engine, func, select
from sqlalchemy.orm import Session

with patch.dict(os.environ, {"DATABASE_URL": "sqlite+pysqlite:///:memory:"}), patch("dotenv.load_dotenv"):
    from app.models.education_update_model import EducationOpportunity, EducationSource
    from app.services import education_maintenance as worker
    from app.services.education_updates_service import HEC, HEC_NAME, seed_education_sources, utc_datetime


class EducationMaintenanceTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite+pysqlite:///:memory:")
        self.addCleanup(self.engine.dispose)
        self.now = datetime(2026, 12, 4, 12, tzinfo=timezone.utc)
        with self.engine.begin() as connection:
            EducationSource.__table__.create(connection)
            EducationOpportunity.__table__.create(connection)
            seed_education_sources(connection)

    def feed(self, checked):
        base = {
            "title": "Example undergraduate scholarship",
            "source": HEC_NAME,
            "published_at": self.now.isoformat(),
            "stages": ["senior_secondary"],
        }
        return {
            "sources": [{"name": HEC_NAME, "checked_at": checked.isoformat(), "status": "live"}],
            "items": [
                {**base, "url": "https://www.hec.gov.pk/english/HECAnnouncements/Pages/Synthetic.aspx"},
                {**base, "url": "https://www.hec.gov.pk/english/HECAnnouncements/Pages/Synthetic.aspx?utm_source=repeat"},
                {**base, "url": "https://example.invalid/unregistered"},
            ],
        }

    def test_live_refresh_is_leased_deduplicated_and_persisted(self):
        with Session(self.engine) as db:
            run = worker._claim(db, self.now, False)
            self.assertIsNotNone(run)
            self.assertIsNone(worker._claim(db, self.now, True))
            receipt = worker._finish(db, run, self.feed(self.now), self.now)
            self.assertEqual(receipt["sync"]["counts"], {"candidates": 3, "added": 1, "duplicates": 1, "rejected": 1})
            self.assertEqual(receipt["sync"]["next_attempt_at"], self.now + worker.REFRESH_INTERVAL)
            self.assertEqual(worker.education_refresh_status(db, self.now), ("live", self.now))
            self.assertIsNone(worker._claim(db, self.now + timedelta(seconds=1), True))
            next_check = self.now + worker.REFRESH_INTERVAL
            next_run = worker._claim(db, next_check, False)
            self.assertEqual(worker._finish(db, next_run, self.feed(next_check), next_check)["sync"]["counts"]["added"], 0)
            self.assertEqual(db.scalar(select(func.count()).select_from(EducationOpportunity)), 1)

    def test_failure_backoff_retains_last_verified_notice_and_respects_expiry(self):
        with Session(self.engine) as db:
            run = worker._claim(db, self.now, False)
            worker._finish(db, run, self.feed(self.now), self.now)
            check = self.now + worker.REFRESH_INTERVAL
            run = worker._claim(db, check, False)
            failure = worker._finish(db, run, None, check)
            self.assertEqual(failure["sync"]["status"], "retry_scheduled")
            self.assertEqual(failure["sync"]["next_attempt_at"], check + worker.RETRY_INTERVAL)
            self.assertEqual(worker.education_refresh_status(db, check), ("stale", self.now))
            self.assertEqual(worker.education_refresh_status(db, self.now + timedelta(hours=24))[0], "unavailable")
            retry_at = check + worker.RETRY_INTERVAL
            run = worker._claim(db, retry_at, False)
            retry = worker._finish(db, run, None, retry_at)
            self.assertEqual(retry["sync"]["next_attempt_at"], retry_at + worker.RETRY_INTERVAL * 2)
            saved_notice = db.scalar(select(EducationOpportunity))
            self.assertEqual(utc_datetime(saved_notice.last_verified_at), self.now)

    def test_expired_lease_cannot_overwrite_new_worker_and_paused_source_stays_idle(self):
        with Session(self.engine) as db:
            first_run = worker._claim(db, self.now, False)
            later = self.now + worker.LEASE_INTERVAL
            current_run = worker._claim(db, later, False)
            self.assertNotEqual(first_run, current_run)
            self.assertFalse(worker._finish(db, first_run, self.feed(later), later)["attempted"])
            source = db.get(EducationSource, HEC)
            source.enabled = False
            db.commit()
            self.assertFalse(worker._finish(db, current_run, self.feed(later), later)["attempted"])
            self.assertIsNone(worker._claim(db, later + worker.REFRESH_INTERVAL, True))
            self.assertEqual(worker.education_refresh_status(db, later), ("paused", None))
