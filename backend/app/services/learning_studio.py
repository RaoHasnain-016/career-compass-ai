"""Private study artefacts and plans grounded in the current learning catalogue."""

from uuid import uuid4

from sqlalchemy import or_, select

from app.models.career_model import Career
from app.models.learning_model import LearningPlan, LearningState
from app.models.profile_model import StudentProfile
from app.models.recommendation_model import Recommendation
from app.models.roadmap_model import RoadmapStage
from app.models.saved_career_model import SavedCareer
from app.services.education_stage_service import education_stage
from app.services.learning_checks import knowledge_check, score_knowledge_check
from app.services.learning_service import (
    _matching, date_string, foundation_courses, learning_insert, learning_signals, load_catalog,
    locked_learning_state, recommend_courses, utc_now,
)
from app.services.pathway_plan_service import build_pathway_recommendations

_MAX_ATTEMPTS = 20
_MAX_NOTES_PER_COURSE = 80
_WEEKS = 4


def read_studio(db, user_id, course):
    data = db.scalar(select(LearningState.studio).where(
        LearningState.user_id == user_id, LearningState.course_id == course.id,
    )) or {}
    records = data.get("knowledge_attempts") or []
    check = knowledge_check(course.id, records[-1] if records else None)
    return {
        "notes": data.get("notes", {}),
        "project": data.get("project") if course.content["format"] == "project" else None,
        "knowledge_check": {**check, "attempts": records} if check else None,
    }


def save_note(db, user_id, course, lesson_id, text):
    state = locked_learning_state(db, user_id, course.id)
    notes = dict(state.studio.get("notes", {}))
    if text:
        if lesson_id not in notes and len(notes) >= _MAX_NOTES_PER_COURSE:
            raise ValueError("Remove a lesson note before creating another for this course.")
        notes[lesson_id] = text
    else:
        notes.pop(lesson_id, None)
    state.studio = {**state.studio, "notes": notes}
    db.commit()
    return notes


def save_project(db, user_id, course, summary, evidence_url):
    state = locked_learning_state(db, user_id, course.id)
    project = {"summary": summary, "evidence_url": evidence_url, "submitted_at": date_string(utc_now())}
    state.studio = {**state.studio, "project": project}
    db.commit()
    return project


def save_knowledge_attempt(db, user_id, course, version, answers):
    result = score_knowledge_check(course.id, version, answers)
    checked_at = utc_now()
    result.update(attempt_id=str(uuid4()), submitted_at=date_string(checked_at))
    state = locked_learning_state(db, user_id, course.id)
    attempts = [*(state.studio.get("knowledge_attempts") or []), result]
    state.studio = {**state.studio, "knowledge_attempts": attempts[-_MAX_ATTEMPTS:]}
    if result["passed"] and not state.first_check_passed_at:
        state.first_check_passed_at = checked_at
    db.commit()
    return result


def planner_context(db, user_id):
    profile = db.scalar(select(StudentProfile).where(StudentProfile.user_id == user_id))
    stage = education_stage(profile.academic_level if profile else None)
    if stage == "school":
        return stage, [{
            **row, "kind": "pathway",
        } for row in build_pathway_recommendations(profile).get("primary_paths", [])]
    if profile is None:
        return stage, []

    recommendation = select(Recommendation.career_id).where(Recommendation.user_id == user_id)
    saved = select(SavedCareer.career_id).where(SavedCareer.user_id == user_id)
    rows = db.execute(
        select(Career.career_id, Career.title, Career.field, Career.required_skills)
        .where(Career.status.is_(True), or_(
            Career.career_id == profile.selected_career_id,
            Career.career_id.in_(recommendation), Career.career_id.in_(saved),
        ))
        .order_by((Career.career_id == profile.selected_career_id).desc(), Career.title, Career.career_id)
        .limit(35)
    ).all()
    return stage, [{
        "id": str(row.career_id), "career_id": row.career_id, "title": row.title,
        "field": row.field, "kind": "career", "skills": row.required_skills or [],
    } for row in rows]


def _goal_milestones(db, goal):
    if not goal:
        return []
    if goal["kind"] == "pathway":
        return goal["stages"]
    rows = db.execute(select(RoadmapStage.title, RoadmapStage.required_skills).where(
        RoadmapStage.career_id == goal["career_id"], RoadmapStage.status.is_(True),
    ).order_by(RoadmapStage.stage_order, RoadmapStage.stage_id).limit(4))
    return [{"title": title, "skills": skills or []} for title, skills in rows]


def _plan_courses(db, user_id, items, goal, milestones):
    profile = learning_signals(db, user_id)
    if not goal:
        return recommend_courses(items, profile) or foundation_courses(items, profile)
    planned_skills = [
        skill for milestone in milestones for skill in milestone.get("skills") or milestone.get("resource_topics") or ()
    ]
    goal_signals = {
        "academic_level": profile.get("academic_level"),
        "career_fields": [goal["field"]],
        "gaps": [skill for skill in goal.get("skills", []) if not _matching([skill], profile.get("skills", []))],
        "roadmap_skills": planned_skills,
        "format": profile.get("format"),
        "language": profile.get("language"),
    }
    # Progress alone must not turn an unrelated course into a recommendation for the goal.
    ranked = recommend_courses(items, goal_signals)
    return [item for item in ranked if {"skill_gap", "career"}.intersection(item["learning_groups"])]


