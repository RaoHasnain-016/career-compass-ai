import asyncio
from datetime import date
from typing import Annotated, Literal
from uuid import NAMESPACE_URL, UUID, uuid5

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, Field, StringConstraints
from sqlalchemy import select
from starlette.concurrency import run_in_threadpool

from app.database import SessionLocal
from app.models import Career, RoadmapStage, StudentUpdate, User
from app.models.education_update_model import SavedEducationOpportunity, StudentUpdatePreferences
from app.services.career_news_service import get_career_news
from app.services.education_maintenance import education_refresh_status
from app.services.education_updates_service import (
    CATEGORIES, HEC_NAME, PREFERENCE_CATEGORIES, _insert, education_feed, education_notifications, import_hec_updates,
    preference_data, valid_timezone, visible_education_opportunity,
)
from app.services.notification_delivery import stored_learning_notices
from app.services.student_updates_service import (
    INBOX_LIMIT, archive_visible_notification, archived_items, inbox_items, learning_notification_items, load_audience, mark_visible_read,
    news_category, news_matches, restore_notification,
)
from app.services.university_suggestion_service import get_university_suggestions
from app.utils.auth_dependency import get_current_firebase_user


router = APIRouter(prefix="/student-updates", tags=["Student Updates"])

NotificationId = Annotated[str, StringConstraints(min_length=1, max_length=120)]


class ReadNotifications(BaseModel):
    ids: list[NotificationId] = Field(min_length=1, max_length=INBOX_LIMIT)


class NotificationPreferencesBody(BaseModel):
    disabled_categories: list[Annotated[str, StringConstraints(max_length=32)]] = Field(max_length=24)
    reminder_days: list[Literal[1, 3, 7]] = Field(max_length=3)
    timezone: Annotated[str, StringConstraints(min_length=1, max_length=80)]


def current_student_id(firebase_user=Depends(get_current_firebase_user)) -> UUID:
    with SessionLocal() as db:
        user = db.scalar(select(User).where(User.firebase_uid == firebase_user.get("uid")))
        if not user:
            raise HTTPException(404, "Student account not found. Please sign in again.")
        if str(user.role).casefold() != "student" or str(user.status or "active").casefold() != "active":
            raise HTTPException(403, "Student updates are for active student accounts.")
        return user.user_id


def get_audience(user_id):
    with SessionLocal() as db:
        return load_audience(db, user_id)


def get_inbox(user_id, audience, articles, read_ids=None):
    with SessionLocal() as db:
        prefs = preference_data(db, user_id)
        related = education_notifications(db, user_id, audience, prefs)
        if "learning" not in prefs["disabled_categories"]:
            related.extend(learning_notification_items(db, user_id))
            related.extend(stored_learning_notices(db, user_id))
        career_articles = [article for article in articles if article.get("source") != HEC_NAME]
        items = inbox_items(db, user_id, audience, career_articles, additional=related, disabled=prefs["disabled_categories"])
        if read_ids is not None:
            return mark_visible_read(db, user_id, items, read_ids)
        return items


async def fetch_updates(user_id):
    audience = await run_in_threadpool(get_audience, user_id)
    feed = await feed_for_audience(audience)
    if feed.get("items"):
        await run_in_threadpool(refresh_education, feed)
    return audience, feed


def refresh_education(feed):
    with SessionLocal() as db:
        return import_hec_updates(db, feed)


async def feed_for_audience(audience):
    if audience.stage == "exploring" or not (audience.fields or audience.country or audience.career):
        return {"items": [], "checked_at": None, "status": "profile_needed", "sources": []}
    return await get_career_news()


@router.get("/notifications")
async def notifications(response: Response, user_id: UUID = Depends(current_student_id)):
    response.headers["Cache-Control"] = "private, no-store"
    audience, feed = await fetch_updates(user_id)
    items = await run_in_threadpool(get_inbox, user_id, audience, feed["items"])
    return {
        "items": items,
        "unread_count": sum(not item["read"] for item in items),
        "refreshed_at": feed["checked_at"],
        "feed_status": feed["status"],
        "feed_sources": feed.get("sources", []),
        "stage": audience.stage,
        "career_focus": audience.career or None,
    }


