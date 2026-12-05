"""Answer catalog questions using published courses and the current student's learning state."""
import re


COURSE_ID = r"[a-zA-Z0-9_-]{1,100}"
LESSON_ID = r"[a-zA-Z0-9_-]{1,120}"
COURSE_PATH = re.compile(rf"\[([^\]\n]+)\]\(/learning/item/({COURSE_ID})(?:\?lesson={LESSON_ID})?\)")
LEARNING_QUESTION = re.compile(
    r"\b(courses?|playlists?|learning plans?|learn first|learn next|what should i learn|"
    r"learning trends?|learning paths?|coursework|course progress|my knowledge checks?|my practice scores?)\b", re.I
)
FOLLOW_UP = re.compile(
    r"^(and\s+)?(why\b|what about\b|what next\b|how long\b|how much\b|"
    r"is (it|that)\b|where do i\b|which one\b|can i\b|does it\b|"
    r"prerequisites?\b|show (me )?(the )?(lessons|curriculum)\b)", re.I
)
AFTER_TOPIC = re.compile(r"\blearn after ([\w+# -]{2,55})", re.I)
NAMED_TOPIC = re.compile(r"\b(?:courses?|playlists?)\s+(?:for|about|in|on)\s+([\w+# -]{2,70})", re.I)
GENERAL_TOPIC = re.compile(r"\b(my|me|career goal|missing skills|academic level|beginners?|this month|next)\b", re.I)
PRACTICE_PROGRESS = re.compile(r"\b(my knowledge checks?|my practice scores?)\b", re.I)
SAVED_EDUCATION = re.compile(r"\bmy saved (education opportunities|scholarships|admissions)\b", re.I)
NEXT_LESSON = re.compile(r"\bnext (?:available |unchecked )?lesson\b", re.I)
WEEKLY_PLAN = re.compile(r"\bweekly (?:learning |study )?plan\b", re.I)
ASSESSMENT_PREP = re.compile(
    r"\b(?:prepare|practice|practise|revise|study)\b.{0,70}\b(?:assessment|knowledge[- ]check|quiz)\b", re.I
)
STUDY_DAYS = dict(enumerate(("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"), 1))


def is_learning_question(question):
    return bool(LEARNING_QUESTION.search(question) or learning_action(question))


def learning_action(question):
    if NEXT_LESSON.search(question):
        return "next"
    if WEEKLY_PLAN.search(question):
        return "weekly"
    if ASSESSMENT_PREP.search(question):
        return "assessment"
    return None


def is_learning_follow_up(question):
    return bool(FOLLOW_UP.match(question.strip()))


def previous_learning_id(messages, question):
    ordinal = re.search(r"\b(first|second|third|last)\b", question, re.I)
    choices = {"first": 0, "second": 1, "third": 2, "last": -1}
    index = choices[ordinal[1].casefold()] if ordinal else 0
    for message in messages:
        reply = getattr(message, "response", "")
        if not reply.startswith((
            "From your learning catalog", "Start with these foundation courses", "Suggested learning plan",
            "Your saved weekly learning plan", "Suggested first week",
        )):
            break
        links = COURSE_PATH.findall(reply)
        if links:
            return links[index][1] if -len(links) <= index < len(links) else None
    return None


def _text(value):
    return " ".join(str(value or "").replace("[", "").replace("]", "").split())


def _link(item):
    return f"[{_text(item['title'])}](/learning/item/{item['id']})"


def _lesson_link(course_id, lesson_id, title):
    label = _text(title)
    if not re.fullmatch(COURSE_ID, course_id or "") or not re.fullmatch(LESSON_ID, lesson_id or ""):
        return label
    return f"[{label}](/learning/item/{course_id}?lesson={lesson_id})"


def _source(item):
    return {"title": item["title"], "source": item.get("provider"), "url": item["source_url"]}


def _reply(text, items=()):
    sources = [_source(item) for item in items if item.get("source_url")]
    return text, {"topic": "learning_catalog", "status": "reference", "checked_at": None, "items": sources}


def _current_week(plan):
    for week in (plan or {}).get("weeks", ()):
        remaining = [task for task in week["tasks"] if task["available"] and not task["completed"]]
        if remaining:
            return week, remaining
    return None, []


def _task_line(task):
    day = STUDY_DAYS.get(task.get("scheduled_day"))
    link = _lesson_link(task["course_id"], task["lesson_id"], task["lesson_title"])
    duration = task.get("duration_minutes")
    return " · ".join(filter(None, (day, link, _text(task["course_title"]), f"{duration} min" if duration else "")))


