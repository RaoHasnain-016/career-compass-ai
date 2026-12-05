"""Persist notification events and deliver them with a database-backed outbox."""

import asyncio
import hashlib
import logging
import re
from datetime import datetime, timedelta, timezone
from urllib.parse import unquote, urlsplit
from uuid import uuid4

import httpx
from sqlalchemy import and_, func, select, text
from sqlalchemy.dialects.postgresql import insert as postgres_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert

from app.database import SessionLocal
from app.models import (
    NotificationAttempt, NotificationDelivery, NotificationEvent, NotificationPushSubscription,
    NotificationScanCursor, StudentUpdate, StudentUpdatePreferences, StudentUpdateRead, User,
)
from app.services.education_updates_service import education_notifications, preference_data, utc_datetime
from app.services.notification_transports import (
    TransportResult, load_channel_settings, notification_client, send_email, send_push,
)
from app.services.student_updates_service import learning_notification_items, load_audience


LOGGER = logging.getLogger(__name__)
ATTEMPT_LIMIT = 5
EXTERNAL_EVENT_WINDOW = timedelta(hours=24)
LEASE = timedelta(minutes=2)
SCAN_INTERVAL_SECONDS = 60
DELIVERY_INTERVAL_SECONDS = 15
COUNT_KEYS = ("queued", "processing", "retry_scheduled", "sent", "delivered", "read", "permanently_failed", "cancelled")


def _now():
    return datetime.now(timezone.utc)


def target_hash(value):
    return hashlib.sha256(value.encode()).hexdigest()


def email_target(user):
    return target_hash(user.email.strip().casefold())


def push_target(subscription):
    return target_hash("|".join([subscription["endpoint"], subscription["keys"]["p256dh"].rstrip("="),
                                 subscription["keys"]["auth"].rstrip("=")]))


def insert_row(db, model):
    insert = sqlite_insert if db.get_bind().dialect.name == "sqlite" else postgres_insert
    return insert(model.__table__)


def setup_notification_schema(connection):
    for model in (NotificationEvent, NotificationDelivery, NotificationAttempt, NotificationPushSubscription, NotificationScanCursor):
        model.__table__.create(connection, checkfirst=True)
        connection.execute(text(f"ALTER TABLE {model.__tablename__} ENABLE ROW LEVEL SECURITY"))
    connection.execute(text("ALTER TABLE student_update_preferences ADD COLUMN IF NOT EXISTS email_enabled_at TIMESTAMPTZ"))
    connection.execute(text("ALTER TABLE student_update_preferences ADD COLUMN IF NOT EXISTS email_target_hash VARCHAR(64)"))


def _student_is_active(user):
    return bool(user and (user.role or "").casefold() == "student" and (user.status or "active").casefold() == "active")


def student_from_token(db, token):
    user = db.scalar(select(User).where(User.firebase_uid == token.get("uid")))
    return user if _student_is_active(user) else None


def token_has_verified_email(token, user):
    token_email = token.get("email")
    return bool(token.get("email_verified") is True and isinstance(token_email, str)
                and token_email.casefold() == user.email.casefold())


def _event_type(notice):
    prefix = notice["id"].split(":")[0]
    if prefix == "deadline":
        return "application_deadline"
    if prefix == "learning":
        return {
            "lesson": "new_lesson",
            "completion": "course_completion",
            "recommendation": (
                "skill_gap_course" if notice["title"] == "New learning for a skill gap" else "new_personalized_course"
            ),
        }[notice["id"].split(":")[1]]
    return notice["category"]


def _event_visible(notice, disabled):
    prefix = notice["id"].split(":")[0]
    return (
        notice["category"] not in disabled
        and (prefix != "education" or "education" not in disabled)
        and (prefix != "deadline" or "deadline" not in disabled)
    )


def _explicit_notices(db, user_id, now):
    rows = db.scalars(
        select(StudentUpdate).where(StudentUpdate.user_id == user_id, StudentUpdate.published_at >= now - timedelta(days=21))
        .order_by(StudentUpdate.published_at.desc(), StudentUpdate.update_id.desc()).limit(100)
    )
    return [
        {
            "id": f"student:{row.update_id}", "title": row.title, "summary": row.summary,
            "category": row.category, "url": row.url, "published_at": utc_datetime(row.published_at).isoformat(),
            "source": "Career Compass AI",
        }
        for row in rows
    ]