@router.post("/notifications/read")
async def read_notifications(
    body: ReadNotifications, response: Response, user_id: UUID = Depends(current_student_id),
):
    response.headers["Cache-Control"] = "private, no-store"
    audience, feed = await fetch_updates(user_id)
    return await run_in_threadpool(get_inbox, user_id, audience, feed["items"], body.ids)


@router.get("/notifications/history")
def notification_history(
    response: Response, offset: int = Query(0, ge=0, le=5000), user_id: UUID = Depends(current_student_id),
):
    response.headers["Cache-Control"] = "private, no-store"
    with SessionLocal() as db:
        return archived_items(db, user_id, offset=offset)


@router.put("/notifications/roadmap/{stage_id}", status_code=204)
def record_roadmap_check(stage_id: UUID, user_id: UUID = Depends(current_student_id)):
    with SessionLocal() as db:
        stage = db.execute(
            select(RoadmapStage.title, RoadmapStage.career_id)
            .join(Career, Career.career_id == RoadmapStage.career_id)
            .where(RoadmapStage.stage_id == stage_id, RoadmapStage.status.is_(True), Career.status.is_(True))
        ).one_or_none()
        if not stage:
            raise HTTPException(404, "This roadmap milestone is unavailable.")
        db.execute(_insert(StudentUpdate.__table__, db.get_bind()).values(
            update_id=uuid5(NAMESPACE_URL, f"career-compass:roadmap:{user_id}:{stage_id}"),
            user_id=user_id, category="roadmap", title="Roadmap milestone checked", summary=stage.title,
            url=f"/roadmap-stage?careerId={stage.career_id}&stageId={stage_id}",
        ).on_conflict_do_nothing(index_elements=["update_id"]))
        db.commit()
    return Response(status_code=204, headers={"Cache-Control": "private, no-store"})


@router.put("/notifications/archive/{notification_id}")
async def archive_notification(
    notification_id: NotificationId, response: Response, user_id: UUID = Depends(current_student_id),
):
    response.headers["Cache-Control"] = "private, no-store"
    audience, feed = await fetch_updates(user_id)
    items = await run_in_threadpool(get_inbox, user_id, audience, feed["items"])

    def archive():
        with SessionLocal() as db:
            return archive_visible_notification(db, user_id, items, notification_id)

    if not await run_in_threadpool(archive):
        raise HTTPException(404, "Notification not found.")
    return {"archived": True}


@router.delete("/notifications/archive/{notification_id}")
def unarchive_notification(
    notification_id: NotificationId, response: Response, user_id: UUID = Depends(current_student_id),
):
    response.headers["Cache-Control"] = "private, no-store"
    with SessionLocal() as db:
        if not restore_notification(db, user_id, notification_id):
            raise HTTPException(404, "Archived notification not found.")
    return {"archived": False}


@router.get("/notifications/preferences")
def notification_preferences(response: Response, user_id: UUID = Depends(current_student_id)):
    response.headers["Cache-Control"] = "private, no-store"
    with SessionLocal() as db:
        return preference_data(db, user_id)


@router.put("/notifications/preferences")
def save_notification_preferences(
    body: NotificationPreferencesBody, response: Response, user_id: UUID = Depends(current_student_id),
):
    response.headers["Cache-Control"] = "private, no-store"
    if not set(body.disabled_categories) <= PREFERENCE_CATEGORIES or not valid_timezone(body.timezone):
        raise HTTPException(422, "Choose a supported notification category and timezone.")
    payload = {"disabled_categories": sorted(set(body.disabled_categories)), "reminder_days": sorted(set(body.reminder_days), reverse=True),
               "timezone": body.timezone}
    with SessionLocal() as db:
        statement = _insert(StudentUpdatePreferences.__table__, db.get_bind()).values(user_id=user_id, **payload)
        db.execute(statement.on_conflict_do_update(index_elements=["user_id"], set_=payload))
        db.commit()
    return payload


