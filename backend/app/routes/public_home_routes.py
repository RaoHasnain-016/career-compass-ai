"""Public publisher headlines for the homepage, independent of student records."""

from datetime import datetime, timezone
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.career_model import Career
from app.models.education_update_model import EducationOpportunity, EducationSource
from app.models.learning_model import LearningCourse
from app.models.roadmap_model import RoadmapStage
from app.services.education_updates_service import (
    CATEGORIES, REVIEW_FRESHNESS, SOURCES, public_source_url, source_owns_url, utc_datetime,
)
from app.services.learning_service import public_course_filter


router = APIRouter(prefix="/public", tags=["Public homepage"])


@router.get("/stats")
def homepage_stats(response: Response, db: Session = Depends(get_db)):
    careers = select(func.count()).select_from(Career).where(Career.status.is_(True)).scalar_subquery()
    roadmaps = (
        select(func.count(func.distinct(RoadmapStage.career_id)))
        .join(Career, Career.career_id == RoadmapStage.career_id)
        .where(Career.status.is_(True), RoadmapStage.status.is_(True))
        .scalar_subquery()
    )
    career_count, roadmap_count = db.execute(select(careers, roadmaps)).one()
    response.headers["Cache-Control"] = "public, max-age=60"
    return {"career_count": career_count, "roadmap_count": roadmap_count}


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
            notice.last_verified_at <= now,
            or_(notice.published_at.is_(None), notice.published_at <= now),
            or_(notice.expires_at.is_(None), notice.expires_at > now),
            or_(notice.deadline.is_(None), notice.deadline >= local_date),
            func.trim(notice.institution) == "",
        )
        .order_by(notice.published_at.desc().nulls_last(), notice.discovered_at.desc(), notice.opportunity_id)
        .limit(24)
    )
    items = []
    seen_urls = set()
    for row in rows:
        url = public_source_url(row.url)
        if not url or url in seen_urls or not source_owns_url(row.source_url, url):
            continue
        seen_urls.add(url)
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
def recent_learning(
    response: Response,
    limit: int = Query(default=36, ge=1, le=60),
    db: Session = Depends(get_db),
):
    added_at = func.coalesce(LearningCourse.published_at, LearningCourse.created_at)
    now = datetime.now(timezone.utc)
    public_rows = (
        *public_course_filter(),
        or_(LearningCourse.published_at.is_(None), LearningCourse.published_at <= now),
    )
    total_count = db.scalar(select(func.count()).select_from(LearningCourse).where(*public_rows)) or 0
    # Interleave formats before limiting so a batch of new videos cannot hide
    # all courses, articles or projects from the homepage.
    by_format = func.row_number().over(
        partition_by=LearningCourse.content["format"].as_string(),
        order_by=(added_at.desc().nulls_last(), LearningCourse.id.asc()),
    )
    rows = db.scalars(
        select(LearningCourse)
        .where(*public_rows)
        .order_by(by_format, added_at.desc().nulls_last(), LearningCourse.id.asc())
        .limit(limit)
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
    return {"items": items, "total_count": total_count}
