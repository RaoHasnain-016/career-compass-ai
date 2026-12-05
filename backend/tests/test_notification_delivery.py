"""Durable notification workflow with a synthetic database and provider responses."""

import base64
import hmac
import json
import os
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch
from uuid import uuid4

import firebase_admin
import httpx
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi import FastAPI, Header
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

with (
    patch.dict(os.environ, {"DATABASE_URL": "sqlite+pysqlite:///:memory:"}),
    patch("dotenv.load_dotenv"),
    patch.dict(firebase_admin._apps, {"[DEFAULT]": object()}),
):
    from app.database import Base, get_db
    from app.models import (
        EducationOpportunity, EducationSource, LearningCourse, LearningState, NotificationAttempt, NotificationDelivery,
        NotificationEvent, NotificationPushSubscription, NotificationScanCursor, StudentUpdate, StudentUpdatePreferences,
        StudentUpdateRead, User,
    )
    from app.routes import notification_delivery_routes as routes
    from app.services import notification_delivery as delivery
    from app.services.education_updates_service import seed_education_sources
    from app.services.notification_transports import ChannelSettings, TransportResult, validate_push_subscription
    from app.services.student_updates_service import UpdateAudience
    from app.utils.auth_dependency import get_current_firebase_user


STUDENT = "/student-updates/notification-channels"
ADMIN = "/admin/notification-delivery"


