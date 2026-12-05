"""Scheduled, review-first discovery of learning links from approved publishers."""

import asyncio
from datetime import timedelta
import logging
import os
from uuid import uuid4

from sqlalchemy import or_, select, text, update
from sqlalchemy.dialects.postgresql import insert as postgres_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert

from app.database import SessionLocal
from app.models.learning_model import LearningCourse
from app.models.learning_sync_model import LearningSyncSource
from app.services.learning_feeds import CROSSREF_ENDPOINT, PUBLISHER_FEEDS, fetch_crossref_articles, fetch_publisher_articles
from app.services.learning_service import (
    apply_provider_metadata, aware_date, date_string, learning_insert, purge_expired_provider_metadata, utc_now,
)
from app.services.learning_sources import (
    LearningSourceError, approved_youtube_channels, discover_youtube_channel_playlists, fetch_youtube_playlist,
    youtube_key_configured,
)


logger = logging.getLogger(__name__)
SOURCE_NAMES = {source: info[0] for source, info in PUBLISHER_FEEDS.items()} | {
    "crossref": "Crossref scholarly metadata", "youtube": "YouTube",
}
COUNTS = ("discovered", "new", "duplicates", "rejected", "refreshed", "broken", "expired", "temporary_failures")
SYNC_INTERVAL = timedelta(hours=12)
SYNC_LEASE = timedelta(minutes=15)
YOUTUBE_REFRESH_CUTOFF = timedelta(days=1)
_START_DELAY_SECONDS = 45
_POLL_SECONDS = 60


class LearningSyncUnavailable(RuntimeError):
    def __init__(self, status_code, message):
        super().__init__(message)
        self.status_code = status_code


def setup_learning_sync_schema(connection):
    table = LearningSyncSource.__table__
    table.create(connection, checkfirst=True)
    insert = sqlite_insert if connection.dialect.name == "sqlite" else postgres_insert
    if connection.dialect.name == "postgresql":
        connection.execute(text("ALTER TABLE learning_sync_sources ENABLE ROW LEVEL SECURITY"))
    connection.execute(insert(table).values([{"id": source} for source in SOURCE_NAMES]).on_conflict_do_nothing())


def _scheduler_enabled():
    return os.getenv("LEARNING_SYNC_ENABLED", "true").strip().lower() in {"1", "true", "yes"}


def _configured(source):
    if source == "youtube":
        return youtube_key_configured()
    return source in SOURCE_NAMES


def _source_payload(row):
    source = row.id
    return {
        "id": source,
        "name": SOURCE_NAMES[source],
        "source_url": PUBLISHER_FEEDS[source][1] if source in PUBLISHER_FEEDS
        else CROSSREF_ENDPOINT if source == "crossref" else None,
        "configured": _configured(source),
        "enabled": row.enabled,
        "status": row.status,
        "next_run_at": date_string(row.next_run_at),
        "last_started_at": date_string(row.last_started_at),
        "last_finished_at": date_string(row.last_finished_at),
        "last_success_at": date_string(row.last_success_at),
        "last_failure_at": date_string(row.last_failure_at),
        "failure_count": row.failure_count,
        "last_error": row.last_error,
        "last_counts": {key: (row.last_counts or {}).get(key, 0) for key in COUNTS},
        "total_imported": row.total_imported,
        "approved_channels": len(approved_youtube_channels()) if source == "youtube" else None,
        "interval_minutes": int(SYNC_INTERVAL.total_seconds() / 60),
    }


def list_sync_sources(db):
    rows = db.scalars(select(LearningSyncSource).order_by(LearningSyncSource.id)).all()
    return {"scheduler_enabled": _scheduler_enabled(), "items": [_source_payload(row) for row in rows if row.id in SOURCE_NAMES]}


def set_sync_source_enabled(db, source, enabled):
    row = _source_row(db, source)
    row.enabled = enabled
    if enabled:
        row.next_run_at = None
    db.commit()
    return _source_payload(row)