def _candidate_notices(db, user_id, prefs, now):
    disabled = set(prefs["disabled_categories"])
    audience = load_audience(db, user_id)
    notices = [*_explicit_notices(db, user_id, now), *education_notifications(db, user_id, audience, prefs, now=now)]
    if "learning" not in disabled:
        notices.extend(learning_notification_items(db, user_id, now=now))
    return [notice for notice in notices if _event_visible(notice, disabled)]


def _is_internal_destination(value):
    return bool(re.fullmatch(r"/(?!/)[^\s\\\x00-\x1f]*", value or ""))


def _consented_targets(db, user, settings):
    channels = settings.channels
    consent = db.get(StudentUpdatePreferences, user.user_id) if channels["email"] else None
    subscription = db.get(NotificationPushSubscription, user.user_id) if channels["push"] else None
    targets = {}
    if consent and consent.email_enabled_at and consent.email_target_hash == email_target(user):
        targets["email"] = (utc_datetime(consent.email_enabled_at), consent.email_target_hash)
    if subscription:
        targets["push"] = (utc_datetime(subscription.enabled_at), push_target(subscription.subscription))
    return targets


def record_notification_events(db, user, settings, now=None):
    """Materialize eligible real events a single time per user, keyed to their existing inbox IDs."""
    now = now or _now()
    prefs = preference_data(db, user.user_id)
    notices = _candidate_notices(db, user.user_id, prefs, now)
    targets = _consented_targets(db, user, settings)
    records = []
    deliveries = []
    for notice in notices:
        occurred = utc_datetime(notice.get("published_at"))
        if not occurred or occurred > now or not _is_internal_destination(notice.get("url")):
            continue
        payload = {**notice, "title": notice["title"][:180], "summary": notice.get("summary", "")[:1200]}
        if notice["id"].startswith("learning:"):
            payload["course_id"] = unquote(urlsplit(notice["url"]).path.rsplit("/", 1)[-1])
        records.append({"user_id": user.user_id, "event_key": notice["id"], "event_type": _event_type(notice),
                        "payload": payload, "occurred_at": occurred, "created_at": now})
        deliveries.append({"user_id": user.user_id, "event_key": notice["id"], "channel": "in_app", "status": "delivered",
                           "delivered_at": now, "created_at": now, "next_attempt_at": None, "target_hash": None})
        if now - occurred >= EXTERNAL_EVENT_WINDOW:
            continue
        for channel, (enabled_at, digest) in targets.items():
            if enabled_at <= occurred:
                deliveries.append({"user_id": user.user_id, "event_key": notice["id"], "channel": channel,
                                   "status": "queued", "target_hash": digest, "next_attempt_at": now,
                                   "created_at": now, "delivered_at": None})
    if not records:
        return 0
    existing_keys = set(db.scalars(select(NotificationEvent.event_key).where(
        NotificationEvent.user_id == user.user_id, NotificationEvent.event_key.in_([row["event_key"] for row in records]),
    )))
    records = [row for row in records if row["event_key"] not in existing_keys]
    if not records:
        return 0
    rows = db.execute(
        insert_row(db, NotificationEvent).values(records).on_conflict_do_nothing().returning(NotificationEvent.event_key)
    )
    created_keys = set(rows.scalars())
    if created_keys:
        deliveries = [row for row in deliveries if row["event_key"] in created_keys]
        db.execute(insert_row(db, NotificationDelivery).values(deliveries).on_conflict_do_nothing())
    return len(created_keys)


def stored_learning_notices(db, user_id, *, now=None):
    """Keep materialized learning notices visible while the source remains available."""
    from app.models import LearningCourse
    from app.services.learning_service import public_course_filter

    now = now or _now()
    rows = db.scalars(
        select(NotificationEvent.payload)
        .join(LearningCourse, LearningCourse.id == NotificationEvent.payload["course_id"].as_string())
        .where(NotificationEvent.user_id == user_id, NotificationEvent.occurred_at >= now - timedelta(days=14),
               *public_course_filter())
        .order_by(NotificationEvent.occurred_at.desc(), NotificationEvent.event_key).limit(20)
    )
    return [{key: value for key, value in item.items() if key != "course_id"} for item in rows]


