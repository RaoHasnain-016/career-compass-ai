"""Catalog and learning relevance. Career scores are calculated independently."""

import re
from collections import Counter, deque
from datetime import datetime, timedelta, timezone
from itertools import islice

from sqlalchemy import or_, select
from sqlalchemy.dialects.postgresql import insert as postgres_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import defer

from app.models.career_model import Career
from app.models.learning_model import LearningCourse, LearningState
from app.models.profile_model import StudentProfile
from app.models.recommendation_model import Recommendation
from app.models.roadmap_model import RoadmapStage
from app.services.career_assessment_service import assessed_focus
from app.services.education_stage_service import education_stage
from app.services.learning_checks import CHECKS
from app.services.learning_media import lesson_playback
from app.services.pathway_plan_service import build_pathway_recommendations
from app.services.recommendation_profile import career_domain_allowed, domains_for, normalize_student, related_domains
from app.services.resource_service import find_missing_skills
from app.services.student_updates_service import academic_fields

YOUTUBE_METADATA_AGE = timedelta(days=29)
PUBLISHED_VERIFICATIONS = ("verified", "reviewed")
COURSE_FORMATS = ("course", "playlist", "path", "project", "article", "video")
LEARNING_STAGES = ("school", "senior_secondary", "diploma", "undergraduate", "postgraduate")
LEARNING_PRIORITIES = {
    "balanced": (),
    "skill_gaps": ("gaps", "roadmap"),
    "school_subjects": ("subjects", "academic", "weak_subjects"),
    "career_interests": ("interests", "careers"),
}
YOUTUBE_ANNOTATIONS = frozenset({
    "category", "skills", "career_fields", "academic_levels", "difficulty", "prerequisites",
    "prerequisite_skills", "outcomes", "featured", "foundation", "image_alt", "image_source", "image_license",
})
PERSONAL_FEEDBACK_EXCLUSIONS = {"not_interested", "already_know", "too_easy", "too_advanced", "wrong_stage"}
CURATED_PATH_STEPS = {
    "mdn-web-foundations": ("w3c-accessible-web-design", "career-compass-web-project"),
    "openstax-accounting": ("microsoft-excel-foundations", "career-compass-budget-project"),
}


def utc_now():
    return datetime.now(timezone.utc)


def aware_date(value):
    if isinstance(value, str):
        value = datetime.fromisoformat(value.replace("Z", "+00:00"))
    return value.replace(tzinfo=timezone.utc) if value is not None and value.tzinfo is None else value


def date_string(value):
    return aware_date(value).isoformat() if value else None


def _phrase(value):
    return " ".join(re.findall(r"[\w+#]+", str(value).casefold()))


def _matching(values, options):
    terms = {_phrase(option) for option in options if option}
    return list(dict.fromkeys(
        value for value in values if value and any(
            _phrase(value) == term or
            (len(_phrase(value).split()) > 1 and f" {_phrase(value)} " in f" {term} ") or
            (len(term) >= 4 and f" {term} " in f" {_phrase(value)} ")
            for term in terms
        )
    ))


def matching_career_fields(values, options):
    disciplines = {discipline for field in options for discipline in academic_fields(field)}
    return list(dict.fromkeys([
        *_matching(values, options),
        *(field for field in values if disciplines.intersection(academic_fields(field))),
    ]))


def _stage_allowed(item, signals):
    stage = education_stage(signals.get("academic_level"))
    allowed = item.get("academic_levels") or ()
    return stage == "exploring" or not allowed or stage in {education_stage(value) for value in allowed}


def _subject_matches(subjects, topics):
    aliases = {"maths": "mathematics", "math": "mathematics", "human biology": "biology"}
    def subject_key(topic):
        normalized = _phrase(topic)
        return aliases.get(normalized, normalized)
    catalog_topics = {subject_key(topic) for topic in topics if topic}
    return [label for label in subjects if subject_key(label) in catalog_topics]


def _personal_course_allowed(item, context, field_domains, subjects, missing, focus):
    if context.stage == "exploring" or not item.get("academic_levels"):
        return False
    if item.get("verification_status") not in PUBLISHED_VERIFICATIONS:
        return False
    if not item.get("skills") or missing:
        return False
    if context.stage == "school" and item.get("difficulty") != "beginner":
        return False
    domains = context.focus_domains or ({focus} if focus else set())
    if related_domains(domains) & field_domains:
        return True
    return (
        not field_domains and _phrase(item.get("category", "")) == "mathematics"
        and bool(subjects) and bool(domains & {"engineering", "data", "computing"})
    )