def queue_learning_sync(db, source):
    row = _source_row(db, source)
    if not _configured(source):
        raise LearningSyncUnavailable(503, "Configure a server YouTube API key to refresh this source.")
    if not row.enabled:
        raise LearningSyncUnavailable(409, "Enable this source before refreshing it.")
    now = utc_now()
    if row.lease_until and aware_date(row.lease_until) > now:
        raise LearningSyncUnavailable(409, "This source is already refreshing.")
    row.next_run_at = now
    row.status = "queued"
    db.commit()
    return _source_payload(row)


def _source_row(db, source):
    if source not in SOURCE_NAMES:
        raise LearningSyncUnavailable(404, "This learning source is unknown.")
    row = db.scalar(select(LearningSyncSource).where(LearningSyncSource.id == source).with_for_update())
    if row is None:
        raise LearningSyncUnavailable(503, "The learning source migration has not been applied.")
    return row


def _claim(db, source, now, *, force):
    if source not in SOURCE_NAMES:
        raise LearningSyncUnavailable(404, "This learning source is unknown.")
    if not _configured(source):
        raise LearningSyncUnavailable(503, "Configure a server YouTube API key to refresh this source.")
    token = str(uuid4())
    statement = update(LearningSyncSource).where(
        LearningSyncSource.id == source, LearningSyncSource.enabled.is_(True),
        or_(LearningSyncSource.lease_until.is_(None), LearningSyncSource.lease_until <= now),
    )
    if not force:
        statement = statement.where(or_(LearningSyncSource.next_run_at.is_(None), LearningSyncSource.next_run_at <= now))
    acquired = db.execute(statement.values(
        lease_token=token, lease_until=now + SYNC_LEASE, status="running", last_started_at=now,
    )).rowcount
    db.commit()
    if acquired:
        return token
    if force:
        row = _source_row(db, source)
        message = "Enable this source before refreshing it." if not row.enabled else "This source is already refreshing."
        raise LearningSyncUnavailable(409, message)
    return None


def _youtube_entries(db, counts, now):
    channels = approved_youtube_channels()
    stale = db.scalars(select(LearningCourse.id).where(
        LearningCourse.provenance == "youtube",
        LearningCourse.publication_status != "archived",
        LearningCourse.verification_status.in_(("verified", "expired")),
        or_(LearningCourse.last_verified_at.is_(None), LearningCourse.last_verified_at < now - YOUTUBE_REFRESH_CUTOFF),
    ).order_by(LearningCourse.last_verified_at.asc().nulls_last(), LearningCourse.id).limit(6)).all()
    db.rollback()
    discovered = []
    errors = []
    for channel in channels:
        try:
            discovered.extend(discover_youtube_channel_playlists(channel))
        except LearningSourceError as error:
            errors.append(str(error))
    counts["discovered"] = len(discovered)
    counts["rejected"] = discovered.count(None)
    visited = [f"youtube-{item}" for item in discovered if item]
    known = set(db.scalars(select(LearningCourse.id).where(LearningCourse.id.in_(visited)))) if visited else set()
    db.rollback()
    new = [item_id for item_id in dict.fromkeys(visited) if item_id not in known]
    counts["duplicates"] = len(visited) - len(new)
    snapshots, rejected = {}, {}
    for item_id in [*stale, *new]:
        try:
            snapshots[item_id] = fetch_youtube_playlist(item_id.removeprefix("youtube-"))
        except LearningSourceError as error:
            if error.status in ("not_found", "incomplete"):
                rejected[item_id] = "broken" if error.status == "not_found" else "unverified"
            else:
                errors.append(str(error))
                if error.status == "unconfigured":
                    break
    return snapshots, rejected, errors


def _save_articles(db, candidates, counts, now):
    lookup = {form for item in candidates for form in (item["source_url"], item["source_url"].rstrip("/"))}
    existing = set(db.scalars(select(LearningCourse.source_url).where(LearningCourse.source_url.in_(lookup)))) if lookup else set()
    for candidate in candidates:
        url = candidate["source_url"]
        if url in existing or url.rstrip("/") in existing:
            counts["duplicates"] += 1
            continue
        content = {key: value for key, value in candidate.items() if key not in ("id", "source_url")}
        content["discovered_at"] = date_string(now)
        inserted = db.execute(learning_insert(db)(LearningCourse).values(
            id=candidate["id"], source_url=url, provenance="publisher", content=content,
            publication_status="draft", verification_status="unverified",
        ).on_conflict_do_nothing()).rowcount
        counts["new" if inserted else "duplicates"] += 1
        existing.add(url)