def scan_notification_events(settings, *, session_factory=SessionLocal, limit=18, now=None):
    """Keep a durable, bounded user cursor so offline students are processed."""
    now = now or _now()
    with session_factory.begin() as db:
        db.execute(insert_row(db, NotificationScanCursor).values(id=1).on_conflict_do_nothing())
        cursor = db.scalar(select(NotificationScanCursor).where(NotificationScanCursor.id == 1)
                           .with_for_update(skip_locked=True))
        if cursor is None:
            return 0
        statement = select(User).where(func.lower(User.role) == "student",
                                       func.lower(func.coalesce(User.status, "active")) == "active")
        if cursor.after_user_id:
            statement = statement.where(User.user_id > cursor.after_user_id)
        users = list(db.scalars(statement.order_by(User.user_id).limit(limit)))
        cursor.after_user_id = users[-1].user_id if len(users) == limit else None
        return sum(record_notification_events(db, user, settings, now) for user in users)


def _claim_delivery(db, now):
    delivery = db.scalar(select(NotificationDelivery).where(
        NotificationDelivery.status.in_(("queued", "retry_scheduled", "processing")),
        NotificationDelivery.next_attempt_at <= now,
    ).order_by(NotificationDelivery.next_attempt_at, NotificationDelivery.delivery_id)
        .limit(1).with_for_update(skip_locked=True))
    if not delivery:
        return None
    if delivery.status == "processing":
        previous = db.get(NotificationAttempt, (delivery.delivery_id, delivery.attempt_count))
        if previous and not previous.finished_at:
            previous.finished_at = now
            previous.result = "failed"
            previous.provider_status = "lease_expired"
        if delivery.attempt_count >= ATTEMPT_LIMIT + bool(delivery.manual_retry_at):
            delivery.status = "permanently_failed"
            delivery.provider_status = "retry_limit"
            delivery.lease_token = None
            delivery.next_attempt_at = None
            return None
    delivery.status = "processing"
    delivery.lease_token = uuid4()
    delivery.last_attempt_at = now
    delivery.next_attempt_at = now + LEASE
    delivery.attempt_count += 1
    db.add(NotificationAttempt(delivery_id=delivery.delivery_id, number=delivery.attempt_count, started_at=now))
    return delivery.delivery_id, delivery.lease_token


def _delivery_target(db, delivery, event, now):
    user = db.get(User, delivery.user_id)
    if not event or not _student_is_active(user) or now - utc_datetime(event.occurred_at) >= EXTERNAL_EVENT_WINDOW:
        return None
    prefs = preference_data(db, user.user_id)
    if not _event_visible(event.payload, set(prefs["disabled_categories"])):
        return None
    if event.event_key.startswith(("education:", "deadline:")):
        notices = education_notifications(db, user.user_id, load_audience(db, user.user_id), prefs, now=now)
        if event.event_key not in {notice["id"] for notice in notices}:
            return None
    if event.event_key.startswith("learning:"):
        if event.event_key not in {notice["id"] for notice in learning_notification_items(db, user.user_id, now=now)}:
            return None
    occurred = utc_datetime(event.occurred_at)
    if delivery.channel == "email":
        consent = db.get(StudentUpdatePreferences, user.user_id)
        if (consent and consent.email_enabled_at and utc_datetime(consent.email_enabled_at) <= occurred
                and consent.email_target_hash == delivery.target_hash == email_target(user)):
            return user.email
    if delivery.channel == "push":
        subscription = db.get(NotificationPushSubscription, user.user_id)
        if (subscription and push_target(subscription.subscription) == delivery.target_hash
                and utc_datetime(subscription.enabled_at) <= occurred):
            return subscription.subscription
    return None