def _lesson_activity(item):
    progress = item.get("progress") or {}
    return bool(progress.get("last_accessed_at") and not progress.get("completed_at"))


def _preferred_language(value):
    normalized = _phrase(value)
    common = {"english": "en", "urdu": "ur", "roman urdu": "ur"}
    return common.get(normalized, normalized.split()[0] if normalized else "")


def _prerequisite_readiness(item, skills):
    """Compare declared skill prerequisites with skills actually recorded in the profile."""
    stated = list(item.get("prerequisites") or ())
    required = list(item.get("prerequisite_skills") or ())
    if item.get("difficulty") == "advanced" and not required:
        required = stated
    missing = [skill for skill in required if not _matching([skill], skills)]
    return list(dict.fromkeys([*stated, *required])), missing, bool(required)


def related_learning_candidate(item, signals):
    progress = item.get("progress") or {}
    if progress.get("dismissed") or progress.get("completed_at") or not _stage_allowed(item, signals):
        return False
    if item.get("difficulty") != "advanced":
        return True
    _, missing, declared = _prerequisite_readiness(item, signals.get("skills") or ())
    return declared and not missing


def _difficulty_suitability(item, signals, known, missing):
    if missing:
        return "Some listed skills are missing from your profile."
    if item.get("difficulty") == "beginner":
        return "The catalog lists this as beginner learning."
    if known:
        return "Builds on related skills already recorded in your profile."
    if item.get("academic_levels") and education_stage(signals.get("academic_level")) != "exploring":
        return "The catalog lists this for your education stage."
    return None


def _diverse_order(ranked):
    """Spread close recommendations across topics and formats within a small score window."""
    categories, formats, series = Counter(), Counter(), Counter()
    remaining = deque(ranked)
    while remaining:
        top_score = remaining[0][0]
        window = [(index, score, item) for index, (score, item) in enumerate(islice(remaining, 8)) if score >= top_score - 8]
        index, _, item = max(window, key=lambda entry: (
            entry[1] - min(categories[entry[2].get("category")], 2) * 2
            - min(formats[entry[2]["kind"]], 2)
            - (6 if entry[2].get("series") and series[entry[2]["series"]] else 0),
            entry[1],
        ))
        del remaining[index]
        categories[item.get("category")] += 1
        formats[item["kind"]] += 1
        if item.get("series"):
            series[item["series"]] += 1
        yield item