def _catalog_next_lessons(home):
    seen = set()
    for item in [*home["continue_learning"], *home["recommendations"], *home["foundations"]]:
        progress = item.get("progress") or {}
        if item["id"] in seen or progress.get("dismissed"):
            continue
        seen.add(item["id"])
        if progress.get("next_lesson_id") and progress.get("next_lesson_title") and not progress.get("completed_at"):
            yield item, _lesson_link(item["id"], progress["next_lesson_id"], progress["next_lesson_title"])


def _answer_next_lesson(db, user_id, course_id):
    from app.services.learning_service import build_learning_course, build_learning_hub
    from app.services.learning_studio import read_planner

    if course_id:
        course = build_learning_course(db, user_id, course_id)
        if not course:
            return _reply("This course is unavailable in your published learning catalog.")
        checked = set((course.get("progress") or {}).get("completed_lesson_ids") or ())
        lesson = next((item for item in course.get("lessons", ()) if item["id"] not in checked), None)
        if not lesson:
            return _reply(f"There are no unchecked lessons in {_link(course)}.", [course])
        link = _lesson_link(course["id"], lesson["id"], lesson["title"])
        return _reply(f"Your next unchecked lesson is {link} in {_link(course)}.", [course])

    week, tasks = _current_week(read_planner(db, user_id)["plan"])
    if tasks:
        return _reply(f"Your next planned lesson is in week {week['number']}.\n\n- {_task_line(tasks[0])}")
    home = build_learning_hub(db, user_id)
    suggested = next(_catalog_next_lessons(home), None)
    if not suggested:
        return _reply("I couldn’t find an upcoming lesson from your plan or current learning recommendations.")
    course, link = suggested
    return _reply(f"Try {link} next in {_link(course)}.", [course])


def _answer_weekly_plan(db, user_id):
    from app.services.learning_service import build_learning_hub
    from app.services.learning_studio import read_planner

    planner_link = "[Open Learning Planner](/learning-plan)"
    plan = read_planner(db, user_id)["plan"]
    if plan:
        week, tasks = _current_week(plan)
        days = ", ".join(STUDY_DAYS[day] for day in plan.get("study_days", []) if day in STUDY_DAYS)
        settings = f"Your saved budget is {plan['weekly_minutes']} minutes a week."
        if days:
            settings += f" Your study days are {days}."
        if not tasks:
            return _reply(f"Your saved plan has no available unfinished lessons. {settings}\n\n{planner_link} to update the schedule.")
        bullets = "\n".join(f"- {_task_line(task)}" for task in tasks[:4])
        remainder = f"\n\n{len(tasks) - 4} more lessons are listed in this week." if len(tasks) > 4 else ""
        return _reply(
            f"Your saved weekly learning plan\n\n{settings}\n\nWeek {week['number']} remaining lessons\n\n"
            f"{bullets}{remainder}\n\n{planner_link} to make changes."
        )

    home = build_learning_hub(db, user_id)
    first_week = []
    for item, lesson in _catalog_next_lessons(home):
        first_week.append((item, lesson))
        if len(first_week) == 3:
            break
    if not first_week:
        return _reply(f"I couldn’t find available lessons for a first week. {planner_link} after adding your study goals and interests.")
    bullets = "\n".join(f"- {lesson} · {_link(item)}" for item, lesson in first_week)
    return _reply(
        f"Suggested first week\n\nTry these lessons one at a time.\n\n{bullets}\n\n"
        f"{planner_link} to choose study days and save your schedule.",
        [item for item, _ in first_week],
    )


def _answer_assessment_preparation(db, user_id, course_id):
    from app.services.learning_checks import CHECKS
    from app.services.learning_service import build_learning_course, build_learning_hub

    if course_id:
        course = build_learning_course(db, user_id, course_id)
        if not course:
            return _reply("This course is unavailable in your published learning catalog.")
    else:
        home = build_learning_hub(db, user_id)
        course = next((item for item in [
            *home["continue_learning"], *home["recommendations"], *home["foundations"],
        ] if item["id"] in CHECKS and not (item.get("progress") or {}).get("dismissed")), None)
        if not course:
            return _reply("I couldn’t find a published knowledge check in your current learning suggestions. Open a course that includes a knowledge check to prepare for it.")
    check = CHECKS.get(course["id"])
    if not check:
        return _reply(f"{_link(course)} has no published knowledge check. Review its learning objectives and try a lesson exercise.", [course])
    topics = ", ".join(topic.upper() if topic in ("html", "sql") else _text(topic).capitalize() for topic in check["topics"])
    return _reply(
        f"Prepare for the knowledge check in {_link(course)}. Start with {topics}.\n\n"
        "- Review the linked study material.\n"
        "- Try a course exercise, then explain your approach from memory.\n"
        "- Open the course knowledge check and review your feedback after submitting.",
        [course, {"title": f"{topics} study reference", "source_url": check["source_url"]}],
    )