def _attempt_delivery(db, claim, client, settings, now):
    delivery = db.get(NotificationDelivery, claim[0])
    if not delivery or delivery.lease_token != claim[1]:
        return TransportResult("cancelled", "lease_replaced")
    event = db.get(NotificationEvent, (delivery.user_id, delivery.event_key))
    eligible = _delivery_target(db, delivery, event, now)
    if not eligible:
        return TransportResult("cancelled", "recipient_or_source_no_longer_eligible")
    # Release the read session before sending to a provider.
    payload, channel, deadline = event.payload, delivery.channel, utc_datetime(event.occurred_at) + EXTERNAL_EVENT_WINDOW
    db.rollback()
    if not settings.channels.get(channel):
        return TransportResult("temporary", "channel_unconfigured", retry_after=900)
    try:
        if channel == "email":
            return send_email(client, settings, claim[0], eligible, payload)
        ttl = max(0, min(900, int((deadline - now).total_seconds())))
        return send_push(client, settings, claim[0], eligible, payload, ttl)
    except httpx.HTTPError:
        return TransportResult("temporary", "provider_connection_error")
    except (ValueError, ImportError):
        return TransportResult("permanent", "invalid_transport_data")


def _finish_delivery(db, claim, result, now):
    delivery = db.scalar(select(NotificationDelivery).where(NotificationDelivery.delivery_id == claim[0]).with_for_update())
    if not delivery or delivery.lease_token != claim[1]:
        return
    attempt = db.get(NotificationAttempt, (delivery.delivery_id, delivery.attempt_count))
    delivery.provider_status = result.status
    delivery.lease_token = None
    delivery.next_attempt_at = None
    if result.disposition == "temporary":
        delay = timedelta(seconds=max(30 * 2 ** min(delivery.attempt_count - 1, 5), result.retry_after))
        event = db.get(NotificationEvent, (delivery.user_id, delivery.event_key))
        if (delivery.manual_retry_at is None and delivery.attempt_count < ATTEMPT_LIMIT
                and now + delay < utc_datetime(event.occurred_at) + EXTERNAL_EVENT_WINDOW):
            delivery.status = "retry_scheduled"
            delivery.next_attempt_at = now + delay
        else:
            delivery.status = "permanently_failed"
            delivery.provider_status = "retry_limit"
    elif result.disposition == "sent":
        delivery.status = "sent"
        delivery.provider_id = result.provider_id
    else:
        delivery.status = "cancelled" if result.disposition == "cancelled" else "permanently_failed"
    if attempt:
        attempt.finished_at = now
        attempt.result = delivery.status
        attempt.provider_status = result.status
    if result.status == "subscription_expired":
        subscription = db.get(NotificationPushSubscription, delivery.user_id)
        if subscription and push_target(subscription.subscription) == delivery.target_hash:
            db.delete(subscription)


def dispatch_notifications(settings, *, session_factory=SessionLocal, limit=12, now=None, client=None):
    """Lease before transport and finalize under the same lease in a short transaction."""
    if client is None:
        with notification_client() as provider_client:
            return dispatch_notifications(settings, session_factory=session_factory, limit=limit, now=now, client=provider_client)
    processed = 0
    for _ in range(limit):
        with session_factory.begin() as db:
            claim = _claim_delivery(db, now or _now())
        if not claim:
            break
        with session_factory() as db:
            result = _attempt_delivery(db, claim, client, settings, now or _now())
        with session_factory.begin() as db:
            _finish_delivery(db, claim, result, now or _now())
        processed += 1
    return processed


def can_retry(delivery, event, now):
    return (delivery.status == "permanently_failed" and delivery.provider_status == "retry_limit"
            and not delivery.manual_retry_at and now < utc_datetime(event.occurred_at) + EXTERNAL_EVENT_WINDOW)


def retry_delivery(db, delivery_id, settings, now=None):
    now = now or _now()
    delivery = db.scalar(select(NotificationDelivery).where(NotificationDelivery.delivery_id == delivery_id).with_for_update())
    if not delivery:
        return None
    event = db.get(NotificationEvent, (delivery.user_id, delivery.event_key))
    if (not can_retry(delivery, event, now) or not settings.channels.get(delivery.channel)
            or not _delivery_target(db, delivery, event, now)):
        return False
    delivery.status = "retry_scheduled"
    delivery.next_attempt_at = now
    delivery.manual_retry_at = now
    db.commit()
    return True