def recommend_courses(items, signals, *, profile_only=False):
    """Rank positively supported, stage-appropriate catalog items with reasons."""
    education_fields = signals.get("academic_fields") or ()
    mapped_fields = [(label, set(academic_fields(label))) for label in education_fields]
    ranked = []
    student_skills = signals.get("skills") or ()
    weekly_minutes = signals.get("weekly_minutes")
    goal_field = signals.get("career_goal_field")
    context = signals.get("profile_context")
    assessment_focus = assessed_focus(context) if context else None
    completed_topics = list(dict.fromkeys(
        skill for item in items if (item.get("progress") or {}).get("completed_at")
        for skill in (item.get("skills") or ())
    ))
    saved_topics = {
        skill for item in items if (item.get("progress") or {}).get("saved")
        and not (item.get("progress") or {}).get("dismissed")
        for skill in (item.get("skills") or ())
    }
    assessment_topics = signals.get("assessment_topics") or ()
    focus = LEARNING_PRIORITIES.get(signals.get("learning_priority"), ())
    seen = set()
    for item in items:
        progress = item.get("progress") or {}
        if (item["id"] in seen or progress.get("dismissed") or progress.get("completed_at")
                or progress.get("recommendation_feedback") in PERSONAL_FEEDBACK_EXCLUSIONS
                or not _stage_allowed(item, signals)):
            continue
        seen.add(item["id"])
        prerequisites, missing_prerequisites, has_skill_requirements = _prerequisite_readiness(item, student_skills)
        if item.get("difficulty") == "advanced" and (missing_prerequisites or not has_skill_requirements):
            continue
        skills = item.get("skills") or ()
        fields = [*(item.get("career_fields") or ()), item.get("category", "")]
        topics = [*skills, *fields, item.get("title", "")]
        subjects = _subject_matches(signals.get("subjects") or (), topics)
        field_domains = (domains_for([item.get("category"), item.get("title")]) or domains_for(fields)) if context else frozenset()
        if context and not _personal_course_allowed(item, context, field_domains, subjects, missing_prerequisites, assessment_focus):
            continue
        gaps = _matching(signals.get("gaps") or (), skills)
        roadmap = _matching(signals.get("roadmap_skills") or (), skills)
        weak_subjects = _subject_matches(signals.get("weak_subjects") or (), topics)
        academic_topics = {field for topic in topics for field in academic_fields(topic)} if mapped_fields else set()
        academic = list(dict.fromkeys([
            *_matching(education_fields, topics),
            *(label for label, discipline in mapped_fields if discipline.intersection(academic_topics)),
        ]))
        interests = _matching(signals.get("interests") or (), topics)
        careers = matching_career_fields(signals.get("career_fields") or (), fields)
        domain_evidence = [
            label for label in [context.direction, *context.interests, context.stream, *context.subjects]
            if related_domains(domains_for([label])) & field_domains
        ][:2] if context else []
        assessment_match = bool(assessment_focus and assessment_focus in field_domains)
        known = _matching(student_skills, skills)
        previous = _matching(completed_topics, skills)
        saved_affinity = _matching(sorted(saved_topics), skills) if not progress.get("saved") else []
        assessed = _matching(assessment_topics, skills) if item.get("format") == "project" else []
        profile_matches = {
            "gaps": gaps, "roadmap": roadmap, "subjects": subjects, "academic": academic,
            "weak_subjects": weak_subjects, "interests": interests, "careers": careers,
            "domain": domain_evidence,
        }
        if context and not any((gaps, roadmap, subjects, academic, interests, careers, domain_evidence, assessment_match)):
            continue
        if not any((*profile_matches.values(), known, assessment_match)) and (
            profile_only or not any((previous, assessed, saved_affinity, _lesson_activity(item)))
        ):
            continue
        score = (
            min(len(gaps), 3) * 9 + min(len(roadmap), 3) * 7 +
            min(len(careers), 2) * 5 + min(len({value.casefold() for value in [*subjects, *academic]}), 3) * 4 +
            min(len(interests), 3) * 4 + min(len(known), 3) * 2 + min(len(weak_subjects), 3) * 2
            + min(len(domain_evidence), 2) * 4 + 3 * assessment_match
        )
        if any(profile_matches[name] for name in focus):
            score += 14
        formats = signals.get("format") or ()
        formats = (formats,) if isinstance(formats, str) else formats
        if item.get("format") in formats:
            score += 2
        if item.get("language") and _preferred_language(item["language"]) == _preferred_language(signals.get("language", "")):
            score += 2
        if item.get("difficulty") == "beginner" and not known:
            score += 1
        if item.get("format") == "course":
            score += 2
        if item.get("verification_status") == "verified":
            score += 1
        if assessed:
            score += 2
        if item.get("difficulty") == "intermediate" and missing_prerequisites:
            score -= 4
        duration = item.get("duration_minutes")
        if weekly_minutes and duration:
            score += 1 if duration <= weekly_minutes else -2
        if previous:
            score += min(len(previous), 2)
        if saved_affinity:
            score += 1
        if _lesson_activity(item):
            score += 3
        if progress.get("saved"):
            score += 1
        if progress.get("recommendation_feedback") in {"relevant", "explore"}:
            score += 2
        labels = {
            "gaps": "Builds a skill you are missing",
            "roadmap": "Supports a skill in your roadmap",
            "weak_subjects": "Helps strengthen a subject you marked as difficult",
            "careers": "Supports a career field you are exploring",
            "subjects": "Matches a subject you selected",
            "academic": "Matches your recorded academic field",
            "interests": "Matches an interest you selected",
            "domain": "Supports a subject or field in your profile",
        }
        evidence = [(profile_matches[name], labels[name]) for name in dict.fromkeys((*focus, *labels))]
        evidence.extend((
            ([item.get("category") or item["title"]] if assessment_match else [], "Matches the field you chose in your career assessment"),
            (known, "Builds on a skill you already listed"),
            (assessed, "Offers practice for a topic from a passed knowledge check"),
            (previous, "Builds on a topic covered in your completed learning"),
            (saved_affinity, "Related to a topic from your saved learning"),
        ))
        reason = next((f"{label}: {', '.join(matches[:2])}." for matches, label in evidence if matches),
                      "You have started this course.")
        groups = [
            label for label, qualifies in (
                ("skill_gap", gaps or roadmap), ("career", careers),
                ("academic", subjects or academic or interests or weak_subjects), ("advanced", item.get("difficulty") == "advanced"),
                ("projects", item.get("format") == "project"),
            ) if qualifies
        ]
        ranked.append((score, {
            **item, "reason": reason, "why": reason, "kind": item.get("format"), "learning_groups": groups,
            "recommendation_evidence": {
                "skills_developed": list(skills),
                "matched_skills": known,
                "subjects_to_strengthen": weak_subjects,
                "missing_skills": gaps,
                "roadmap_skills": roadmap,
                "career_fields": careers,
                "profile_context": domain_evidence,
                "career_title": signals.get("career_goal") if goal_field and matching_career_fields([goal_field], fields) else None,
                "difficulty": item.get("difficulty"),
                "suitability": _difficulty_suitability(item, signals, known, missing_prerequisites),
                "prerequisites": prerequisites,
                "missing_prerequisites": missing_prerequisites,
            },
        }))
    ranked.sort(key=lambda result: (-result[0], result[1]["title"].casefold(), result[1]["id"]))
    return list(_diverse_order(ranked))


