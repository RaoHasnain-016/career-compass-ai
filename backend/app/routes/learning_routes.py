import os
import re
from concurrent.futures import ThreadPoolExecutor
from collections import Counter
from typing import Annotated, Literal
from urllib.parse import urlsplit
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.learning_model import LearningCourse
from app.models.resource_model import LearningResource
from app.models.user_model import User
from app.services.education_stage_service import education_stage
from app.services.learning_media import approved_playback, lesson_playback
from app.services.learning_playback import save_playback_position
from app.services.learning_feeds import search_crossref_articles
from app.services.learning_service import (
    YOUTUBE_ANNOTATIONS, _matching, apply_provider_metadata, aware_date, build_learning_course, build_learning_hub, catalog_categories, date_string,
    course_payload, learning_path_sequence, learning_signals, load_catalog, matching_career_fields,
    public_course_filter, purge_expired_provider_metadata, recommend_courses, related_learning_candidate, utc_now, write_state,
)
from app.services.learning_sources import LearningSourceError, fetch_youtube_playlist, search_youtube_playlists, youtube_key_configured
from app.services.youtube_service import YOUTUBE_LEARNING_CATEGORIES, search_youtube_video_page, search_youtube_videos
from app.services.learning_studio import (
    read_planner, read_portfolio, read_studio, reschedule_plan_task, save_knowledge_attempt, save_note,
    save_planner, save_project, set_portfolio_listing,
)
from app.services.learning_sync import (
    LearningSyncUnavailable, list_sync_sources, queue_learning_sync, set_sync_source_enabled,
)
from app.utils.auth_dependency import get_current_firebase_user

CourseFormat = Literal["course", "playlist", "path", "project", "article", "video"]
SAFE_TOKEN = r"^[A-Za-z0-9_-]+$"
AnswerToken = Annotated[str, Field(min_length=1, max_length=80, pattern=SAFE_TOKEN)]
StudyDay = Annotated[int, Field(ge=1, le=7)]


def private_response(response: Response):
    response.headers["Cache-Control"] = "private, no-store"


router = APIRouter(prefix="/learning", tags=["Learning Hub"], dependencies=[Depends(private_response)])


class CourseStateChange(BaseModel):
    model_config = ConfigDict(extra="forbid")
    saved: bool | None = None
    dismissed: bool | None = None
    recommendation_feedback: Literal[
        "relevant", "not_interested", "already_know", "too_easy", "too_advanced", "wrong_stage", "explore", "clear"
    ] | None = None
    action: Literal["open", "complete", "reopen"] | None = None
    lesson_id: str | None = Field(None, min_length=1, max_length=120, pattern=SAFE_TOKEN)

    @model_validator(mode="after")
    def validate_action(self):
        if self.saved is None and self.dismissed is None and not self.action and not self.recommendation_feedback:
            raise ValueError("Supply a save, dismiss, lesson action, or recommendation feedback.")
        if self.action in ("complete", "reopen") and not self.lesson_id:
            raise ValueError("A lesson ID is required to change completion.")
        if self.lesson_id and not self.action:
            raise ValueError("A lesson ID requires an action.")
        return self


