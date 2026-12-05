"""Schedule and observe the bounded official education connector."""

import asyncio
from datetime import datetime, timedelta, timezone
import logging
from uuid import uuid4

from starlette.concurrency import run_in_threadpool

from app.database import SessionLocal
from app.models.education_update_model import EducationSource
from app.services.career_news_service import get_career_news
from app.services.education_updates_service import (
    HEC, HEC_NAME, MAX_CACHED_AGE, import_hec_updates, utc_datetime,
)


logger = logging.getLogger(__name__)
REFRESH_INTERVAL = timedelta(minutes=15)
RETRY_INTERVAL = timedelta(minutes=2)
LEASE_INTERVAL = timedelta(minutes=4)


def source_sync_report(source):
    if source.access_method != "public_api":
        return None
    state = source.sync_state or {}
    return {
        "status": state.get("status", "waiting") if source.enabled else "paused",
        "attempted_at": state.get("attempted_at"),
        "last_success_at": state.get("last_success_at"),
        "last_failure_at": state.get("last_failure_at"),
        "next_attempt_at": utc_datetime(source.sync_due_at) if source.enabled else None,
        "counts": state.get("counts"),
        "consecutive_failures": state.get("consecutive_failures", 0),
    }


def education_refresh_status(db, now=None):
    now = now or datetime.now(timezone.utc)
    source = db.get(EducationSource, HEC)
    if not source or not source.enabled:
        return "paused", None
    state = source.sync_state or {}
    last_success = utc_datetime(state.get("last_success_at"))
    if last_success and now - last_success < MAX_CACHED_AGE:
        status = "stale" if state.get("consecutive_failures") else "live"
    elif state.get("status") in (None, "refreshing"):
        status = "waiting"
    else:
        status = "unavailable"
    return status, last_success


def _claim(db, now, manual):
    source = db.get(EducationSource, HEC, with_for_update=True)
    if not source or not source.enabled:
        return None
    state = source.sync_state or {}
    due = utc_datetime(source.sync_due_at)
    recent_attempt = utc_datetime(state.get("attempted_at"))
    manual_override = manual and state.get("status") != "refreshing" and (
        recent_attempt is None or now - recent_attempt >= RETRY_INTERVAL
    )
    if due and due > now and not manual_override:
        return None
    run = uuid4().hex
    source.sync_state = {**state, "status": "refreshing", "attempted_at": now.isoformat(), "run": run}
    source.sync_due_at = now + LEASE_INTERVAL
    db.commit()
    return run


def _finish(db, run, feed, now):
    source = db.get(EducationSource, HEC, with_for_update=True)
    if not source or not source.enabled or (source.sync_state or {}).get("run") != run:
        return {"candidates_checked": 0, "attempted": False}
    state = {key: value for key, value in source.sync_state.items() if key != "run"}
    publisher = next((item for item in (feed or {}).get("sources", []) if item.get("name") == HEC_NAME), None)
    checked = utc_datetime(publisher.get("checked_at")) if publisher and publisher.get("status") == "live" else None
    counts = {}
    if checked and timedelta(0) <= now - checked < MAX_CACHED_AGE:
        import_hec_updates(db, feed, now=now, report=counts, commit=False)
        state.update(status="live", last_success_at=checked.isoformat(), counts=counts, consecutive_failures=0)
        source.sync_due_at = now + REFRESH_INTERVAL
    else:
        failures = state.get("consecutive_failures", 0) + 1
        state.update(status="retry_scheduled", last_failure_at=now.isoformat(), consecutive_failures=failures)
        source.sync_due_at = now + min(RETRY_INTERVAL * 2 ** min(failures - 1, 4), REFRESH_INTERVAL)
    source.sync_state = state
    db.commit()
    return {"candidates_checked": counts.get("candidates", 0), "attempted": True, "sync": source_sync_report(source)}


def _with_session(operation, *args):
    with SessionLocal() as db:
        return operation(db, *args)


async def refresh_official_education(*, manual=False):
    run = await run_in_threadpool(_with_session, _claim, datetime.now(timezone.utc), manual)
    if not run:
        return {"candidates_checked": 0, "attempted": False}
    try:
        feed = await get_career_news()
    except Exception:
        logger.warning("The official education source could not be refreshed.")
        feed = None
    return await run_in_threadpool(_with_session, _finish, run, feed, datetime.now(timezone.utc))


async def education_maintenance():
    """Check persisted work once a minute and release the lease on the next due attempt."""
    while True:
        try:
            await refresh_official_education()
        except Exception:
            logger.warning("The education refresh could not be recorded.")
        await asyncio.sleep(60)