def foundation_courses(items, signals):
    eligible = [
        item for item in items
        if item.get("foundation") and _stage_allowed(item, signals)
        and not (item.get("progress") or {}).get("dismissed")
        and not (item.get("progress") or {}).get("completed_at")
        and item.get("difficulty") in (None, "beginner")
    ]
    broad_foundations = {"Academic skills": 0, "Digital skills": 1, "Career skills": 2}
    return sorted(eligible, key=lambda item: (
        not item.get("featured"), broad_foundations.get(item.get("category"), 3), item["title"].casefold(), item["id"],
    ))


def learning_signals(db, user_id):
    profile = db.scalar(select(StudentProfile).where(StudentProfile.user_id == user_id))
    if not profile:
        return {}
    context = normalize_student(profile)
    fields, gaps, roadmap_skills, career_goal, career_goal_field = [], [], [], None, None
    if context.stage == "school":
        paths = build_pathway_recommendations(profile).get("primary_paths", [])
        career_goal = paths[0].get("title") if paths else None
        career_goal_field = paths[0].get("field") if paths else None
        for path in paths[:1]:
            fields.append(path.get("field"))
            for stage in path.get("stages", [])[:1]:
                roadmap_skills.extend(stage.get("skills") or stage.get("resource_topics") or ())
        if paths and paths[0].get("stages"):
            gaps.extend(paths[0]["stages"][0].get("skills") or ())
    else:
        rows = db.execute(
            select(Recommendation.career_id, Career.field, Career.title, Career.required_skills)
            .join(Career, Career.career_id == Recommendation.career_id)
            .where(Recommendation.user_id == user_id, Career.status.is_(True))
            .order_by(Recommendation.match_score.desc(), Recommendation.created_at.desc().nulls_last(),
                      Recommendation.career_id)
        )
        unique = {}
        for row in rows:
            if career_domain_allowed(context, row):
                unique.setdefault(row.career_id, row)
        priority = list(unique.values())[:1]
        selected = db.execute(
            select(Career.career_id, Career.field, Career.title, Career.required_skills)
            .where(Career.career_id == profile.selected_career_id, Career.status.is_(True))
        ).first() if profile.selected_career_id else None
        if selected and career_domain_allowed(context, selected):
            priority = [selected]
        if priority:
            fields.append(priority[0].field)
            gaps.extend(find_missing_skills(profile.skills, priority[0].required_skills))
        career_id = priority[0].career_id if priority else None
        career_goal = priority[0].title if priority else None
        career_goal_field = priority[0].field if priority else None
        if career_id:
            stages = db.scalars(
                select(RoadmapStage.required_skills).join(Career, Career.career_id == RoadmapStage.career_id)
                .where(RoadmapStage.career_id == career_id, RoadmapStage.status.is_(True), Career.status.is_(True))
                .order_by(RoadmapStage.stage_order, RoadmapStage.stage_id).limit(2)
            )
            roadmap_skills.extend(skill for stage in stages for skill in stage or ())
    preference_parts = (profile.study_preference or "").split("|")
    study_format = next((part.strip().casefold() for part in preference_parts if part.strip() and ":" not in part), "")
    preferences = context.preferences
    formats = {
        "video": ("video", "playlist"), "article": ("article",),
        "practical": ("project",), "project": ("project",), "reading": ("article",),
        "practice exercises": ("project",), "short courses": ("course",),
    }
    academic_field = preferences.get("education stream") or profile.class_degree
    learning_priority = preferences.get("learning priority", "balanced")
    try:
        hours = float(preferences.get("weekly study hours", ""))
        weekly_minutes = round(hours * 60) if 0 <= hours <= 168 else None
    except ValueError:
        weekly_minutes = None
    return {
        "profile_context": context,
        "academic_level": context.stage,
        "qualification": profile.class_degree,
        "country": profile.country,
        "academic_field": academic_field,
        "career_goal": career_goal or preferences.get("career direction"),
        "career_goal_field": career_goal_field or preferences.get("career direction"),
        "weekly_minutes": weekly_minutes,
        "subjects": profile.favorite_subjects or [],
        "weak_subjects": profile.weak_subjects or [],
        "academic_fields": [academic_field] if academic_field else [],
        "interests": profile.interests or [],
        "skills": profile.skills or [],
        "career_fields": list(dict.fromkeys(field for field in [*fields, preferences.get("career direction")] if field)),
        "gaps": list(dict.fromkeys(gaps)),
        "roadmap_skills": roadmap_skills,
        "format": tuple(dict.fromkeys(kind for term, kinds in formats.items() if term in study_format for kind in kinds)),
        "language": preferences.get("preferred language", ""),
        "learning_priority": learning_priority if learning_priority in LEARNING_PRIORITIES else "balanced",
    }