def _content_tasks(items):
    series = set()
    for item in items:
        if item["progress"]["completed_at"] or item["progress"]["dismissed"]:
            continue
        if item.get("series"):
            if item["series"] in series:
                continue
            series.add(item["series"])
        completed = set(item["progress"]["completed_lesson_ids"])
        for lesson in item["lessons"]:
            if lesson["id"] not in completed:
                yield {
                    "course_id": item["id"], "lesson_id": lesson["id"], "skills": item["skills"][:4],
                    "duration_minutes": lesson.get("duration_minutes"),
                }


def _weekly_tasks(items, milestones, minutes, target):
    weeks = []
    tasks = []
    minutes_planned = 0

    def add_week():
        skills = list(dict.fromkeys(skill for task in tasks for skill in task["skills"]))[:7]
        milestone = next((
            stage for stage in milestones
            if _matching(stage.get("skills") or stage.get("resource_topics") or [], skills)
        ), None)
        weeks.append({
            "number": len(weeks) + 1, "objective": milestone["title"] if milestone else None,
            "skills": skills, "tasks": [{"course_id": task["course_id"], "lesson_id": task["lesson_id"]} for task in tasks],
        })

    for task in _content_tasks(items):
        duration = task["duration_minutes"] or 0
        if tasks and (len(tasks) >= target or minutes_planned + duration > minutes):
            add_week()
            if len(weeks) == _WEEKS:
                return weeks
            tasks, minutes_planned = [], 0
        tasks.append(task)
        minutes_planned += duration
    if tasks:
        add_week()
    return weeks


def _plan_payload(record, items, career_title):
    if record is None:
        return None
    catalog = {item["id"]: item for item in items}
    completed = total = available = 0
    weeks = []
    for week in record.weeks:
        tasks = []
        for reference in week["tasks"]:
            total += 1
            course = catalog.get(reference["course_id"])
            lesson = next((
                row for row in course["lessons"] if row["id"] == reference["lesson_id"]
            ), None) if course else None
            if not lesson:
                tasks.append({**reference, "available": False, "completed": False})
                continue
            available += 1
            is_complete = lesson["id"] in course["progress"]["completed_lesson_ids"]
            completed += int(is_complete)
            tasks.append({
                **reference, "course_title": course["title"], "lesson_title": lesson["title"],
                "exercise": lesson.get("description") if course["format"] == "project" or course["provenance"] == "curated" else None,
                "duration_minutes": lesson.get("duration_minutes"),
                "available": True, "completed": is_complete,
            })
        weeks.append({**week, "tasks": tasks})
    return {
        "career_id": record.goal_id, "career_title": career_title, "weekly_minutes": record.weekly_minutes,
        "weekly_target": record.weekly_target, "weeks": weeks, "completed_tasks": completed, "total_tasks": total,
        "available_tasks": available, "updated_at": date_string(record.updated_at),
    }


def _planner_response(stage, goals, record, items):
    goal_title = next((goal["title"] for goal in goals if record and goal["id"] == record.goal_id), None)
    return {
        "profile_stage": stage,
        "career_options": [{key: goal[key] for key in ("id", "title", "field", "kind")} for goal in goals],
        "plan": _plan_payload(record, items, goal_title),
    }


def read_planner(db, user_id):
    stage, goals = planner_context(db, user_id)
    record = db.get(LearningPlan, user_id)
    items = load_catalog(db, user_id, detail=True) if record else []
    return _planner_response(stage, goals, record, items)


def save_planner(db, user_id, goal_id, minutes, target):
    stage, goals = planner_context(db, user_id)
    goal = next((goal for goal in goals if goal["id"] == goal_id), None)
    if goal_id and not goal:
        raise ValueError("Choose a goal available for your current profile.")
    milestones = _goal_milestones(db, goal)
    catalog = load_catalog(db, user_id, detail=True)
    items = _plan_courses(db, user_id, catalog, goal, milestones)
    weeks = _weekly_tasks(items, milestones, minutes, target)
    if not weeks:
        raise ValueError("No available lessons match the selected goal. Try a different goal or update your profile.")
    values = dict(goal_id=goal_id, weekly_minutes=minutes, weekly_target=target, weeks=weeks, updated_at=utc_now())
    statement = learning_insert(db)(LearningPlan).values(user_id=user_id, **values)
    record = db.scalar(statement.on_conflict_do_update(index_elements=["user_id"], set_=values).returning(LearningPlan))
    result = _planner_response(stage, goals, record, catalog)
    db.commit()
    return result
