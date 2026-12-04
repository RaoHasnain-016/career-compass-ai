"""Private study artefacts and plans grounded in the current learning catalogue."""

from uuid import uuid4

from sqlalchemy import and_, or_, select

from app.models.career_model import Career
from app.models.learning_model import LearningCourse, LearningPlan, LearningState
from app.models.profile_model import StudentProfile
from app.models.recommendation_model import Recommendation
from app.models.roadmap_model import RoadmapStage
from app.models.saved_career_model import SavedCareer
from app.services.education_stage_service import education_stage
from app.services.learning_checks import knowledge_check, score_knowledge_check
from app.services.learning_playback import course_playback_positions
from app.services.learning_service import (
    _matching, date_string, foundation_courses, learning_insert, learning_signals, load_catalog,
    locked_learning_state, progress_payload, public_course_filter, recommend_courses, utc_now,
)
from app.services.pathway_plan_service import build_pathway_recommendations

_MAX_ATTEMPTS = 20
_MAX_NOTES_PER_COURSE = 80
_WEEKS = 4


def read_studio(db, user_id, course):
    state = db.scalar(select(LearningState).where(
        LearningState.user_id == user_id, LearningState.course_id == course.id,
    ))
    data = state.studio if state else {}
    records = data.get("knowledge_attempts") or []
    check = knowledge_check(course.id, records[-1] if records else None)
    return {
        "notes": data.get("notes", {}),
        "playback": course_playback_positions(course, data.get("playback") or {}),
        "project": _project_payload(course, state) if course.content["format"] == "project" else None,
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


def _project_payload(course, state):
    project = (state.studio or {}).get("project") if state else None
    if not project:
        return None
    complete = bool(progress_payload(course.content.get("lessons", []), state)["completed_at"])
    return {
        **project, "reflection": project.get("reflection"),
        "in_portfolio": bool(project.get("in_portfolio")),
        "status": "completed" if complete else "submitted",
    }


def save_project(db, user_id, course, summary, evidence_url, reflection=None):
    state = locked_learning_state(db, user_id, course.id)
    previous = (state.studio or {}).get("project") or {}
    project = {
        **previous, "summary": summary, "evidence_url": evidence_url,
        "submitted_at": date_string(utc_now()),
        "title": course.content.get("title"), "category": course.content.get("category"),
        "reflection": reflection if reflection is not None else previous.get("reflection"),
    }
    state.studio = {**(state.studio or {}), "project": project}
    result = _project_payload(course, state)
    db.commit()
    return result


def set_portfolio_listing(db, user_id, course, listed):
    state = db.scalar(select(LearningState).where(
        LearningState.user_id == user_id, LearningState.course_id == course.id,
    ).with_for_update())
    project = _project_payload(course, state)
    if not project or (listed and project["status"] != "completed"):
        raise ValueError("Submit your own evidence and complete the project lessons before adding it to your portfolio.")
    state.studio = {**state.studio, "project": {**state.studio["project"], "in_portfolio": listed}}
    db.commit()
    return {**project, "in_portfolio": listed}


def read_portfolio(db, user_id):
    rows = db.execute(select(
        LearningCourse, LearningState, and_(*public_course_filter()).label("available"),
    ).join(LearningState, LearningState.course_id == LearningCourse.id).where(
        LearningState.user_id == user_id,
        LearningState.studio["project"]["in_portfolio"].as_boolean().is_(True),
    ))
    entries = []
    for course, state, available in rows:
        evidence = _project_payload(course, state)
        if evidence:
            available = bool(available and course.content.get("format") == "project")
            entries.append({
                "id": course.id, "title": evidence.get("title") or "Recorded project",
                "category": evidence.get("category") or "Projects",
                "available": available, "project": evidence,
                "progress": progress_payload(course.content.get("lessons", []), state) if available else None,
            })
    entries.sort(key=lambda item: (item["project"].get("submitted_at") or "", item["id"]), reverse=True)
    return {"projects": entries}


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
        "weekly_minutes": profile.get("weekly_minutes"),
    }
    # Progress alone must not turn an unrelated course into a recommendation for the goal.
    ranked = recommend_courses(items, goal_signals)
    return [item for item in ranked if {"skill_gap", "career"}.intersection(item["learning_groups"])]


def _content_tasks(items, minutes):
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
            if lesson["id"] in completed:
                continue
            duration = lesson.get("duration_minutes")
            if duration and duration > minutes:
                break
            yield {"course_id": item["id"], "lesson_id": lesson["id"], "skills": item["skills"][:4],
                   "duration_minutes": duration}