def progress_payload(lessons, state=None):
    by_id = {lesson["id"]: lesson for lesson in lessons}
    checked = set(state.completed_lesson_ids or []) if state else set()
    completed = [lesson["id"] for lesson in lessons if lesson["id"] in checked]
    finished = bool(lessons and len(completed) == len(lessons))
    last_lesson = by_id.get(state.last_lesson_id, {}) if state else {}
    next_lesson = next((lesson for lesson in lessons if lesson["id"] not in checked), {})
    return {
        "completed_lesson_ids": completed,
        "lessons_completed": len(completed),
        "total_lessons": len(lessons),
        "percentage": round(100 * len(completed) / len(lessons)) if lessons else 0,
        "last_lesson_id": last_lesson.get("id"),
        "last_lesson_title": last_lesson.get("title"),
        "next_lesson_id": next_lesson.get("id"),
        "next_lesson_title": next_lesson.get("title"),
        "last_accessed_at": date_string(state.last_accessed_at) if state else None,
        "completed_at": date_string(state.completed_at) if state and finished else None,
        "saved": bool(state and state.saved),
        "dismissed": bool(state and state.dismissed),
        "recommendation_feedback": (getattr(state, "studio", None) or {}).get("recommendation_feedback"),
        "activity_days": state.activity_days or [] if state else [],
    }


def course_payload(course, state=None, *, detail=False):
    content = {**course.content}
    lessons = content.pop("lessons", [])
    content.pop("moderator_fields", None)
    content.pop("lesson_publication", None)
    content.pop("latest_lesson_publication", None)
    return {
        "category": "General learning", "skills": [], "career_fields": [], "academic_levels": [],
        "prerequisites": [], "outcomes": [], **content,
        "id": course.id, "source_url": course.source_url,
        "kind": content.get("format"), "publication_status": course.publication_status,
        "provenance": course.provenance,
        "verification_status": course.verification_status,
        "last_verified_at": date_string(course.last_verified_at),
        "published_at": date_string(course.published_at),
        "catalog_added_at": date_string(course.published_at or course.created_at) if course.publication_status == "published" else None,
        "discovered_at": content.get("discovered_at") or date_string(course.created_at),
        "created_at": date_string(course.created_at),
        "lesson_count": len(lessons), "progress": progress_payload(lessons, state),
        **({"lessons": [{**lesson, "playback": lesson_playback(course, lesson)} for lesson in lessons]} if detail else {}),
    }