def _answer_course(item, question, reason):
    lines = [f"From your learning catalog: {_link(item)} from {_text(item.get('provider'))}."]
    progress = item.get("progress") or {}
    lessons = item.get("lessons") or []
    if reason:
        lines.append(reason)
    if item.get("difficulty"):
        lines.append(f"Level: {_text(item['difficulty']).capitalize()}.")
    if item.get("duration_minutes"):
        lines.append(f"Catalog duration: {item['duration_minutes']} minutes.")
    elif re.search(r"\b(how long|duration|time)\b", question, re.I):
        lines.append("The catalog has no verified total duration for this item.")
    if prerequisites := item.get("prerequisites"):
        lines.append(f"Prerequisites: {', '.join(map(_text, prerequisites))}.")
    if skills := item.get("skills"):
        lines.append(f"Skills covered: {', '.join(map(_text, skills[:4]))}.")
    if fields := item.get("career_fields"):
        lines.append(f"Related career fields in the catalog: {', '.join(map(_text, fields[:3]))}.")
    if progress.get("completed_at"):
        lines.append(f"You checked all {len(lessons)} lessons.")
    elif progress.get("last_accessed_at"):
        lines.append(f"You checked {progress.get('lessons_completed', 0)} of {len(lessons)} lessons.")
    if lessons and not progress.get("completed_at"):
        checked = set(progress.get("completed_lesson_ids") or ())
        first = next((lesson for lesson in lessons if lesson["id"] not in checked), None)
        if first:
            lines.append(f"{'Next unchecked lesson' if checked else 'Start with'}: {_text(first['title'])}.")
    if re.search(r"\b(project|practice)\b", question, re.I):
        lines.append("For practice, pick an exercise from the curriculum and create a small example you can explain in your own words.")
    return _reply("\n\n".join(lines), [item])


def answer_learning_lesson(db, user_id, course_id, lesson_id):
    from app.services.learning_service import build_learning_course

    course = build_learning_course(db, user_id, course_id)
    lesson = next((row for row in (course or {}).get("lessons", []) if row["id"] == lesson_id), None)
    if not lesson:
        return _reply("This lesson is unavailable in your learning catalog.")
    lines = [f"**{_text(lesson['title'])}** is part of {_link(course)}."]
    if description := _text(lesson.get("description")):
        lines.append(f"The published lesson guide says: {description}")
    else:
        lines.append("The catalog has the lesson title and source. It has no lesson outline or transcript to summarize.")
    if skills := lesson.get("skills") or course.get("skills"):
        lines.append(f"Related skills: {', '.join(map(_text, skills[:4]))}.")
    lines.append("After reviewing the lesson, explain one idea in your own words and try one example.")
    return _reply("\n\n".join(lines), [{
        "title": lesson["title"], "provider": course.get("provider"),
        "source_url": lesson.get("source_url") or course.get("source_url"),
    }])


def answer_education_opportunity(db, user_id, opportunity_id):
    from app.services.education_updates_service import visible_education_opportunity

    opportunity = visible_education_opportunity(db, user_id, opportunity_id)
    evidence = {"topic": "education_opportunity", "status": "reference", "checked_at": None, "items": []}
    if not opportunity:
        return "This opportunity is unavailable in your current verified education feed.", evidence
    verified_at = opportunity.get("last_verified_at")
    if verified_at:
        evidence["checked_at"] = str(verified_at)
    lines = [f"**{_text(opportunity['title'])}**", _text(opportunity.get("summary"))]
    if deadline := opportunity.get("deadline"):
        lines.append(f"Recorded deadline: {_text(deadline)}.")
    if eligibility := opportunity.get("eligibility"):
        text = ", ".join(map(_text, eligibility)) if isinstance(eligibility, list) else _text(eligibility)
        lines.append(f"Published eligibility: {text}")
    lines.append("Use the official source to confirm the application requirements before applying.")
    evidence["items"] = [{"title": opportunity["title"], "source": opportunity.get("source"), "url": opportunity["url"]}]
    return "\n\n".join(filter(None, lines)), evidence


def is_saved_education_question(question):
    return bool(SAVED_EDUCATION.search(question))


