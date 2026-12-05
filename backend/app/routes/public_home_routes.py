"""Public publisher headlines for the homepage, independent of student records."""

from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Response
from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.education_update_model import EducationOpportunity, EducationSource
from app.models.learning_model import LearningCourse
from app.services.education_updates_service import (
    CATEGORIES, REVIEW_FRESHNESS, SOURCES, public_source_url, source_owns_url, utc_datetime,
)
from app.services.learning_service import public_course_filter


router = APIRouter(prefix="/public", tags=["Public homepage"])


@router.get("/education")
def education_headlines(response: Response, db: Session = Depends(get_db)):
    now = datetime.now(timezone.utc)
    local_date = now.astimezone(ZoneInfo("Asia/Karachi")).date()
    notice = EducationOpportunity
    publisher = EducationSource
    official_sources = {(source_id, url) for source_id, _, url, _ in SOURCES}
    rows = db.execute(
        select(notice.title, notice.category, notice.url, notice.published_at, notice.deadline,
               publisher.name, publisher.url.label("source_url"))
        .join(publisher)
        .where(
            or_(*(and_(publisher.source_id == source_id, publisher.url == url) for source_id, url in official_sources)),
            publisher.enabled.is_(True),
            notice.status == "published",
            notice.last_verified_at >= now - REVIEW_FRESHNESS,
            or_(notice.published_at.is_(None), notice.published_at <= now),
            or_(notice.expires_at.is_(None), notice.expires_at > now),
            or_(notice.deadline.is_(None), notice.deadline >= local_date),
            func.trim(notice.institution) == "",
        )
        .order_by(notice.published_at.desc().nulls_last(), notice.discovered_at.desc(), notice.opportunity_id)
        .limit(24)
    )
    items = []
    for row in rows:
        url = public_source_url(row.url)
        if not url or not source_owns_url(row.source_url, url):
            continue
        items.append({
            "title": row.title, "category": CATEGORIES.get(row.category, "Education updates"),
            "url": url, "source": row.name, "published_at": utc_datetime(row.published_at),
            "deadline": row.deadline,
        })
        if len(items) == 3:
            break
    response.headers["Cache-Control"] = "public, max-age=60"
    return {"items": items}


@router.get("/learning")
def recent_learning(response: Response, db: Session = Depends(get_db)):
    added_at = func.coalesce(LearningCourse.published_at, LearningCourse.created_at)
    now = datetime.now(timezone.utc)
    rows = db.scalars(
        select(LearningCourse)
        .where(*public_course_filter(), LearningCourse.provenance == "curated",
               added_at.between(now - timedelta(days=30), now))
        .order_by(added_at.desc(), LearningCourse.id.asc())
        .limit(8)
    )
    items = []
    for row in rows:
        data = row.content
        if not all(data.get(key) for key in ("title", "provider", "format", "category")):
            continue
        items.append({
            **{key: data.get(key) for key in ("title", "provider", "format", "category", "difficulty", "duration_minutes")},
            "id": row.id, "skills": (data.get("skills") or [])[:4], "foundation": bool(data.get("foundation")),
            "lesson_count": len(data.get("lessons") or []),
        })
    response.headers["Cache-Control"] = "public, max-age=300"
    return {"items": items}