def public_course_filter():
    return (
        LearningCourse.publication_status == "published",
        LearningCourse.verification_status.in_(PUBLISHED_VERIFICATIONS),
        or_(LearningCourse.provenance != "youtube", LearningCourse.last_verified_at > utc_now() - YOUTUBE_METADATA_AGE),
    )


def load_catalog(db, user_id, *, detail=False):
    rows = db.execute(
        select(LearningCourse, LearningState)
        .options(defer(LearningState.studio))
        .outerjoin(LearningState, (LearningState.course_id == LearningCourse.id) & (LearningState.user_id == user_id))
        .where(*public_course_filter())
    )
    return [course_payload(course, state, detail=detail) for course, state in rows]


def build_learning_course(db, user_id, course_id):
    row = db.execute(
        select(LearningCourse, LearningState)
        .options(defer(LearningState.studio))
        .outerjoin(LearningState, (LearningState.course_id == LearningCourse.id) & (LearningState.user_id == user_id))
        .where(LearningCourse.id == course_id, *public_course_filter())
    ).first()
    return course_payload(*row, detail=True) if row else None


def catalog_categories(items):
    counts = Counter(item["category"] for item in items)
    return [{"name": name, "count": counts[name]} for name in sorted(counts, key=str.casefold)]


def learning_path_sequence(item, catalog):
    """Editorial continuations reference actual, published learning items."""
    steps = CURATED_PATH_STEPS.get(item["id"]) if item.get("provenance") == "curated" else None
    if not steps:
        return []
    catalog_by_id = {course["id"]: course for course in catalog}
    public_steps = [catalog_by_id[step] for step in steps if step in catalog_by_id]
    keys = ("id", "title", "format", "description", "duration_minutes", "progress")
    return [{key: course.get(key) for key in keys} for course in [item, *public_steps]]


def _assessment_snapshot(db, user_id):
    rows = db.execute(select(LearningState.course_id, LearningState.studio["knowledge_attempts"]).where(
        LearningState.user_id == user_id,
    ))
    assessed, practiced, latest = 0, {}, {}
    for course_id, attempts in rows:
        if not attempts:
            continue
        assessed += 1
        attempt = max(attempts, key=lambda row: row.get("submitted_at") or "")
        if (attempt.get("submitted_at") or "") > (latest.get("submitted_at") or ""):
            latest = attempt
        check = CHECKS.get(course_id)
        if check and any(attempt.get("passed") and attempt.get("version") == check["version"] for attempt in attempts):
            practiced[course_id] = check["topics"]
    return {
        "attempted_courses": assessed, "latest_score": latest.get("score"), "latest_total": latest.get("total"),
        "last_attempt_at": latest.get("submitted_at"),
    }, practiced


def learning_achievements(db, user_id):
    events = db.execute(
        select(
            LearningCourse.content["format"].as_string().label("format"),
            LearningState.activity_days, LearningState.last_accessed_at,
            LearningState.first_completed_at, LearningState.completed_at, LearningState.first_check_passed_at,
        ).join(LearningCourse, LearningCourse.id == LearningState.course_id)
        .where(LearningState.user_id == user_id)
    ).all()
    completions = {
        "course": ("first-course", "First course completed", "Checked off every lesson in a course."),
        "playlist": ("first-playlist", "First playlist completed", "Checked off every lesson in a playlist."),
        "path": ("first-path", "First learning path completed", "Checked off every lesson in a learning path."),
        "project": ("first-project", "First project checklist completed", "Checked off every instruction in a project."),
    }
    milestones = [
        ("first-start", "First learning session", "Opened a learning item."),
        *completions.values(),
        ("first-check", "First knowledge check passed", "Met the passing score on a knowledge check."),
    ]
    earned = {}

    def register(key, moment):
        if moment and (key not in earned or moment < earned[key]):
            earned[key] = moment

    for event in events:
        first_day = min(event.activity_days or [], default=None)
        register("first-start", first_day or date_string(event.last_accessed_at))
        if event.format in completions:
            register(completions[event.format][0], date_string(event.first_completed_at or event.completed_at))
        register("first-check", date_string(event.first_check_passed_at))

    return [
        {"id": key, "title": title, "description": description, "earned_at": earned[key]}
        for key, title, description in milestones if key in earned
    ]