def answer_saved_education(db, user_id, question):
    from app.services.education_updates_service import education_feed, load_audience

    topic = SAVED_EDUCATION.search(question)[1].casefold()
    category = {"scholarships": "scholarship", "admissions": "admissions"}.get(topic)
    results = education_feed(db, user_id, load_audience(db, user_id), category=category, only_saved=True, limit=3)
    evidence = {"topic": "education_opportunity", "status": "reference", "checked_at": None, "items": []}
    if not results["items"]:
        return "You have no saved, active verified matches in that category. Browse Education Updates to find opportunities.", evidence
    entries = []
    for item in results["items"]:
        label = _text(item["title"])
        if deadline := item.get("deadline"):
            label += f" · Recorded deadline {_text(deadline)}"
        entries.append(f"- {label}")
        evidence["items"].append({"title": item["title"], "source": item.get("source"), "url": item["url"]})
    return "From your saved education opportunities\n\n" + "\n".join(entries), evidence


def _topic_matches(item, topic):
    normalized_topic = " ".join(re.findall(r"[\w+#]+", topic.casefold()))
    terms = [item["title"], item.get("category", ""), *item.get("skills", []), *item.get("career_fields", [])]
    return bool(normalized_topic) and any(
        f" {normalized_topic} " in " " + " ".join(re.findall(r"[\w+#]+", term.casefold())) + " "
        for term in terms
    )


def answer_learning_question(db, user_id, question, course_id=None):
    from app.services.learning_service import (
        build_learning_course, build_learning_hub, learning_signals, load_catalog, recommend_courses,
    )

    action = learning_action(question)
    if action == "next":
        return _answer_next_lesson(db, user_id, course_id)
    if action == "weekly":
        return _answer_weekly_plan(db, user_id)
    if action == "assessment":
        return _answer_assessment_preparation(db, user_id, course_id)
    if course_id:
        item = build_learning_course(db, user_id, course_id)
        if item is None:
            return _reply("I couldn’t find that course in the published learning catalog. Open the Learning Hub to see the available options.")
        home = build_learning_hub(db, user_id)
        reason = next((row.get("reason") for row in home["recommendations"] if row["id"] == course_id), None)
        return _answer_course(item, question, reason)

    home = build_learning_hub(db, user_id)
    if PRACTICE_PROGRESS.search(question):
        practice = home.get("assessment_summary") or {}
        if practice.get("latest_score") is None:
            return _reply("You have no saved knowledge-check scores yet. Open a course with a practice check to get started.")
        return _reply(
            f"Your most recent practice check had {practice['latest_score']} of {practice['latest_total']} correct answers. "
            "Open the course’s attempt history to review answers and explanations."
        )
    recommendations = home["recommendations"]
    candidates = recommendations or home["foundations"]
    heading = "From your learning catalog" if recommendations else "Start with these foundation courses"
    if re.search(r"\b(latest|trend\w*|recently added|new)\b", question, re.I):
        candidates = home["recently_added"]
        heading = "From your learning catalog, here are recent additions"
    elif (topic := NAMED_TOPIC.search(question)) and not GENERAL_TOPIC.search(topic[1]):
        subject = topic[1].strip()
        matching = [item for item in load_catalog(db, user_id) if _topic_matches(item, subject)]
        signals = learning_signals(db, user_id)
        candidates = recommend_courses(matching, {**signals, "interests": [subject, *(signals.get("interests") or [])]})
        heading = f"From your learning catalog for {_text(subject)}"
    elif topic := AFTER_TOPIC.search(question):
        candidates = [item for item in candidates if not _topic_matches(item, topic[1].strip())]
        heading = "From your learning catalog, here are other topics to consider next"
    elif started := next(iter(home["continue_learning"]), None):
        candidates = [started, *(item for item in candidates if item["id"] != started["id"])]
        heading = "From your learning catalog, continue your current course or explore the next option"

    if re.search(r"\bplaylists?\b", question, re.I):
        candidates = [item for item in candidates if item.get("format") == "playlist"]
    if re.search(r"\bpractical projects?\b", question, re.I):
        candidates = [item for item in candidates if item.get("format") == "project"]
    if not candidates:
        return _reply("I couldn’t find a suitable published item for that request. Try a broader subject or review the catalog in the Learning Hub.")

    is_plan = bool(re.search(r"\b(learning plan|this month)\b", question, re.I))
    if is_plan:
        heading = "Suggested learning plan from your learning catalog"
    picks = candidates[:3]
    lines = [
        f"{index}. {_link(item)} · {_text(item.get('provider'))}"
        + (f". {item['reason']}" if item.get("reason") else "")
        for index, item in enumerate(picks, 1)
    ]
    if is_plan:
        lines.append("Begin with the first item. Work through its lessons at your own pace, try a practice activity, and move on when you can explain what you learned.")
    elif not recommendations and heading.startswith("Start with"):
        lines.append("Add subjects, interests and skills to your profile for more specific guidance.")
    return _reply(f"{heading}:\n\n" + "\n".join(lines), picks)