class LessonPlaybackEdit(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    provider: Literal["youtube", "vimeo", "html5"]
    url: str = Field(min_length=1, max_length=2000)
    approved: Literal[True]
    captions_url: str | None = Field(None, max_length=2000)
    captions_language: str | None = Field(None, max_length=35)


class LessonPlaybackPosition(BaseModel):
    model_config = ConfigDict(extra="forbid")
    lesson_id: str = Field(min_length=1, max_length=120, pattern=SAFE_TOKEN)
    position_seconds: float = Field(ge=0, le=864000, strict=True, allow_inf_nan=False)
    duration_seconds: float | None = Field(None, gt=0, le=864000, strict=True, allow_inf_nan=False)


class LessonEdit(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    id: str | None = Field(None, min_length=1, max_length=120, pattern=SAFE_TOKEN)
    title: str = Field(min_length=1, max_length=240)
    description: str | None = Field(None, max_length=3000)
    source_url: str = Field(min_length=1, max_length=2000)
    duration_minutes: int | None = Field(None, ge=1, le=10000)
    video_id: str | None = Field(None, pattern=r"^[A-Za-z0-9_-]{11}$")
    embeddable: bool | None = None
    playback: LessonPlaybackEdit | None = None


class CourseEdit(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    title: str | None = Field(None, min_length=1, max_length=240)
    description: str | None = Field(None, max_length=10000)
    provider: str | None = Field(None, min_length=1, max_length=100)
    source_url: str | None = Field(None, min_length=1, max_length=2000)
    format: CourseFormat | None = None
    category: str | None = Field(None, min_length=1, max_length=100)
    skills: list[str] | None = Field(None, max_length=30)
    career_fields: list[str] | None = Field(None, max_length=30)
    academic_levels: list[str] | None = Field(None, max_length=12)
    difficulty: Literal["beginner", "intermediate", "advanced"] | None = None
    language: str | None = Field(None, max_length=40)
    is_free: bool | None = None
    duration_minutes: int | None = Field(None, ge=1, le=100000)
    thumbnail_url: str | None = Field(None, max_length=2000)
    image_alt: str | None = Field(None, max_length=240)
    image_source: str | None = Field(None, max_length=240)
    image_license: str | None = Field(None, max_length=240)
    prerequisites: list[str] | None = Field(None, max_length=30)
    prerequisite_skills: list[str] | None = Field(None, max_length=30)
    outcomes: list[str] | None = Field(None, max_length=30)
    lessons: list[LessonEdit] | None = Field(None, max_length=2000)
    featured: bool | None = None
    foundation: bool | None = None
    publication_status: Literal["draft", "published", "archived"] | None = None


class LearningNoteEdit(BaseModel):
    model_config = ConfigDict(extra="forbid")
    lesson_id: str = Field(min_length=1, max_length=120, pattern=SAFE_TOKEN)
    text: str = Field(max_length=4000)


class ProjectEvidenceEdit(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid")
    summary: str = Field(min_length=5, max_length=4000)
    evidence_url: str | None = Field(None, max_length=2000)
    reflection: str | None = Field(None, max_length=4000)


class PortfolioEdit(BaseModel):
    model_config = ConfigDict(extra="forbid")
    listed: bool


class KnowledgeCheckSubmission(BaseModel):
    model_config = ConfigDict(extra="forbid")
    version: AnswerToken
    answers: dict[AnswerToken, AnswerToken] = Field(min_length=1, max_length=24)


class LearnerPlanEdit(BaseModel):
    model_config = ConfigDict(extra="forbid")
    career_id: str | None = Field(None, min_length=1, max_length=120, pattern=SAFE_TOKEN)
    weekly_minutes: int = Field(ge=15, le=2400)
    weekly_target: int = Field(ge=1, le=12)
    study_days: list[StudyDay] | None = Field(None, max_length=7)


class LearnerTaskReschedule(BaseModel):
    model_config = ConfigDict(extra="forbid")
    course_id: str = Field(min_length=1, max_length=120, pattern=SAFE_TOKEN)
    lesson_id: str = Field(min_length=1, max_length=120, pattern=SAFE_TOKEN)
    week_number: int = Field(ge=1, le=4)
    study_day: StudyDay


class LearningSyncPreference(BaseModel):
    model_config = ConfigDict(extra="forbid")
    enabled: bool


def student_user(db: Session = Depends(get_db), firebase_user=Depends(get_current_firebase_user)):
    return _account(db, firebase_user, "student")


def admin_user(db: Session = Depends(get_db), firebase_user=Depends(get_current_firebase_user)):
    return _account(db, firebase_user, "admin")


def _account(db, firebase_user, role):
    uid = firebase_user.get("uid")
    if not uid:
        raise HTTPException(401, "Invalid signed-in account.")
    user = db.scalar(select(User).where(User.firebase_uid == uid))
    if not user or user.status != "active" or user.role != role:
        raise HTTPException(403, f"An active {role} account is required.")
    return user


def _public_course(db, course_id):
    course = db.scalar(select(LearningCourse).where(LearningCourse.id == course_id, *public_course_filter()))
    if not course:
        raise HTTPException(404, "This course is unavailable.")
    return course


@router.get("/hub")
def hub(db: Session = Depends(get_db), user: User = Depends(student_user)):
    return build_learning_hub(db, user.user_id)


@router.get("/youtube-library")
def youtube_learning_library(response: Response, user: User = Depends(student_user)):
    """Fetch a cached, category-based set of public YouTube lessons on demand."""
    private_response(response)
    if not youtube_key_configured():
        return {"status": "setup_required", "total": 0, "categories": []}

    def fetch(category):
        return search_youtube_video_page(category["query"], max_results=30)

    def to_item(category, video):
        video_id = video["youtube_video_id"]
        return {
            "id": f"youtube-{video_id}",
            "youtube_video_id": video_id,
            "title": video["title"],
            "description": video["description"],
            "channel_title": video["channel_title"],
            "published_at": video["published_at"],
            "thumbnail_url": video["thumbnail_url"],
            "video_url": video["video_url"],
            "category": category["title"],
            "provider": "YouTube",
            "format": "video",
        }

    with ThreadPoolExecutor(max_workers=4) as workers:
        pages = list(workers.map(fetch, YOUTUBE_LEARNING_CATEGORIES))

    seen = set()
    categories = []
    for category, page in zip(YOUTUBE_LEARNING_CATEGORIES, pages):
        videos = []
        for video in page["items"]:
            video_id = video["youtube_video_id"]
            if video_id in seen:
                continue
            seen.add(video_id)
            videos.append(to_item(category, video))
        categories.append({"id": category["id"], "title": category["title"], "items": videos,
                           "has_more": bool(page["next_page_token"])})

    if len(seen) < 100:
        for index, (category, page) in enumerate(zip(YOUTUBE_LEARNING_CATEGORIES, pages)):
            if not page["next_page_token"]:
                continue
            extra = search_youtube_video_page(category["query"], max_results=30,
                                              page_token=page["next_page_token"])
            for video in extra["items"]:
                video_id = video["youtube_video_id"]
                if video_id in seen:
                    continue
                seen.add(video_id)
                categories[index]["items"].append(to_item(category, video))
            categories[index]["has_more"] = bool(extra["next_page_token"])
            if len(seen) >= 100:
                break

    total = len(seen)
    return {
        "status": "ready" if total >= 100 else "partial",
        "total": total,
        "minimum_target": 100,
        "categories": categories,
    }


@router.get("/discover")
def discover_learning_online(
    response: Response,
    q: str = Query(min_length=3, max_length=120),
    db: Session = Depends(get_db),
    user: User = Depends(student_user),
):
    """Fetch live scholarly and video metadata only after a signed-in student searches."""
    query = " ".join(q.split())
    private_response(response)
    providers = []
    items = []
    try:
        papers = search_crossref_articles(query, mailto=os.getenv("CROSSREF_MAILTO", ""))
        items.extend({**item, "live_source": "Crossref", "live_result": True} for item in papers)
        providers.append({"id": "crossref", "name": "Crossref research", "status": "searched", "count": len(papers)})
    except (LearningSourceError, ValueError):
        providers.append({"id": "crossref", "name": "Crossref research", "status": "unavailable", "count": 0})

    if not youtube_key_configured():
        providers.append({"id": "youtube", "name": "YouTube videos", "status": "setup_required", "count": 0})
    else:
        videos = search_youtube_videos(query, max_results=20)
        for video in videos:
            items.append({
                "id": f"youtube-live-{video['youtube_video_id']}",
                "title": video["title"],
                "description": f"Video published by {video['channel_title'] or 'a YouTube channel'}. Open the provider page to check availability and details.",
                "provider": "YouTube",
                "channel_title": video["channel_title"],
                "source_url": video["video_url"],
                "thumbnail_url": video["thumbnail_url"],
                "format": "video",
                "category": "Videos and playlists",
                "skills": [],
                "career_fields": [],
                "live_source": "YouTube",
                "live_result": True,
            })
        providers.append({"id": "youtube", "name": "YouTube videos", "status": "searched", "count": len(videos)})

    return {"query": query, "providers": providers, "items": items}


@router.get("/planner")
def learning_planner(db: Session = Depends(get_db), user: User = Depends(student_user)):
    return read_planner(db, user.user_id)


@router.put("/planner")
def update_learning_planner(edit: LearnerPlanEdit, db: Session = Depends(get_db), user: User = Depends(student_user)):
    try:
        return save_planner(
            db, user.user_id, edit.career_id, edit.weekly_minutes, edit.weekly_target,
            list(dict.fromkeys(edit.study_days)) if edit.study_days is not None else None,
        )
    except ValueError as error:
        raise HTTPException(422, str(error)) from error


@router.put("/planner/reschedule")
def reschedule_learning_task(
    edit: LearnerTaskReschedule, db: Session = Depends(get_db), user: User = Depends(student_user),
):
    try:
        return reschedule_plan_task(db, user.user_id, edit.course_id, edit.lesson_id, edit.week_number, edit.study_day)
    except LookupError as error:
        raise HTTPException(404, str(error)) from error
    except ValueError as error:
        raise HTTPException(422, str(error)) from error


@router.get("/portfolio")
def portfolio(db: Session = Depends(get_db), user: User = Depends(student_user)):
    return read_portfolio(db, user.user_id)


@router.get("/catalog")
def catalog(
    q: str = Query("", max_length=150),
    category: str | None = Query(None, max_length=100),
    format: CourseFormat | None = None,
    difficulty: str | None = Query(None, max_length=40),
    language: str | None = Query(None, max_length=40),
    provider: str | None = Query(None, max_length=100),
    skill: str | None = Query(None, max_length=100),
    career: str | None = Query(None, max_length=100),
    academic_level: str | None = Query(None, max_length=60),
    duration_max: int | None = Query(None, ge=1, le=100000),
    is_free: bool | None = None,
    featured: bool | None = None,
    collection: Literal["profile", "practical"] | None = None,
    verification: Literal["verified", "reviewed"] | None = None,
    sort: Literal["relevant", "recommended", "recent", "verified", "shortest"] = "relevant",
    limit: int = Query(24, ge=1, le=60),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
    user: User = Depends(student_user),
):
    items = load_catalog(db, user.user_id)
    signals = learning_signals(db, user.user_id) if collection or sort in ("relevant", "recommended") else {}
    if collection == "practical":
        items = [item for item in items if item.get("practical_course") and related_learning_candidate(item, signals)]
    ranked = recommend_courses(items, signals, profile_only=True) if collection == "profile" else None
    if ranked is not None:
        items = ranked
    facets = {
        f"{key}s" if key != "difficulty" else "difficulties":
        sorted({item[key] for item in items if item.get(key)}, key=str.casefold)
        for key in ("format", "difficulty", "language", "provider")
    }
    facets["academic_levels"] = sorted({value for item in items for value in item["academic_levels"]}, key=str.casefold)
    for name in ("skills", "career_fields"):
        facets[name] = sorted({value for item in items for value in item[name]}, key=str.casefold)
    categories = catalog_categories([item for item in items if not (collection and format) or item["format"] == format])
    words = q.casefold().split()
    filters = {"category": category, "format": format, "difficulty": difficulty, "language": language, "provider": provider}
    filtered = []
    for item in items:
        if any(value and (item.get(key) or "").casefold() != value.casefold() for key, value in filters.items()):
            continue
        searchable = " ".join(
            [item["title"], item.get("description") or "", item["category"], item.get("provider") or "",
             *item["skills"], *item["career_fields"]]
        ).casefold()
        if any(word not in searchable for word in words):
            continue
        if skill and not _matching([skill], item["skills"]):
            continue
        if career and not matching_career_fields([career], item["career_fields"]):
            continue
        if academic_level and item["academic_levels"] and education_stage(academic_level) not in {
            education_stage(value) for value in item["academic_levels"]
        }:
            continue
        if duration_max and (not item.get("duration_minutes") or item["duration_minutes"] > duration_max):
            continue
        if is_free is not None and item.get("is_free") is not is_free:
            continue
        if featured is not None and bool(item.get("featured")) != featured:
            continue
        if verification and item["verification_status"] != verification:
            continue
        filtered.append(item)
    if sort == "recent":
        filtered.sort(key=lambda item: (item.get("created_at") or "", item["id"]), reverse=True)
    elif sort == "verified":
        filtered.sort(key=lambda item: (item.get("last_verified_at") or "", item["id"]), reverse=True)
    elif sort == "shortest":
        filtered.sort(key=lambda item: (item.get("duration_minutes") or float("inf"), item["title"].casefold()))
    else:
        ranking = ranked if ranked is not None else recommend_courses(filtered, signals)
        position = {item["id"]: index for index, item in enumerate(ranking)}
        for item in filtered:
            index = position.get(item["id"])
            if index is not None:
                item["reason"] = ranking[index]["reason"]
                item["recommendation_evidence"] = ranking[index]["recommendation_evidence"]
        def relevance(item):
            title = item["title"].casefold()
            title_matches = sum(word in title for word in words) if sort == "relevant" else 0
            return (-title_matches, position.get(item["id"], len(position)), title, item["id"])

        filtered.sort(key=relevance)
    return {"items": filtered[offset:offset + limit], "total": len(filtered), "offset": offset, "limit": limit,
            "categories": categories, "facets": facets}


def _safe_url(value):
    if not value or len(value.encode("utf-8")) > 2000 or re.search(r"[\s\\\x00-\x1f\x7f]", value):
        return False
    try:
        parts = urlsplit(value)
        host = parts.hostname or ""
        return bool(parts.scheme == "https" and re.fullmatch(r"[a-z0-9.-]+\.[a-z]{2,63}", host)
                    and not host.endswith((".localhost", ".local", ".internal")) and not parts.username
                    and not parts.password and parts.port in (None, 443))
    except ValueError:
        return False


@router.get("/courses/{course_id}")
def course_detail(course_id: str, db: Session = Depends(get_db), user: User = Depends(student_user)):
    details = build_learning_course(db, user.user_id, course_id)
    if not details:
        raise HTTPException(404, "This course is unavailable.")
    items = load_catalog(db, user.user_id)
    signals = learning_signals(db, user.user_id)
    related_candidates = [
        item for item in items if item["id"] != course_id and related_learning_candidate(item, signals) and (
            _matching(details["skills"], item["skills"]) or
            matching_career_fields(details["career_fields"], item["career_fields"])
        )
    ]
    ranked_related = recommend_courses(related_candidates, signals)
    recommended = {item["id"] for item in ranked_related}
    related = [*ranked_related, *(item for item in related_candidates if item["id"] not in recommended)]
    related_resources = []
    if details["skills"]:
        resources = db.execute(select(
            LearningResource.resource_id, LearningResource.title, LearningResource.platform, LearningResource.url,
        ).where(
            LearningResource.status.is_(True), func.lower(LearningResource.skill).in_([skill.lower() for skill in details["skills"]]),
            LearningResource.url != details["source_url"],
        ).order_by(LearningResource.title).limit(12))
        related_resources = [
            {"id": str(item.resource_id), "title": item.title, "provider": item.platform, "source_url": item.url}
            for item in resources if _safe_url(item.url)
        ][:6]
    return {
        **details, "related": related[:6], "related_resources": related_resources,
        "learning_path_sequence": learning_path_sequence(details, items),
    }


@router.put("/courses/{course_id}/state")
def change_state(course_id: str, change: CourseStateChange, db: Session = Depends(get_db),
                 user: User = Depends(student_user)):
    course = _public_course(db, course_id)
    if change.lesson_id and change.lesson_id not in {lesson["id"] for lesson in course.content.get("lessons", [])}:
        raise HTTPException(404, "This lesson is unavailable.")
    return {"progress": write_state(db, course, user.user_id, change.model_dump())}


@router.get("/courses/{course_id}/studio")
def course_studio(course_id: str, db: Session = Depends(get_db), user: User = Depends(student_user)):
    return read_studio(db, user.user_id, _public_course(db, course_id))


@router.put("/courses/{course_id}/playback")
def update_lesson_playback(course_id: str, position: LessonPlaybackPosition, db: Session = Depends(get_db),
                           user: User = Depends(student_user)):
    course = _public_course(db, course_id)
    lesson = next((item for item in course.content.get("lessons", []) if item["id"] == position.lesson_id), None)
    if lesson is None or not (playback := lesson_playback(course, lesson)):
        raise HTTPException(404, "This lesson does not offer in-app playback.")
    return {"playback": save_playback_position(
        db, user.user_id, course, lesson, playback, position.position_seconds, position.duration_seconds,
    )}


@router.put("/courses/{course_id}/notes")
def update_lesson_note(course_id: str, edit: LearningNoteEdit, db: Session = Depends(get_db),
                       user: User = Depends(student_user)):
    course = _public_course(db, course_id)
    if not any(lesson["id"] == edit.lesson_id for lesson in course.content.get("lessons", [])):
        raise HTTPException(404, "This lesson is unavailable.")
    try:
        return {"notes": save_note(db, user.user_id, course, edit.lesson_id, edit.text.strip())}
    except ValueError as error:
        raise HTTPException(422, str(error)) from error


@router.put("/courses/{course_id}/project")
def update_project_evidence(course_id: str, edit: ProjectEvidenceEdit, db: Session = Depends(get_db),
                            user: User = Depends(student_user)):
    course = _public_course(db, course_id)
    if course.content["format"] != "project":
        raise HTTPException(404, "This item does not accept project evidence.")
    if edit.evidence_url and not _safe_url(edit.evidence_url):
        raise HTTPException(422, "Enter a public HTTPS link for your project evidence.")
    return {"project": save_project(db, user.user_id, course, edit.summary, edit.evidence_url or None, edit.reflection)}


@router.put("/courses/{course_id}/portfolio")
def update_project_portfolio(course_id: str, edit: PortfolioEdit, db: Session = Depends(get_db),
                             user: User = Depends(student_user)):
    course = _public_course(db, course_id) if edit.listed else db.get(LearningCourse, course_id)
    if not course or (edit.listed and course.content["format"] != "project"):
        raise HTTPException(404, "This project is unavailable.")
    try:
        return {"project": set_portfolio_listing(db, user.user_id, course, edit.listed)}
    except ValueError as error:
        raise HTTPException(422, str(error)) from error


@router.post("/courses/{course_id}/knowledge-check")
def submit_knowledge_check(course_id: str, submission: KnowledgeCheckSubmission, db: Session = Depends(get_db),
                           user: User = Depends(student_user)):
    course = _public_course(db, course_id)
    try:
        return save_knowledge_attempt(db, user.user_id, course, submission.version, submission.answers)
    except ValueError as error:
        raise HTTPException(422, str(error)) from error


def _admin_course(db, course_id, *, lock=False):
    query = select(LearningCourse).where(LearningCourse.id == course_id)
    course = db.scalar(query.with_for_update() if lock else query)
    if not course:
        raise HTTPException(404, "Course not found.")
    return course


def _commit_course(db, course):
    try:
        db.commit()
    except IntegrityError as error:
        db.rollback()
        raise HTTPException(409, "A course already uses this source URL.") from error
    return course_payload(course, detail=True)


def _edit_course(course, edit):
    fields = edit.model_dump(exclude_unset=True)
    content = dict(course.content)
    lesson_publication = dict(content.get("lesson_publication") or {})
    if (course.provenance != "youtube" and course.publication_status == "published"
            and course.verification_status in ("verified", "reviewed")):
        for lesson in content.get("lessons", []):
            lesson_publication.setdefault(lesson["id"], None)
    source_url = fields.pop("source_url", course.source_url)
    publication = fields.pop("publication_status", None)
    lesson_edits = fields.pop("lessons", None)
    if not _safe_url(source_url):
        raise HTTPException(422, "Enter a public HTTPS URL for the course source.")
    if fields.get("thumbnail_url") and not _safe_url(fields["thumbnail_url"]):
        raise HTTPException(422, "Enter a public HTTPS URL for the thumbnail.")
    if course.provenance == "youtube" and (
        source_url != course.source_url or lesson_edits is not None or fields.keys() - YOUTUBE_ANNOTATIONS
    ):
        raise HTTPException(422, "Refresh an imported playlist to update its provider, links, or lessons.")
    previous_source = course.source_url
    links_changed = previous_source != source_url
    course.source_url = source_url
    content.update(fields)
    if course.provenance == "youtube" and fields:
        content["moderator_fields"] = sorted(set(content.get("moderator_fields") or ()).union(fields))
    if not all(content.get(field) for field in ("title", "provider", "format", "category")):
        raise HTTPException(422, "Title, provider, format, and category are required.")
    for name in ("skills", "career_fields", "academic_levels", "prerequisites", "prerequisite_skills", "outcomes"):
        tags = [tag.strip() for tag in content.get(name) or [] if tag.strip()]
        if any(len(tag) > 200 for tag in tags):
            raise HTTPException(422, "List entries must be 200 characters or fewer.")
        if name == "academic_levels" and any(education_stage(tag) == "exploring" for tag in tags):
            raise HTTPException(422, "Choose a recognized education stage.")
        content[name] = list(dict.fromkeys(tags))
    if lesson_edits is not None:
        old = {lesson["id"]: lesson for lesson in content.get("lessons", [])}
        edited = []
        for lesson in lesson_edits:
            if not _safe_url(lesson["source_url"]):
                raise HTTPException(422, "Every lesson needs a public HTTPS URL.")
            ident = lesson.get("id") or f"lesson-{uuid4().hex}"
            previous = old.get(ident, {})
            lesson["id"] = ident
            lesson["video_id"] = previous.get("video_id") if lesson["source_url"] == previous.get("source_url") else None
            lesson["embeddable"] = bool(lesson["video_id"] and previous.get("embeddable"))
            if "playback" in lesson:
                try:
                    lesson["playback"] = approved_playback(lesson["playback"])
                except ValueError as error:
                    raise HTTPException(422, str(error)) from error
            elif "playback" in previous and lesson["source_url"] == previous["source_url"]:
                lesson["playback"] = previous["playback"]
            if lesson_playback(course, lesson) != lesson_playback(course, previous):
                links_changed = True
            edited.append(lesson)
        if len({lesson["id"] for lesson in edited}) != len(edited):
            raise HTTPException(422, "Lesson IDs must be unique.")
        links_changed |= {lesson["id"]: lesson["source_url"] for lesson in edited} != {
            ident: lesson["source_url"] for ident, lesson in old.items()
        }
        content["lessons"] = edited
    existing_lessons = content.get("lessons", [])
    if lesson_edits is None and links_changed and len(existing_lessons) == 1 and (
        existing_lessons[0]["id"] == "resource" and existing_lessons[0]["source_url"] == previous_source
    ):
        content["lessons"] = [{"id": f"lesson-{uuid4().hex}", "title": content["title"], "source_url": source_url}]
    if not content.get("lessons") and content["format"] in ("article", "video", "project"):
        content["lessons"] = [{"id": "resource", "title": content["title"], "source_url": source_url}]
    if links_changed:
        course.verification_status = "unverified"
        course.last_verified_at = None
        if course.publication_status == "published":
            course.publication_status = "draft"
    if publication == "published":
        if course.verification_status not in ("verified", "reviewed") or not content.get("lessons"):
            raise HTTPException(422, "Review the source and add lessons before publishing.")
        published_at = utc_now()
        course.published_at = course.published_at or published_at
        if course.provenance != "youtube":
            # Without a published baseline, we cannot identify genuinely new lessons.
            new_lessons = [lesson["id"] for lesson in content["lessons"] if lesson["id"] not in lesson_publication]
            lesson_stamp = date_string(published_at) if lesson_publication and new_lessons else None
            lesson_publication.update(dict.fromkeys(new_lessons, lesson_stamp))
            if lesson_stamp:
                content["latest_lesson_publication"] = lesson_stamp
    if publication:
        course.publication_status = publication
    if lesson_publication:
        content["lesson_publication"] = lesson_publication
    course.content = content


@router.get("/admin/courses", dependencies=[Depends(admin_user)])
def admin_catalog(db: Session = Depends(get_db)):
    purge_expired_provider_metadata(db)
    rows = db.scalars(select(LearningCourse).order_by(LearningCourse.created_at.desc(), LearningCourse.id))
    return {"items": [course_payload(course, detail=True) for course in rows]}


@router.get("/admin/overview", dependencies=[Depends(admin_user)])
def admin_learning_overview(db: Session = Depends(get_db)):
    purge_expired_provider_metadata(db)
    rows = db.execute(select(
        LearningCourse.publication_status, LearningCourse.verification_status,
        LearningCourse.content["provider"].as_string(), LearningCourse.content["category"].as_string(),
    )).all()
    publication = Counter(row[0] for row in rows)
    verification = Counter(row[1] for row in rows)
    providers = Counter(row[2] or "Unknown provider" for row in rows)
    categories = Counter(row[3] or "General learning" for row in rows)
    return {
        "publication": {key: publication[key] for key in ("draft", "published", "archived")},
        "verification": {key: verification[key] for key in ("verified", "reviewed", "unverified", "expired", "broken")},
        "providers": [{"name": name, "count": providers[name]} for name in sorted(providers, key=str.casefold)],
        "categories": [{"name": name, "count": categories[name]} for name in sorted(categories, key=str.casefold)],
    }


@router.get("/admin/sync", dependencies=[Depends(admin_user)])
def learning_sync_health(db: Session = Depends(get_db)):
    return list_sync_sources(db)


@router.put("/admin/sync/{source}", dependencies=[Depends(admin_user)])
def change_learning_sync_source(source: str, preference: LearningSyncPreference, db: Session = Depends(get_db)):
    try:
        return set_sync_source_enabled(db, source, preference.enabled)
    except LearningSyncUnavailable as error:
        raise HTTPException(error.status_code, str(error)) from error


@router.post("/admin/sync/{source}", status_code=202, dependencies=[Depends(admin_user)])
def request_learning_sync(source: str, db: Session = Depends(get_db)):
    try:
        return queue_learning_sync(db, source)
    except LearningSyncUnavailable as error:
        raise HTTPException(error.status_code, str(error)) from error


@router.post("/admin/courses", status_code=201, dependencies=[Depends(admin_user)])
def create_course(edit: CourseEdit, db: Session = Depends(get_db)):
    course = LearningCourse(id=f"course-{uuid4().hex}", provenance="manual", content={},
                            publication_status="draft", verification_status="unverified")
    _edit_course(course, edit)
    db.add(course)
    return _commit_course(db, course)


@router.put("/admin/courses/{course_id}", dependencies=[Depends(admin_user)])
def update_course(course_id: str, edit: CourseEdit, db: Session = Depends(get_db)):
    purge_expired_provider_metadata(db)
    course = _admin_course(db, course_id, lock=True)
    _edit_course(course, edit)
    return _commit_course(db, course)


@router.post("/admin/review/{course_id}", dependencies=[Depends(admin_user)])
def review_course(course_id: str, db: Session = Depends(get_db)):
    course = _admin_course(db, course_id, lock=True)
    if course.provenance == "youtube":
        raise HTTPException(422, "Refresh YouTube courses through their provider.")
    if not _safe_url(course.source_url) or not course.content.get("lessons") or any(
        not _safe_url(lesson["source_url"]) for lesson in course.content["lessons"]
    ):
        raise HTTPException(422, "Provide public HTTPS links for the course and its lessons.")
    if course.verification_status != "verified":
        course.verification_status = "reviewed"
    course.last_verified_at = utc_now()
    return _commit_course(db, course)


def _provider_call(operation, *values):
    try:
        return operation(*values)
    except LearningSourceError as error:
        code = {"unconfigured": 503, "unavailable": 502, "not_found": 404, "incomplete": 422}.get(error.status, 502)
        raise HTTPException(code, str(error)) from error
    except ValueError as error:
        raise HTTPException(422, str(error)) from error


@router.get("/admin/discover", dependencies=[Depends(admin_user)])
def discover_courses(q: str = Query(min_length=3, max_length=80)):
    items = _provider_call(search_youtube_playlists, q)
    return {"items": [{**item, "playlist_id": item.get("playlist_id") or item["id"].removeprefix("youtube-")}
                      for item in items]}


@router.post("/admin/import/{playlist_id}", status_code=201, dependencies=[Depends(admin_user)])
def import_course(playlist_id: str, db: Session = Depends(get_db)):
    if db.get(LearningCourse, f"youtube-{playlist_id}"):
        raise HTTPException(409, "This playlist is already in the catalog. Refresh it to update its lessons.")
    db.rollback()
    item = _provider_call(fetch_youtube_playlist, playlist_id)
    course = LearningCourse(id=item["id"], provenance="youtube", content={}, publication_status="draft")
    apply_provider_metadata(course, item)
    db.add(course)
    return _commit_course(db, course)


@router.post("/admin/refresh/{course_id}", dependencies=[Depends(admin_user)])
def refresh_course(course_id: str, db: Session = Depends(get_db)):
    course = _admin_course(db, course_id)
    if course.provenance != "youtube":
        raise HTTPException(422, "Only imported YouTube playlists support a provider refresh.")
    requested_at = utc_now()
    db.rollback()
    try:
        item = _provider_call(fetch_youtube_playlist, course_id.removeprefix("youtube-"))
    except HTTPException as error:
        if error.status_code in (404, 422):
            course = _admin_course(db, course_id, lock=True)
            if not course.last_verified_at or aware_date(course.last_verified_at) <= requested_at:
                if course.publication_status == "published":
                    course.publication_status = "draft"
                course.verification_status = "broken" if error.status_code == 404 else "unverified"
                db.commit()
        raise
    course = _admin_course(db, course_id, lock=True)
    if course.last_verified_at and aware_date(course.last_verified_at) > aware_date(item["last_verified_at"]):
        return course_payload(course, detail=True)
    apply_provider_metadata(course, item)
    return _commit_course(db, course)