def build_learning_hub(db, user_id):
    catalog = load_catalog(db, user_id)
    signals = learning_signals(db, user_id)
    assessment, practiced = _assessment_snapshot(db, user_id)
    assessment_topics = {topic for item in catalog for topic in practiced.get(item["id"], ())}
    ranked = recommend_courses(catalog, {**signals, "assessment_topics": sorted(assessment_topics)}, profile_only=True)
    recent = sorted(
        (item for item in catalog if item["progress"]["last_accessed_at"]),
        key=lambda item: (item["progress"]["last_accessed_at"], item["id"]), reverse=True,
    )
    completed = [item for item in recent if item["progress"]["completed_at"]]
    added_cutoff = utc_now() - timedelta(days=30)
    added = sorted(
        (item for item in catalog if item.get("catalog_added_at") and aware_date(item["catalog_added_at"]) >= added_cutoff),
        key=lambda item: (item["catalog_added_at"], item["id"]), reverse=True,
    )
    verified = sorted(
        (item for item in catalog if item.get("last_verified_at")),
        key=lambda item: (item["last_verified_at"], item["id"]), reverse=True,
    )
    verification_cutoff = utc_now() - timedelta(days=90)
    saved = sorted((item for item in catalog if item["progress"]["saved"]), key=lambda item: item["title"].casefold())
    days = {day for item in catalog for day in item["progress"]["activity_days"]}
    covered_skills = sorted({skill for item in completed for skill in item["skills"]}, key=str.casefold)
    gap_courses = {}
    for item in ranked:
        for skill in item["recommendation_evidence"]["missing_skills"]:
            gap_courses.setdefault(skill, []).append(item)
    return {
        "personalized": bool(ranked), "recommendations": ranked[:12],
        "learner_context": {
            **{key: signals.get(key) for key in ("academic_level", "qualification", "country", "academic_field",
                                                "career_goal", "weekly_minutes")},
            "career_fields": signals.get("career_fields") or [],
            "preferred_language": signals.get("language") or None,
            "learning_priority": signals.get("learning_priority", "balanced"),
            "target_skills": list(dict.fromkeys([*(signals.get("gaps") or []), *(signals.get("roadmap_skills") or [])]))[:8],
        },
        "personalized_formats": {
            format: [item for item in ranked if item["format"] == format][:8]
            for format in COURSE_FORMATS
        },
        "practical_courses": [item for item in catalog if item.get("practical_course")
                              and related_learning_candidate(item, signals)][:8],
        "skill_gap_courses": [{"skill": skill, "items": items[:6]} for skill, items in list(gap_courses.items())[:10]],
        "assessment_summary": assessment,
        "foundations": foundation_courses(catalog, signals)[:12],
        "continue_learning": [item for item in recent if _lesson_activity(item) and not item["progress"]["dismissed"]][:12],
        "recently_viewed": recent[:12], "saved": saved, "completed": completed[:12], "recently_added": added[:12],
        "featured": [item for item in verified if item.get("featured")][:12],
        "recently_verified": [item for item in verified if aware_date(item["last_verified_at"]) >= verification_cutoff][:12],
        "recommendation_groups": {
            group: [item for item in ranked if group in item["learning_groups"]][:12]
            for group in ("skill_gap", "career", "academic", "advanced", "projects")
        },
        "achievements": learning_achievements(db, user_id),
        "categories": catalog_categories(catalog),
        "stats": {"started": len(recent), "completed": len(completed), "active_learning_days": len(days),
                  "skills_covered": covered_skills,
                  "lessons_completed": sum(item["progress"]["lessons_completed"] for item in catalog)},
    }


def learning_insert(db):
    return sqlite_insert if db.get_bind().dialect.name == "sqlite" else postgres_insert


