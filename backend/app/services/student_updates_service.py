import re
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from urllib.parse import quote
from uuid import NAMESPACE_URL, uuid5

from sqlalchemy import and_, func, select
from sqlalchemy.dialects.postgresql import insert as postgres_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import defer

from app.models import Career, Recommendation, SavedCareer, StudentProfile, StudentUpdate, StudentUpdateRead
from app.services.career_news_service import occupation_topics
from app.services.education_stage_service import education_stage


INBOX_LIMIT = 40

# Give each public release notice a permanent ID so it stays read across releases.
PLATFORM_NOTICES = (
    {
        "id": "platform:notifications-and-study-options-v1",
        "title": "Your notification inbox and study options are ready",
        "summary": "Check your inbox for profile updates and career news. Open Study Options for the next step in your education.",
        "category": "platform",
        "url": "/universities",
        "source": "Career Compass AI",
        "published_at": "2026-11-26T00:00:00+05:00",
    },
    {
        "id": "platform:education-pathways-2026-11",
        "title": "Education pathways and individual skill gaps",
        "summary": "Profile setup now tailors interests and skills to your field. Select a career in Skill Gap to see its own learning priorities.",
        "category": "platform",
        "url": "/profile-setup",
        "source": "Career Compass AI",
        "published_at": "2026-11-26T00:00:00+05:00",
    },
)

FIELD_ALIASES = {
    "technology": ("technology", "computing", "computer science", "software", "cybersecurity", "ics", "advanced technical role", "it support"),
    "data": ("data", "analytics", "statistics", "artificial intelligence"),
    "engineering": ("engineering", "electrical", "mechanical", "civil technology", "electronics", "construction"),
    "health": ("health", "medical", "pharmacy", "nursing", "biology"),
    "business": ("business", "management", "commerce", "finance", "accounting", "icom", "marketing"),
    "design": ("design", "creative arts", "visual art"),
    "education": ("teaching", "education", "academia"),
    "law": ("law", "legal"),
    "architecture": ("architecture", "built environment"),
    "media": ("media", "journalism", "communications"),
    "social_sciences": ("social sciences", "social impact", "humanities", "psychology", "sociology"),
    "science": ("science", "research", "chemistry", "physics", "mathematics", "environment"),
}

COUNTRY_ALIASES = {
    "uk": "united kingdom", "england": "united kingdom", "great britain": "united kingdom",
    "usa": "united states", "us": "united states", "united states of america": "united states",
}


@dataclass(frozen=True)
class UpdateAudience:
    stage: str = "exploring"
    country: str = ""
    fields: tuple[str, ...] = ()
    career: str = ""
    institution: str = ""
    qualification: str = ""
    education_interests: tuple[str, ...] = ()


def academic_fields(value):
    value = str(value or "").casefold().replace("_", " ")
    # When a specific computing or health label mentions 'science', prefer its discipline.
    fields = [field for field, aliases in FIELD_ALIASES.items() if any(
        re.search(rf"\b{re.escape(alias)}\b", value) for alias in aliases
    )]
    if len(fields) > 1 and "science" in fields and "science" not in value.split(" & "):
        fields.remove("science")
    if "engineering" in fields and value in {"civil technology", "electrical technology", "mechanical technology", "electronics technology"}:
        fields.remove("technology")
    if value == "architecture technology":
        return ["architecture"]
    return fields


def _preferences(value):
    parts = str(value or "").split("|")
    return {key.strip().casefold(): content.strip() for part in parts
            for key, delimiter, content in [part.partition(":")] if delimiter}


def load_audience(db, user_id):
    profile = db.scalar(select(StudentProfile).where(StudentProfile.user_id == user_id))
    if not profile:
        return UpdateAudience()

    preferences = _preferences(profile.study_preference)
    stage = education_stage(profile.academic_level)
    country = profile.country or preferences.get("country", "")
    academic_programme = getattr(profile, "class_degree", None) or ""
    stored_subjects = getattr(profile, "favorite_subjects", None) or []
    stored_interests = getattr(profile, "interests", None) or []
    education_interests = tuple(dict.fromkeys(
        field
        for entry in [preferences.get("education stream"), academic_programme, *stored_subjects, *stored_interests]
        for field in academic_fields(entry)
    ))[:6]
    identity = {
        "institution": preferences.get("current institution", ""),
        "qualification": academic_programme,
        "education_interests": education_interests,
    }
    if profile.selected_career_id:
        selection = db.execute(select(Career.title, Career.field).where(
            Career.career_id == profile.selected_career_id, Career.status.is_(True)
        )).one_or_none()
        if selection:
            title, field = selection
            fields = academic_fields(field) or academic_fields(title)
            if fields or occupation_topics(title):
                return UpdateAudience(stage, country, tuple(fields), title, **identity)

    fields = academic_fields(preferences.get("career direction"))
    if not fields:
        fields.extend(academic_fields(preferences.get("education stream")))
    saved = db.scalars(select(Career.field).join(SavedCareer).where(
        SavedCareer.user_id == user_id, Career.status.is_(True),
    ).order_by(SavedCareer.created_at.desc(), Career.title).limit(3))
    for field in saved:
        fields.extend(academic_fields(field))
    matches = db.scalars(select(Career.field).join(Recommendation).where(
        Recommendation.user_id == user_id,
        Recommendation.confidence_level.in_(("Very Strong Match", "Strong Match", "Moderate Match")),
        Career.status.is_(True),
    ).order_by(Recommendation.match_score.desc(), Career.title).limit(3))
    for match in matches:
        fields.extend(academic_fields(match))

    return UpdateAudience(
        stage=stage,
        country=country,
        fields=tuple(dict.fromkeys(fields))[:3],
        **identity,
    )


