"""Moderation for education announcements and their registered sources."""

from datetime import date, datetime, timezone
from typing import Annotated, Literal
from uuid import UUID, uuid4
import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app.database import SessionLocal, get_db
from app.models import User
from app.models.education_update_model import EducationOpportunity, EducationSource
from app.services.education_maintenance import refresh_official_education, source_sync_report
from app.services.education_updates_service import (
    CATEGORIES, STAGES, education_item, notice_check_allowed, public_source_url,
    source_check_allowed, source_owns_url,
)
from app.services.student_updates_service import FIELD_ALIASES
from app.utils.auth_dependency import get_current_firebase_user


def active_admin(firebase_user=Depends(get_current_firebase_user), db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.firebase_uid == firebase_user.get("uid")))
    if not user or str(user.role).casefold() != "admin" or str(user.status).casefold() != "active":
        raise HTTPException(403, "An active administrator account is required.")
    return user


router = APIRouter(prefix="/admin/education-content", tags=["Education administration"], dependencies=[Depends(active_admin)])


class SourceInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    name: str = Field(min_length=2, max_length=160)
    url: str = Field(max_length=1500)
    country: str = Field(min_length=2, max_length=80)
    enabled: bool = True


ListTerm = Annotated[str, StringConstraints(min_length=1, max_length=100)]


class OpportunityInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    source_id: str = Field(min_length=1, max_length=64)
    title: str = Field(min_length=3, max_length=180)
    summary: str = Field(min_length=3, max_length=1200)
    url: str = Field(max_length=1500)
    application_url: str | None = Field(default=None, max_length=1500)
    category: str = Field(max_length=32)
    organization: str = Field(default="", max_length=160)
    country: str = Field(default="", max_length=80)
    location: str = Field(default="", max_length=120)
    eligibility: str = Field(default="", max_length=1200)
    academic_levels: list[ListTerm] = Field(default_factory=list, max_length=6)
    fields: list[ListTerm] = Field(default_factory=list, max_length=12)
    institution: str = Field(default="", max_length=160)
    qualifications: list[ListTerm] = Field(default_factory=list, max_length=10)
    tags: list[ListTerm] = Field(default_factory=list, max_length=12)
    published_at: datetime | None = None
    deadline: date | None = None


class ReviewInput(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)
    action: Literal["publish", "reject", "mark_broken", "return_to_draft"]
    note: str = Field(min_length=8, max_length=500)


TARGETED_CATEGORIES = {"admissions", "scholarship", "entry_test", "application_deadline", "research", "international"}


def source_data(source):
    return {
        "id": source.source_id, "name": source.name, "url": source.url, "country": source.country,
        "enabled": source.enabled, "access_method": source.access_method,
        "link_check_supported": source_check_allowed(source.url), "sync": source_sync_report(source),
    }


def _application_link(db, raw_url):
    if not raw_url:
        return None
    url = public_source_url(raw_url)
    approved_sources = db.scalars(select(EducationSource.url).where(EducationSource.enabled.is_(True)))
    if not url or not any(source_owns_url(registered, url) for registered in approved_sources):
        raise HTTPException(422, "Register the official application portal as an enabled source before adding its link.")
    return url


def _save(db):
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "This source or announcement URL is already registered.") from None