@router.get("/education")
async def education_updates(
    response: Response, q: str = Query("", max_length=100), category: str | None = Query(None, max_length=32),
    location: str = Query("", max_length=120), university: str = Query("", max_length=160),
    deadline_from: date | None = None, deadline_to: date | None = None,
    sort: Literal["recent", "deadline"] = "recent",
    saved: bool = False, offset: int = Query(0, ge=0, le=5000), limit: int = Query(12, ge=1, le=24),
    user_id: UUID = Depends(current_student_id),
):
    response.headers["Cache-Control"] = "private, no-store"
    if category and category not in CATEGORIES:
        raise HTTPException(422, "Unknown education category.")
    if deadline_from and deadline_to and deadline_from > deadline_to:
        raise HTTPException(422, "The end of the deadline range must be on or after the start.")

    def read():
        audience = get_audience(user_id)
        with SessionLocal() as db:
            status, refreshed_at = education_refresh_status(db)
            rows = education_feed(
                db, user_id, audience, query=q, category=category, location=location, university=university,
                deadline_from=deadline_from, deadline_to=deadline_to, sort=sort, only_saved=saved, offset=offset, limit=limit,
            )
        return {
            **rows, "categories": CATEGORIES, "refreshed_at": refreshed_at,
            "source_status": "profile_needed" if audience.stage == "exploring" else status,
        }

    return await run_in_threadpool(read)


@router.get("/education/{opportunity_id}")
def education_detail(opportunity_id: UUID, response: Response, user_id: UUID = Depends(current_student_id)):
    response.headers["Cache-Control"] = "private, no-store"
    with SessionLocal() as db:
        item = visible_education_opportunity(db, user_id, opportunity_id)
        if not item:
            raise HTTPException(404, "This opportunity is unavailable for your profile.")
        item["saved"] = db.get(SavedEducationOpportunity, (user_id, opportunity_id)) is not None
        return item


@router.put("/education/{opportunity_id}/saved")
def save_education_opportunity(opportunity_id: UUID, response: Response, user_id: UUID = Depends(current_student_id)):
    response.headers["Cache-Control"] = "private, no-store"
    with SessionLocal() as db:
        if not visible_education_opportunity(db, user_id, opportunity_id):
            raise HTTPException(404, "This opportunity is unavailable for your profile.")
        statement = _insert(SavedEducationOpportunity.__table__, db.get_bind()).values(user_id=user_id, opportunity_id=opportunity_id)
        db.execute(statement.on_conflict_do_nothing())
        db.commit()
    return {"saved": True}


@router.delete("/education/{opportunity_id}/saved")
def unsave_education_opportunity(opportunity_id: UUID, response: Response, user_id: UUID = Depends(current_student_id)):
    response.headers["Cache-Control"] = "private, no-store"
    with SessionLocal() as db:
        saved = db.get(SavedEducationOpportunity, (user_id, opportunity_id))
        if saved:
            db.delete(saved)
            db.commit()
    return {"saved": False}


@router.get("/universities")
async def universities(response: Response, user_id: UUID = Depends(current_student_id)):
    response.headers["Cache-Control"] = "private, no-store"
    audience = await run_in_threadpool(get_audience, user_id)
    field = audience.fields[0] if audience.fields else ""
    suggestions, feed = await asyncio.gather(
        get_university_suggestions(country=audience.country, field=field, stage=audience.stage),
        feed_for_audience(audience),
    )
    admissions = [
        {key: item.get(key) for key in ("id", "title", "summary", "source", "url", "published_at", "expires_at")}
        for item in feed["items"]
        if news_matches(item, audience) and news_category(item) == "admissions"
    ][:5]
    return {
        **suggestions, "profile_country": audience.country, "profile_field": field,
        "admissions_updates": admissions, "admissions_status": feed["status"],
    }
