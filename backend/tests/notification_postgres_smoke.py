"""Check outbox claims and data isolation on a disposable PostgreSQL listener."""

from datetime import datetime, timezone
import os
from unittest.mock import patch
from uuid import uuid4

import firebase_admin
from sqlalchemy import select, text


def main():
    os.environ["DATABASE_URL"] = "postgresql://cc_notifications_qa@127.0.0.1:55696/postgres"
    os.environ["PYTHON_DOTENV_DISABLED"] = "1"
    with patch.dict(firebase_admin._apps, {"[DEFAULT]": object()}):
        from app.database import SessionLocal, engine
        from app.models import NotificationAttempt, NotificationDelivery, NotificationEvent, User
        from app.services.notification_delivery import _claim_delivery, _finish_delivery, setup_notification_schema
        from app.services.notification_transports import TransportResult

    now = datetime.now(timezone.utc)
    student_id, uid = uuid4(), uuid4().hex
    event_key = f"student:{uuid4()}"
    with engine.begin() as connection:
        setup_notification_schema(connection)
        setup_notification_schema(connection)
    with SessionLocal.begin() as db:
        db.add(User(user_id=student_id, firebase_uid=uid, full_name="Synthetic",
                    email=f"{uid}@example.invalid", role="student", status="active"))
        db.flush()
        db.add(NotificationEvent(user_id=student_id, event_key=event_key, event_type="account",
                                 payload={"title": "Synthetic outbox event", "url": "/notifications"}, occurred_at=now))
        db.flush()
        db.add(NotificationDelivery(user_id=student_id, event_key=event_key, channel="email",
                                    status="queued", next_attempt_at=now))

    with SessionLocal.begin() as first:
        claim = _claim_delivery(first, now)
        assert claim is not None
        with SessionLocal.begin() as second:
            assert _claim_delivery(second, now) is None

    with SessionLocal.begin() as db:
        assert _claim_delivery(db, now) is None
        _finish_delivery(db, claim, TransportResult("sent", "http_201", "fixture-provider-id"), now)
        record = db.get(NotificationDelivery, claim[0])
        assert (record.status, record.provider_id, record.delivered_at) == ("sent", "fixture-provider-id", None)
        attempt = db.scalar(select(NotificationAttempt).where(NotificationAttempt.delivery_id == claim[0]))
        assert attempt.result == "sent"

    with engine.begin() as connection:
        protected = connection.execute(text(
            "SELECT COUNT(*) FROM pg_class WHERE relrowsecurity AND relname IN "
            "('notification_events','notification_deliveries','notification_delivery_attempts',"
            "'notification_push_subscriptions','notification_scan_cursor')"
        )).scalar_one()
        assert protected == 5
        connection.execute(text("CREATE ROLE notification_qa_nonmember"))
        connection.execute(text("GRANT SELECT ON notification_events TO notification_qa_nonmember"))
        connection.execute(text("SET LOCAL ROLE notification_qa_nonmember"))
        assert connection.scalar(text("SELECT count(*) FROM notification_events")) == 0
        connection.rollback()
    print("PostgreSQL notification migration, concurrent lease claim, attempt tracking and row access checks passed.")


if __name__ == "__main__":
    main()