def _country(value):
    value = str(value or "").strip().casefold()
    return COUNTRY_ALIASES.get(value, value)


def news_matches(item, audience):
    if audience.stage == "exploring":
        return False
    fields, stages = set(item.get("fields") or []), set(item.get("stages") or [])
    if stages and audience.stage not in stages:
        return False
    item_occupations = set(item.get("occupations") or [])
    selected_occupations = set(occupation_topics(audience.career))
    occupation_match = bool(item_occupations.intersection(selected_occupations))
    if item_occupations and selected_occupations and not occupation_match:
        return False
    if fields and not fields.intersection(audience.fields) and not occupation_match:
        return False
    if not fields and not stages and not occupation_match:
        return False
    source_country = _country(item.get("country"))
    if stages and not source_country:
        return False
    # Programme/qualification news only applies to the relevant education system.
    if source_country and source_country != _country(audience.country):
        return bool(not stages and item.get("source", "").startswith("O*NET"))
    return True


def news_category(article):
    if article.get("stages") and re.search(r"\b(admissions?|scholarships?|applications?|aptitude test)\b", article["title"], re.IGNORECASE):
        return "admissions"
    return "career_news"


def _published(value):
    if isinstance(value, str):
        value = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if not value.tzinfo:
        value = value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def record_student_update(db, user_id, *, category, title, summary, url):
    db.add(StudentUpdate(user_id=user_id, category=category, title=title, summary=summary, url=url))


def learning_notification_items(db, user_id, *, now=None):
    from app.models.learning_model import LearningCourse, LearningState
    from app.services.learning_service import course_payload, learning_signals, public_course_filter, recommend_courses

    now = now or datetime.now(timezone.utc)
    recent = now - timedelta(days=14)
    completed_at = func.coalesce(LearningState.first_completed_at, LearningState.completed_at)
    completed = db.execute(
        select(LearningCourse.id, LearningCourse.content, completed_at)
        .join(LearningState, LearningState.course_id == LearningCourse.id)
        .where(LearningState.user_id == user_id, completed_at >= recent, *public_course_filter())
        .order_by(completed_at.desc(), LearningCourse.id).limit(10)
    )
    result = [
        _learning_notice(course_id, "completion", "Learning milestone completed", content.get("title", ""), timestamp)
        for course_id, content, timestamp in completed
    ]
    candidates = db.execute(
        select(LearningCourse, LearningState).options(defer(LearningState.studio))
        .outerjoin(LearningState, and_(LearningState.course_id == LearningCourse.id, LearningState.user_id == user_id))
        .where(LearningCourse.published_at >= recent, *public_course_filter())
        .order_by(LearningCourse.published_at.desc(), LearningCourse.id).limit(20)
    ).all()
    if candidates:
        ranked = recommend_courses([course_payload(*row) for row in candidates], learning_signals(db, user_id))
        result.extend(_learning_notice(
            item["id"], "recommendation",
            "New learning for a skill gap" if item["recommendation_evidence"]["missing_skills"] else "New personalized learning",
            item["title"], _published(item["published_at"]),
        ) for item in ranked[:3])
    latest_lesson = LearningCourse.content["latest_lesson_publication"].as_string()
    updated = db.execute(
        select(LearningCourse.id, LearningCourse.content, LearningState.last_accessed_at, LearningState.activity_days)
        .join(LearningState, LearningState.course_id == LearningCourse.id)
        .where(LearningState.user_id == user_id, LearningState.last_lesson_id.is_not(None),
               LearningCourse.provenance.in_(("curated", "manual")), latest_lesson >= recent.isoformat(), *public_course_filter())
        .order_by(latest_lesson.desc(), LearningCourse.id).limit(20)
    )
    lesson_notices = []
    for course_id, content, last_accessed, activity_days in updated:
        publication = content.get("lesson_publication") or {}
        for lesson in content.get("lessons") or ():
            if not (timestamp := publication.get(lesson["id"])):
                continue
            released = _published(timestamp)
            studied_before = (last_accessed and _published(last_accessed) < released) or any(
                day < released.date().isoformat() for day in activity_days or ()
            )
            if recent <= released <= now and studied_before:
                lesson_notices.append(_learning_notice(
                    course_id, "lesson", "New lesson in a course you started",
                    lesson["title"], released, lesson_id=lesson["id"],
                ))
    result.extend(sorted(lesson_notices, key=lambda item: (item["published_at"], item["id"]), reverse=True)[:6])
    return result