def apply_provider_metadata(course, item):
    fields = {"id", "source_url", "last_verified_at", "published_at", "verification_status", "publication_status"}
    content = {key: value for key, value in item.items() if key not in fields}
    content["discovered_at"] = (course.content.get("discovered_at") or date_string(course.created_at)
                                or content.get("discovered_at"))
    # Moderation annotations are separate from the provider snapshot.
    content.update({key: value for key, value in course.content.items()
                    if key in (course.content.get("moderator_fields") or ())})
    if course.content.get("moderator_fields"):
        content["moderator_fields"] = course.content["moderator_fields"]
    course.source_url = item["source_url"]
    course.content = content
    course.last_verified_at = aware_date(item["last_verified_at"])
    course.verification_status = "verified"


def locked_learning_state(db, user_id, course_id):
    statement = learning_insert(db)(LearningState).values(user_id=user_id, course_id=course_id)
    db.execute(statement.on_conflict_do_nothing(index_elements=["user_id", "course_id"]))
    return db.scalar(
        select(LearningState).where(LearningState.user_id == user_id, LearningState.course_id == course_id).with_for_update()
    )


def write_state(db, course, user_id, change):
    state = locked_learning_state(db, user_id, course.id)
    for flag in ("saved", "dismissed"):
        if change.get(flag) is not None:
            setattr(state, flag, change[flag])
    feedback = change.get("recommendation_feedback")
    if feedback:
        studio = {**(state.studio or {})}
        if feedback == "clear":
            studio.pop("recommendation_feedback", None)
        else:
            studio["recommendation_feedback"] = feedback
        state.studio = studio
    lessons = course.content.get("lessons", [])
    action, lesson_id = change.get("action"), change.get("lesson_id")
    if action:
        now = utc_now()
        state.last_accessed_at = now
        day = now.date().isoformat()
        if day not in (state.activity_days or []):
            state.activity_days = [*(state.activity_days or []), day]
        if lesson_id:
            state.last_lesson_id = lesson_id
        completed = set(state.completed_lesson_ids or [])
        if action == "complete":
            completed.add(lesson_id)
        elif action == "reopen":
            completed.discard(lesson_id)
        state.completed_lesson_ids = sorted(completed)
        if action in ("complete", "reopen"):
            finished = bool(lessons) and all(lesson["id"] in completed for lesson in lessons)
            state.first_completed_at = state.first_completed_at or state.completed_at or (now if finished else None)
            state.completed_at = (state.completed_at or now) if finished else None
    db.flush()
    progress = progress_payload(lessons, state)
    db.commit()
    return progress


def seed_learning_catalog(db):
    from app.services.learning_sources import curated_courses

    rows = []
    for item in curated_courses():
        content = {key: value for key, value in item.items() if key not in {
            "id", "source_url", "publication_status", "verification_status", "last_verified_at", "published_at",
        }}
        rows.append({
            "id": item["id"], "source_url": item["source_url"], "provenance": "curated", "content": content,
            "publication_status": item.get("publication_status", "published"),
            "verification_status": item.get("verification_status", "verified"),
            "last_verified_at": aware_date(item.get("last_verified_at")),
            "published_at": aware_date(item.get("published_at")),
        })
    if rows:
        db.execute(learning_insert(db)(LearningCourse).values(rows).on_conflict_do_nothing())
        db.commit()


def purge_expired_provider_metadata(db, *, commit=True):
    """Remove stale API metadata and preserve students' personal course state."""
    expired = db.scalars(
        select(LearningCourse).where(LearningCourse.provenance == "youtube",
                                     LearningCourse.last_verified_at <= utc_now() - YOUTUBE_METADATA_AGE)
        .with_for_update()
    ).all()
    for course in expired:
        moderator_fields = course.content.get("moderator_fields") or ()
        course.content = {
            "title": "YouTube playlist awaiting refresh", "description": "", "provider": "YouTube",
            "format": "playlist", "category": "General learning", "lessons": [],
            "discovered_at": course.content.get("discovered_at") or date_string(course.created_at),
            "moderator_fields": list(moderator_fields),
            **{key: course.content[key] for key in moderator_fields if key in course.content},
        }
        course.verification_status = "expired"
        course.last_verified_at = None
        if course.publication_status == "published":
            course.publication_status = "draft"
    if expired and commit:
        db.commit()
    return len(expired)