def _save_youtube(db, snapshots, rejected, counts, started_at):
    existing = {
        row.id: row for row in db.scalars(select(LearningCourse).where(
            LearningCourse.id.in_(sorted({*snapshots, *rejected})),
        ).order_by(LearningCourse.id).with_for_update())
    } if snapshots or rejected else {}
    for course_id, snapshot in snapshots.items():
        row = existing.get(course_id)
        if row is None:
            draft = LearningCourse(content={})
            apply_provider_metadata(draft, snapshot)
            inserted = db.execute(learning_insert(db)(LearningCourse).values(
                id=course_id, source_url=draft.source_url, provenance="youtube", content=draft.content,
                publication_status="draft", verification_status="verified", last_verified_at=draft.last_verified_at,
            ).on_conflict_do_nothing()).rowcount
            counts["new" if inserted else "duplicates"] += 1
        elif row.provenance == "youtube" and row.publication_status != "archived" and (
            not row.last_verified_at or aware_date(row.last_verified_at) <= started_at
        ):
            apply_provider_metadata(row, snapshot)
            counts["refreshed"] += 1
    for course_id, status in rejected.items():
        row = existing.get(course_id)
        counts["rejected"] += 1
        if row is None or row.provenance != "youtube" or row.publication_status == "archived":
            continue
        if row.last_verified_at and aware_date(row.last_verified_at) > started_at:
            continue
        if row.publication_status == "published":
            row.publication_status = "draft"
        row.verification_status = status
        if status == "broken":
            counts["broken"] += 1


def _finish(db, row, counts, errors, now):
    row.lease_token = row.lease_until = None
    row.last_finished_at = now
    row.last_counts = counts
    row.total_imported += counts["new"]
    row.last_error = errors[0][:240] if errors else None
    if errors:
        row.failure_count += 1
        row.last_failure_at = now
        row.status = "retry_scheduled"
        row.next_run_at = now + timedelta(minutes=min(360, 5 * (2 ** min(row.failure_count - 1, 7))))
    else:
        row.failure_count = 0
        row.last_success_at = now
        row.status = "succeeded"
        row.next_run_at = now + SYNC_INTERVAL
    db.commit()
    return _source_payload(row)


def sync_learning_source(db, source, *, force=False):
    started_at = utc_now()
    token = _claim(db, source, started_at, force=force)
    if not token:
        return None
    counts = dict.fromkeys(COUNTS, 0)
    articles, snapshots, rejected, errors = [], {}, {}, []
    try:
        if source == "youtube":
            snapshots, rejected, errors = _youtube_entries(db, counts, started_at)
        elif source == "crossref":
            counts["discovered"], articles = fetch_crossref_articles(mailto=os.getenv("CROSSREF_MAILTO", ""))
            counts["rejected"] = counts["discovered"] - len(articles)
        else:
            counts["discovered"], articles = fetch_publisher_articles(source)
            counts["rejected"] = counts["discovered"] - len(articles)
    except LearningSourceError as error:
        errors.append(str(error))

    finished_at = utc_now()
    row = _source_row(db, source)
    if row.lease_token != token:
        db.rollback()
        raise LearningSyncUnavailable(409, "This refresh lease was replaced by a newer job.")
    if row.enabled:
        if source == "youtube":
            _save_youtube(db, snapshots, rejected, counts, started_at)
            db.flush()
            counts["expired"] = purge_expired_provider_metadata(db, commit=False)
        else:
            _save_articles(db, articles, counts, finished_at)
    counts["temporary_failures"] = len(errors)
    return _finish(db, row, counts, errors, finished_at)


def run_due_learning_sync():
    for source in SOURCE_NAMES:
        if _configured(source):
            with SessionLocal() as db:
                try:
                    sync_learning_source(db, source)
                except Exception:
                    logger.exception("Learning content refresh failed for %s", source)


async def learning_sync_loop():
    if not _scheduler_enabled():
        return
    await asyncio.sleep(_START_DELAY_SECONDS)
    while True:
        await asyncio.to_thread(run_due_learning_sync)
        await asyncio.sleep(_POLL_SECONDS)