class NotificationDeliveryTests(unittest.TestCase):
    def setUp(self):
        self.engine = create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
        self.addCleanup(self.engine.dispose)
        tables = (
            User, StudentUpdate, StudentUpdateRead, StudentUpdatePreferences, EducationSource, EducationOpportunity,
            LearningCourse, LearningState, NotificationEvent, NotificationDelivery, NotificationAttempt,
            NotificationPushSubscription, NotificationScanCursor,
        )
        Base.metadata.create_all(self.engine, tables=[model.__table__ for model in tables])
        with self.engine.begin() as conn:
            seed_education_sources(conn)
        self.session = sessionmaker(bind=self.engine)
        self.now = datetime.now(timezone.utc).replace(microsecond=0)
        self.student, self.other, self.staff, self.disabled = [uuid4() for _ in range(4)]
        self.signing_key = b"synthetic signing bytes used only in fixtures"
        self.settings = ChannelSettings(
            site_origin="https://career.example.invalid", email_api_key="fixture",
            email_from="notices@example.invalid", email_webhook_secret="whsec_" + base64.b64encode(self.signing_key).decode(),
        )
        with self.session.begin() as db:
            for username, uid, role, status in (
                ("student", self.student, "Student", "active"), ("other", self.other, "student", "active"),
                ("staff", self.staff, "admin", "active"), ("disabled", self.disabled, "student", "blocked"),
            ):
                db.add(User(user_id=uid, firebase_uid=username, email=f"{username}@example.invalid",
                            full_name=f"Synthetic {username}", role=role, status=status))

        def test_db():
            with self.session() as db:
                yield db

        def token_for_test(authorization: str = Header()):
            uid = authorization
            return {"uid": uid, "email": f"{uid}@example.invalid", "email_verified": uid != "other"}

        app = FastAPI()
        app.include_router(routes.router)
        app.dependency_overrides[get_db] = test_db
        app.dependency_overrides[get_current_firebase_user] = token_for_test
        self.client = self.enterContext(TestClient(app))
        self.settings_patch = self.enterContext(patch.object(routes, "load_channel_settings", return_value=self.settings))
        self.enterContext(patch.object(delivery, "load_audience", side_effect=lambda _db, uid: (
            UpdateAudience("undergraduate", "Pakistan", ("technology",)) if uid == self.student
            else UpdateAudience("exploring", "", ())
        )))

    def consent(self, user_id=None):
        user_id = user_id or self.student
        with self.session.begin() as db:
            db.add(StudentUpdatePreferences(user_id=user_id, email_enabled_at=self.now - timedelta(days=1),
                                            email_target_hash=delivery.email_target(db.get(User, user_id))))

    def event(self, user_id=None):
        user_id = user_id or self.student
        key = uuid4()
        with self.session.begin() as db:
            db.add(StudentUpdate(update_id=key, user_id=user_id, category="profile", title="Profile updated",
                                 summary="A genuine profile edit.", url="/profile", published_at=self.now - timedelta(seconds=30)))
        return f"student:{key}"

    def scan(self, *, limit=18, now=None):
        return delivery.scan_notification_events(self.settings, session_factory=self.session, limit=limit, now=now or self.now)

    def dispatch(self, handler, *, now=None, limit=12):
        with httpx.Client(transport=httpx.MockTransport(handler), follow_redirects=False) as client:
            return delivery.dispatch_notifications(self.settings, session_factory=self.session, now=now or self.now,
                                                   client=client, limit=limit)

    def emails(self):
        with self.session() as db:
            return list(db.scalars(select(NotificationDelivery).where(NotificationDelivery.channel == "email")))

    def report(self):
        result = self.client.get(ADMIN, headers={"Authorization": "staff"})
        self.assertEqual(result.status_code, 200, result.text)
        return result.json()

    def test_events_are_private_deduplicated_and_read_source_is_reused(self):
        key = self.event()
        self.event(self.disabled)
        self.settings = ChannelSettings()
        self.assertEqual(self.scan(), 1)
        self.assertEqual(self.scan(), 0)
        with self.session.begin() as db:
            self.assertIsNotNone(db.get(NotificationEvent, (self.student, key)))
            self.assertIsNone(db.get(NotificationEvent, (self.other, key)))
            db.add(StudentUpdateRead(user_id=self.student, notification_id=key))
        self.assertEqual(self.report()["counts"]["read"], 1)
        self.assertEqual(self.report()["total"], 1)
        self.assertEqual(self.client.get(ADMIN, headers={"Authorization": "student"}).status_code, 403)
        self.assertEqual(self.client.get(STUDENT, headers={"Authorization": "disabled"}).status_code, 403)

    def test_missing_provider_unverified_email_and_idempotent_consent(self):
        self.settings_patch.return_value = ChannelSettings()
        self.assertEqual(self.client.put(STUDENT, json={"email_enabled": True},
                                         headers={"Authorization": "student"}).status_code, 409)
        self.settings_patch.return_value = self.settings
        self.assertEqual(self.client.put(STUDENT, json={"email_enabled": True},
                                         headers={"Authorization": "other"}).status_code, 409)
        for _ in range(2):
            result = self.client.put(STUDENT, json={"email_enabled": True}, headers={"Authorization": "student"})
            self.assertEqual(result.status_code, 200, result.text)
            self.assertTrue(result.json()["email_enabled"])
        other = self.client.get(STUDENT, headers={"Authorization": "other"})
        self.assertFalse(other.json()["email_enabled"])

    def test_retry_uses_stable_key_acceptance_is_sent_until_signed_receipt(self):
        self.consent()
        key = self.event()
        self.assertEqual(self.scan(), 1)
        self.assertEqual(self.scan(), 0)
        request_keys = []

        def provider(request):
            request_keys.append(request.headers["Idempotency-Key"])
            self.assertEqual(json.loads(request.content)["to"], ["student@example.invalid"])
            if len(request_keys) == 1:
                return httpx.Response(503, json={"message": "temporary failure"}, headers={"Retry-After": "60"})
            return httpx.Response(201, json={"id": "fixture-mail-id"})

        self.assertEqual(self.dispatch(provider), 1)
        self.assertEqual(self.dispatch(provider, now=self.now + timedelta(seconds=30)), 0)
        self.assertEqual(self.dispatch(provider, now=self.now + timedelta(seconds=60)), 1)
        self.assertEqual(request_keys[0], request_keys[1])
        email = self.emails()[0]
        self.assertEqual((email.status, email.attempt_count, email.event_key), ("sent", 2, key))
        self.assertIsNone(email.delivered_at)
        history = self.client.get(f"{ADMIN}/{email.delivery_id}/attempts", headers={"Authorization": "staff"})
        self.assertEqual([entry["result"] for entry in history.json()["items"]], ["retry_scheduled", "sent"])
        self.assertEqual(self.client.post("/notification-webhooks/resend", content=b"{}").status_code, 401)
        raw = json.dumps({"type": "email.delivered", "data": {"email_id": "fixture-mail-id"},
                          "created_at": self.now.isoformat()}).encode()
        timestamp = str(int(datetime.now(timezone.utc).timestamp()))
        signature = base64.b64encode(hmac.digest(self.signing_key, f"fixture-webhook.{timestamp}.".encode() + raw, "sha256")).decode()
        headers = {"svix-id": "fixture-webhook", "svix-timestamp": timestamp, "svix-signature": f"v1,{signature}"}
        for _ in range(2):
            self.assertEqual(self.client.post("/notification-webhooks/resend", content=raw, headers=headers).status_code, 204)
        self.assertEqual(self.emails()[0].status, "delivered")
        self.assertEqual(self.report()["counts"]["sent"], 0)

    def test_disabling_channels_or_changing_address_prevents_already_queued_send(self):
        self.consent()
        self.event()
        self.scan()
        self.assertEqual(self.client.put(STUDENT, json={"email_enabled": False},
                                         headers={"Authorization": "student"}).status_code, 200)
        self.dispatch(lambda request: self.fail("An unsubscribed address reached the transport."))
        self.assertEqual(self.emails()[0].status, "cancelled")

    def test_permanent_failures_have_no_retry_and_no_raw_provider_error(self):
        self.consent()
        self.event()
        self.scan()
        self.dispatch(lambda _request: httpx.Response(422, json={"message": "private provider details"}))
        email = self.emails()[0]
        result = self.report()
        self.assertEqual(email.status, "permanently_failed")
        self.assertNotIn("private provider details", json.dumps(result))
        self.assertEqual(self.client.post(f"{ADMIN}/{email.delivery_id}/retry",
                                          headers={"Authorization": "staff"}).status_code, 409)

    def test_lease_recovery_does_not_accept_a_late_result_from_the_old_worker(self):
        self.consent()
        self.event()
        self.scan()
        with self.session.begin() as db:
            expired = delivery._claim_delivery(db, self.now)
        with self.session.begin() as db:
            current = delivery._claim_delivery(db, self.now + delivery.LEASE)
        self.assertNotEqual(current, expired)
        with self.session.begin() as db:
            delivery._finish_delivery(db, expired, TransportResult("sent", "http_201", "wrong-id"), self.now + delivery.LEASE)
            self.assertEqual(db.get(NotificationDelivery, current[0]).status, "processing")
            delivery._finish_delivery(db, current, TransportResult("sent", "http_201", "new-id"), self.now + delivery.LEASE)
        with self.session() as db:
            self.assertEqual(db.get(NotificationAttempt, (current[0], 1)).provider_status, "lease_expired")
        self.assertEqual(self.emails()[0].provider_id, "new-id")

    def test_new_verified_opportunities_and_timezone_reminders_exclude_expired_items(self):
        from zoneinfo import ZoneInfo

        local_today = self.now.astimezone(ZoneInfo("Asia/Karachi")).date()
        self.consent()
        with self.session.begin() as db:
            prefs = db.get(StudentUpdatePreferences, self.student)
            prefs.timezone = "Asia/Karachi"
            for label, category, deadline in (("scholarship", "scholarship", local_today + timedelta(days=3)),
                                               ("opening", "admissions", None), ("expired", "admissions", local_today - timedelta(days=2))):
                db.add(EducationOpportunity(opportunity_id=uuid4(), source_id="hec-announcements",
                                            url=f"https://www.hec.gov.pk/{label}", title=label, summary="Official synthetic notice",
                                            category=category, status="published", deadline=deadline,
                                            country="Pakistan", discovered_at=self.now - timedelta(minutes=1),
                                            published_at=self.now - timedelta(minutes=1), last_verified_at=self.now - timedelta(minutes=1)))
        self.assertEqual(self.scan(), 3)
        with self.session() as db:
            events = list(db.scalars(select(NotificationEvent)))
        self.assertEqual({event.event_type for event in events}, {"scholarship", "admissions", "application_deadline"})
        self.assertEqual({event.user_id for event in events}, {self.student})
        self.assertEqual(self.scan(), 0)

    def test_actual_new_course_and_completion_feed_materializes_from_learning_records(self):
        with self.session.begin() as db:
            old, recently_added = "completed-curriculum", "new-python-curriculum"
            for name in (old, recently_added):
                db.add(LearningCourse(id=name, provenance="curated", source_url=f"https://example.invalid/{name}",
                                      publication_status="published", verification_status="verified",
                                      published_at=self.now - timedelta(hours=1),
                                      content={"title": name, "provider": "Publisher fixture", "format": "course",
                                               "category": "Computing", "skills": ["Python"]}))
            db.add(LearningState(user_id=self.student, course_id=old, first_completed_at=self.now - timedelta(minutes=3)))
        with patch("app.services.learning_service.learning_signals", return_value={"academic_level": "Bachelor", "gaps": ["Python"]}):
            self.assertGreaterEqual(self.scan(), 2)
        with self.session() as db:
            types = set(db.scalars(select(NotificationEvent.event_type).where(NotificationEvent.user_id == self.student)))
            self.assertIn("course_completion", types)
            self.assertTrue({"new_personalized_course", "skill_gap_course"} & types)
            saved = delivery.stored_learning_notices(db, self.student, now=self.now)
            self.assertTrue(any(item["title"] == "Learning milestone completed" for item in saved))

    def test_browser_push_rejects_nonapproved_or_malformed_subscriptions(self):
        self.settings_patch.return_value = ChannelSettings(push_public_key="fixture-public-key")
        endpoint = "https://fcm.googleapis.com/fcm/send/fixture"
        public = ec.generate_private_key(ec.SECP256R1()).public_key().public_bytes(
            serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint,
        )
        keys = {"p256dh": base64.urlsafe_b64encode(public).decode().rstrip("="),
                "auth": base64.urlsafe_b64encode(b"x" * 16).decode().rstrip("=")}
        self.assertEqual(validate_push_subscription({"endpoint": endpoint, "keys": keys}), endpoint)
        for invalid in ("https://127.0.0.1/internal", "https://fcm.googleapis.com/not-a-push-path",
                        "https://fcm.googleapis.com@private.example.invalid/fcm/send/fixture"):
            self.assertEqual(self.client.put(STUDENT + "/push", headers={"Authorization": "student"},
                                             json={"endpoint": invalid, "keys": keys}).status_code, 422)
        self.assertFalse(self.client.get(STUDENT, headers={"Authorization": "student"}).json()["push_subscribed"])
        self.assertTrue(self.client.put(STUDENT + "/push", headers={"Authorization": "student"},
                                        json={"endpoint": endpoint, "keys": keys}).json()["push_subscribed"])
        self.assertEqual(self.client.put(STUDENT + "/push", headers={"Authorization": "other"},
                                         json={"endpoint": endpoint, "keys": keys}).status_code, 409)
        self.assertFalse(self.client.delete(STUDENT + "/push",
                                            headers={"Authorization": "student"}).json()["push_subscribed"])


if __name__ == "__main__":
    unittest.main()