def _weekly_tasks(items, milestones, minutes, target, study_days):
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
            "skills": skills, "tasks": [{
                "course_id": task["course_id"], "lesson_id": task["lesson_id"],
                **({"scheduled_day": study_days[index * len(study_days) // len(tasks)]} if study_days else {}),
            } for index, task in enumerate(tasks)],
        })

    for task in _content_tasks(items, minutes):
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


def _plan_schedule(value):
    if isinstance(value, dict):
        return value.get("study_days", []), value.get("weeks", [])
    return [], value or []


def _plan_payload(record, items, career_title):
    if record is None:
        return None
    catalog = {item["id"]: item for item in items}
    completed = total = available = 0
    weeks = []
    study_days, saved_weeks = _plan_schedule(record.weeks)
    for week in saved_weeks:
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
        "study_days": study_days, "available_tasks": available, "updated_at": date_string(record.updated_at),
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


def save_planner(db, user_id, goal_id, minutes, target, study_days=None):
    stage, goals = planner_context(db, user_id)
    goal = next((goal for goal in goals if goal["id"] == goal_id), None)
    if goal_id and not goal:
        raise ValueError("Choose a goal available for your current profile.")
    milestones = _goal_milestones(db, goal)
    catalog = load_catalog(db, user_id, detail=True)
    items = _plan_courses(db, user_id, catalog, goal, milestones)
    previous = db.get(LearningPlan, user_id) if study_days is None else None
    days = _plan_schedule(previous.weeks)[0] if previous else sorted(study_days or ())
    weeks = _weekly_tasks(items, milestones, minutes, target, days)
    if not weeks:
        raise ValueError("No available lessons match the selected goal. Try a different goal or update your profile.")
    saved_schedule = {"study_days": days, "weeks": weeks} if days else weeks
    values = dict(goal_id=goal_id, weekly_minutes=minutes, weekly_target=target, weeks=saved_schedule, updated_at=utc_now())
    statement = learning_insert(db)(LearningPlan).values(user_id=user_id, **values)
    record = db.scalar(statement.on_conflict_do_update(index_elements=["user_id"], set_=values).returning(LearningPlan))
    result = _planner_response(stage, goals, record, catalog)
    db.commit()
    return result


def reschedule_plan_task(db, user_id, course_id, lesson_id, week_number, study_day):
    record = db.scalar(select(LearningPlan).where(LearningPlan.user_id == user_id).with_for_update())
    if record is None:
        raise LookupError("No learning plan is available.")
    days, saved_weeks = _plan_schedule(record.weeks)
    weeks = [{**week, "tasks": list(week["tasks"])} for week in saved_weeks]
    key = (course_id, lesson_id)
    all_tasks = [((task["course_id"], task["lesson_id"]), week, task)
                 for week in weeks for task in week["tasks"]]
    found = next(((week, task) for task_key, week, task in all_tasks if task_key == key), None)
    if found is None:
        raise LookupError("This lesson is not scheduled in your plan.")
    destination = next((week for week in weeks if week["number"] == week_number), None)
    if destination is None or study_day not in days:
        raise ValueError("Choose an existing week and one of your available study days.")
    catalog = load_catalog(db, user_id, detail=True)
    courses = {course["id"]: course for course in catalog}
    course = courses.get(course_id)
    if not course or lesson_id in course["progress"]["completed_lesson_ids"]:
        raise ValueError("Only available, unfinished lessons can be rescheduled.")
    lessons = {lesson["id"]: index for index, lesson in enumerate(course["lessons"])}
    if lesson_id not in lessons:
        raise ValueError("Only available, unfinished lessons can be rescheduled.")
    origin, task = found
    origin["tasks"].remove(task)
    if len(destination["tasks"]) >= record.weekly_target:
        raise ValueError("That week already meets your lesson target.")
    new_position = (week_number, study_day)
    for task_key, week, other in all_tasks:
        other_course, other_lesson = task_key
        if task_key == key or other_course != course_id or other_lesson not in lessons:
            continue
        other_position = (week["number"], other.get("scheduled_day") or days[0])
        if ((lessons[other_lesson] < lessons[lesson_id] and other_position > new_position)
                or (lessons[other_lesson] > lessons[lesson_id] and other_position < new_position)):
            raise ValueError("Choose a day that keeps the lessons in course order.")
    destination["tasks"].append({**task, "scheduled_day": study_day})
    durations = {(item["id"], lesson["id"]): lesson.get("duration_minutes") or 0
                 for item in catalog for lesson in item["lessons"]}
    if sum(durations.get((item["course_id"], item["lesson_id"]), 0)
           for item in destination["tasks"]) > record.weekly_minutes:
        raise ValueError("That move would exceed your weekly time commitment.")
    original_order = {task_key: index for index, (task_key, _, _) in enumerate(all_tasks)}
    destination["tasks"].sort(key=lambda item: (item.get("scheduled_day") or days[0],
                                                 original_order[(item["course_id"], item["lesson_id"])]))
    record.weeks = {"study_days": days, "weeks": weeks}
    record.updated_at = utc_now()
    stage, goals = planner_context(db, user_id)
    result = _planner_response(stage, goals, record, catalog)
    db.commit()
    return result