def _learning_notice(course_id, occasion, title, summary, timestamp, *, lesson_id=None):
    identity = f"{course_id}/{lesson_id}" if lesson_id else course_id
    path = f"/learning/item/{quote(course_id, safe='')}"
    if lesson_id:
        path += f"?lesson={quote(lesson_id, safe='')}"
    return {
        "id": f"learning:{occasion}:{uuid5(NAMESPACE_URL, identity)}",
        "category": "learning", "title": title, "summary": summary,
        "url": path,
        "source": "Career Compass AI", "published_at": _published(timestamp).isoformat(),
    }


def inbox_items(db, user_id, audience, news_items, *, additional=(), disabled=()):
    events = db.scalars(select(StudentUpdate).where(StudentUpdate.user_id == user_id)
                        .order_by(StudentUpdate.published_at.desc(), StudentUpdate.update_id.desc())
                        .limit(INBOX_LIMIT))
    items = [dict(item) for item in PLATFORM_NOTICES]
    added_urls = {item.get("external_url") for item in additional}
    items.extend({
        "id": f"student:{event.update_id}", "category": event.category, "title": event.title,
        "summary": event.summary, "url": event.url, "source": "Career Compass AI",
        "published_at": _published(event.published_at).isoformat(),
    } for event in events)
    items.extend({
        **{key: article[key] for key in ("title", "summary", "url", "source", "published_at")},
        "id": f"news:{article['id']}", "category": news_category(article),
        "country": article.get("country"),
    } for article in news_items if article["url"] not in added_urls and news_matches(article, audience))
    items.extend(additional)

    # Providers use canonical URLs as the basis for stable article IDs.
    unique = {}
    for item in sorted(items, key=lambda row: (_published(row["published_at"]), row["id"]), reverse=True):
        if item["category"] not in disabled:
            unique.setdefault(item["id"], item)
    if not unique:
        return []
    states = {row.notification_id: row for row in db.scalars(select(StudentUpdateRead).where(
        StudentUpdateRead.user_id == user_id,
        StudentUpdateRead.notification_id.in_(unique),
    ))}
    return [
        {**row, "read": key in states}
        for key, row in unique.items() if key not in states or not states[key].archived_at
    ][:INBOX_LIMIT]


def mark_visible_read(db, user_id, visible, requested):
    ids = {item["id"] for item in visible} & set(requested)
    unread_ids = {item["id"] for item in visible if not item["read"]}
    new_reads = ids & unread_ids
    if new_reads:
        insert = sqlite_insert if db.bind.dialect.name == "sqlite" else postgres_insert
        db.execute(insert(StudentUpdateRead).values([
            {"user_id": user_id, "notification_id": item_id} for item_id in sorted(new_reads)
        ]).on_conflict_do_nothing(index_elements=["user_id", "notification_id"]))
        db.commit()
    return {"read_ids": sorted(ids), "unread_count": len(unread_ids - ids)}


def archived_items(db, user_id, *, offset=0, limit=INBOX_LIMIT):
    rows = db.scalars(select(StudentUpdateRead).where(
        StudentUpdateRead.user_id == user_id, StudentUpdateRead.archived_at.is_not(None),
    ).order_by(StudentUpdateRead.archived_at.desc(), StudentUpdateRead.notification_id)
        .offset(offset).limit(limit + 1)).all()
    return {
        "items": [{**row.archived_payload, "read": True, "archived_at": _published(row.archived_at).isoformat()}
                  for row in rows[:limit] if row.archived_payload],
        "has_more": len(rows) > limit,
    }


def archive_visible_notification(db, user_id, visible, notification_id):
    item = next((record for record in visible if record["id"] == notification_id), None)
    if not item:
        state = db.get(StudentUpdateRead, (user_id, notification_id))
        return bool(state and state.archived_at)
    insert = sqlite_insert if db.bind.dialect.name == "sqlite" else postgres_insert
    now = datetime.now(timezone.utc)
    db.execute(insert(StudentUpdateRead).values(
        user_id=user_id, notification_id=notification_id, archived_at=now, archived_payload=item,
    ).on_conflict_do_update(index_elements=["user_id", "notification_id"],
                            set_={"archived_at": now, "archived_payload": item}))
    db.commit()
    return True


def restore_notification(db, user_id, notification_id):
    state = db.get(StudentUpdateRead, (user_id, notification_id))
    if not state or not state.archived_at:
        return False
    state.archived_at = None
    state.archived_payload = None
    db.commit()
    return True