@router.get("/sources")
def sources(response: Response, db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "private, no-store"
    return {"items": [source_data(row) for row in db.scalars(select(EducationSource).order_by(EducationSource.name))]}


def _write_source(db, row, body):
    url = public_source_url(body.url)
    if not url:
        raise HTTPException(422, "Use an official HTTPS publisher URL.")
    if row and row.url != url and row.access_method == "public_api":
        raise HTTPException(422, "The public API connector uses a fixed publisher URL.")
    if row and not source_owns_url(row.url, url) and db.scalar(
        select(EducationOpportunity.opportunity_id).where(EducationOpportunity.source_id == row.source_id).limit(1)
    ):
        raise HTTPException(409, "Register the other publisher separately to preserve this source's history.")
    if not row:
        row = EducationSource(source_id=uuid4().hex, access_method="manual")
        db.add(row)
    row.name, row.url, row.country, row.enabled = body.name, url, body.country, body.enabled
    _save(db)
    return source_data(row)


@router.post("/sources", status_code=201)
def create_source(body: SourceInput, db: Session = Depends(get_db)):
    return _write_source(db, None, body)


@router.put("/sources/{source_id}")
def update_source(source_id: str, body: SourceInput, db: Session = Depends(get_db)):
    row = db.get(EducationSource, source_id)
    if not row:
        raise HTTPException(404, "Education source not found.")
    return _write_source(db, row, body)


@router.post("/sources/{source_id}/check")
async def check_source(source_id: str):
    def registered_url():
        with SessionLocal() as db:
            source = db.get(EducationSource, source_id)
            return source.url if source else None

    url = await run_in_threadpool(registered_url)
    if not url or not source_check_allowed(url):
        raise HTTPException(422, "Open this source in a browser to verify it manually.")
    return await check_official_link(url)


async def check_official_link(url):
    try:
        async with httpx.AsyncClient(timeout=4, follow_redirects=False, trust_env=False) as client:
            async with client.stream("GET", url) as result:
                status = result.status_code
        return {"reachable": 200 <= status < 300, "status_code": status}
    except httpx.HTTPError:
        return {"reachable": False, "status_code": None}


@router.post("/announcements/{opportunity_id}/check")
async def check_announcement(opportunity_id: UUID):
    def registered_url():
        with SessionLocal() as db:
            row = db.execute(select(EducationOpportunity.url, EducationSource.url)
                             .join(EducationSource).where(EducationOpportunity.opportunity_id == opportunity_id)).one_or_none()
            return row[0] if row and notice_check_allowed(row[1], row[0]) else None

    url = await run_in_threadpool(registered_url)
    if not url:
        raise HTTPException(422, "Open this notice in a browser to verify it manually.")
    return await check_official_link(url)


@router.get("/announcements")
def announcements(response: Response, offset: int = Query(0, ge=0, le=5000), db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "private, no-store"
    rows = db.execute(select(EducationOpportunity, EducationSource).join(EducationSource)
                      .order_by(EducationOpportunity.discovered_at.desc(), EducationOpportunity.opportunity_id)
                      .offset(offset).limit(31)).all()
    return {
        "items": [{**education_item(item, source), "verification_note": item.verification_note} for item, source in rows[:30]],
        "has_more": len(rows) > 30, "categories": CATEGORIES, "levels": STAGES, "fields": list(FIELD_ALIASES),
    }


def _save_draft(db, row, body):
    source = db.get(EducationSource, body.source_id)
    url = public_source_url(body.url)
    if not source or not url or not source_owns_url(source.url, url):
        raise HTTPException(422, "The official link must belong to the selected source.")
    if body.category not in CATEGORIES or not set(body.academic_levels) <= set(STAGES) or not set(body.fields) <= set(FIELD_ALIASES):
        raise HTTPException(422, "Choose valid academic levels, fields, and category.")
    if body.published_at and body.published_at.tzinfo is None:
        raise HTTPException(422, "Specify a publication time with its timezone.")
    values = body.model_dump()
    values["url"] = url
    values["application_url"] = _application_link(db, body.application_url)
    values["qualifications"] = sorted({value.strip().casefold() for value in body.qualifications})
    if not row:
        row = EducationOpportunity()
        db.add(row)
    for key, value in values.items():
        setattr(row, key, value)
    row.status = "draft"
    row.last_verified_at = None
    row.verification_note = ""
    row.expires_at = None
    _save(db)
    return education_item(row, source)


@router.post("/announcements", status_code=201)
def create_announcement(body: OpportunityInput, db: Session = Depends(get_db)):
    return _save_draft(db, None, body)


@router.put("/announcements/{opportunity_id}")
def update_announcement(opportunity_id: UUID, body: OpportunityInput, db: Session = Depends(get_db)):
    row = db.get(EducationOpportunity, opportunity_id)
    if not row:
        raise HTTPException(404, "Education announcement not found.")
    return _save_draft(db, row, body)


@router.post("/announcements/{opportunity_id}/review")
def review_announcement(opportunity_id: UUID, body: ReviewInput, db: Session = Depends(get_db)):
    row = db.get(EducationOpportunity, opportunity_id)
    if not row:
        raise HTTPException(404, "Education announcement not found.")
    source = db.get(EducationSource, row.source_id)
    publishing = body.action == "publish"
    if publishing and (not source.enabled or not source_owns_url(source.url, row.url)):
        raise HTTPException(422, "Publish only with an enabled and matching source.")
    if publishing and row.category in TARGETED_CATEGORIES and not row.academic_levels:
        raise HTTPException(422, "Select the education stages eligible for this opportunity.")
    if publishing:
        row.application_url = _application_link(db, row.application_url)
    row.status = {
        "publish": "published", "reject": "rejected", "mark_broken": "broken", "return_to_draft": "draft",
    }[body.action]
    row.last_verified_at = datetime.now(timezone.utc) if publishing else None
    row.verification_note = body.note
    if publishing:
        row.expires_at = None
    _save(db)
    return education_item(row, source)


@router.post("/refresh-hec")
async def refresh_hec():
    return await refresh_official_education(manual=True)