def apply_email_receipt(db, event_type, provider_id, reported_at, now=None):
    now = now or _now()
    delivery = db.scalar(select(NotificationDelivery).where(
        NotificationDelivery.channel == "email", NotificationDelivery.provider_id == provider_id,
    ).with_for_update())
    if not delivery:
        return False
    if event_type == "email.complained":
        consent = db.get(StudentUpdatePreferences, delivery.user_id)
        if consent and consent.email_target_hash == delivery.target_hash:
            consent.email_enabled_at = None
            consent.email_target_hash = None
        if delivery.status == "delivered":
            delivery.provider_status = event_type
    if delivery.status == "sent":
        delivery.provider_status = event_type
        if event_type == "email.delivered":
            delivery.status = "delivered"
            delivery.delivered_at = min(utc_datetime(reported_at) or now, now)
        else:
            delivery.status = "permanently_failed"
    db.commit()
    return True


def delivery_report(db, settings, *, offset=0, limit=25, now=None):
    now = now or _now()
    read_join = and_(StudentUpdateRead.user_id == NotificationDelivery.user_id,
                     StudentUpdateRead.notification_id == NotificationDelivery.event_key)
    counts = {key: 0 for key in COUNT_KEYS}
    for status, count in db.execute(select(NotificationDelivery.status, func.count()).group_by(NotificationDelivery.status)):
        counts[status] = count
    counts["read"] = db.scalar(select(func.count()).select_from(NotificationDelivery).join(StudentUpdateRead, read_join)
                               .where(NotificationDelivery.channel == "in_app"))
    counts["delivered"] -= counts["read"]
    latest = db.execute(select(NotificationDelivery, NotificationEvent, StudentUpdateRead.read_at)
                        .join(NotificationEvent, and_(NotificationEvent.user_id == NotificationDelivery.user_id,
                                                      NotificationEvent.event_key == NotificationDelivery.event_key))
                        .outerjoin(StudentUpdateRead, read_join)
                        .order_by(NotificationDelivery.created_at.desc(), NotificationDelivery.delivery_id)
                        .offset(offset).limit(limit)).all()
    items = [
        {
            "delivery_id": str(delivery.delivery_id), "event_id": delivery.event_key, "event_type": event.event_type,
            "title": event.payload["title"], "channel": delivery.channel,
            "status": "read" if read_at and delivery.channel == "in_app" else delivery.status,
            "attempt_count": delivery.attempt_count, "last_attempt_at": delivery.last_attempt_at,
            "next_attempt_at": delivery.next_attempt_at if delivery.status != "processing" else None,
            "created_at": delivery.created_at, "delivered_at": delivery.delivered_at, "provider_status": delivery.provider_status,
            "can_retry": settings.channels.get(delivery.channel, False) and can_retry(delivery, event, now),
        }
        for delivery, event, read_at in latest
    ]
    return {"counts": counts, "items": items, "channels": settings.channels, "offset": offset,
            "limit": limit, "total": sum(counts.values())}


def delivery_attempt_history(db, delivery_id):
    if not db.get(NotificationDelivery, delivery_id):
        return None
    rows = db.scalars(select(NotificationAttempt).where(NotificationAttempt.delivery_id == delivery_id)
                      .order_by(NotificationAttempt.number))
    return [
        {"number": row.number, "started_at": row.started_at, "finished_at": row.finished_at, "result": row.result,
         "provider_status": row.provider_status}
        for row in rows
    ]


async def notification_delivery_maintenance():
    counter = 0
    while True:
        settings = load_channel_settings()
        try:
            if counter % (SCAN_INTERVAL_SECONDS // DELIVERY_INTERVAL_SECONDS) == 0:
                await asyncio.to_thread(scan_notification_events, settings)
        except Exception as error:
            LOGGER.error("Notification event scan failed (%s)", type(error).__name__)
        try:
            await asyncio.to_thread(dispatch_notifications, settings)
        except Exception as error:
            LOGGER.error("Notification queue processing failed (%s)", type(error).__name__)
        counter += 1
        await asyncio.sleep(DELIVERY_INTERVAL_SECONDS)
