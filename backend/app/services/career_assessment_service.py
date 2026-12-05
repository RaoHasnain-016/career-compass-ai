"""Short career exploration assessment with stage- and answer-specific prompts."""

from hashlib import sha256
import json

from app.services.recommendation_profile import DOMAIN_LABELS, normalize_student, related_domains


_STORAGE_LABEL = "Career assessment"
_VERSION = 1
_ACTIVITIES = {
    "health": ("Compare explanations about how the human body works", "Human biology", "Scientific observation"),
    "computing": ("Work out how to break down a task into instructions", "Computational thinking", "Problem decomposition"),
    "data": ("Use a set of observations to find a pattern", "Interpreting data", "Data literacy"),
    "engineering": ("Compare two designs and decide what to test first", "Design and physical principles", "Design reasoning"),
    "business": ("Compare the costs and benefits of two business decisions", "Business decisions", "Financial reasoning"),
    "creative": ("Develop a visual or written idea for a particular audience", "Creative communication", "Design iteration"),
    "society": ("Compare how two sources explain a community issue", "Community and social studies", "Source evaluation"),
    "law": ("Compare arguments about how a rule should apply", "Law and public policy", "Evaluating arguments"),
    "education": ("Plan a way to explain a difficult idea to a learner", "Teaching and learning", "Explaining concepts"),
    "environment": ("Compare observations of changes in a local environment", "Environmental science", "Observation and recording"),
    "trades": ("Plan the order of a workshop task using a checklist", "Practical technical work", "Planning and quality checks"),
    "hospitality": ("Plan how to improve someone's experience as a visitor", "Hospitality and tourism", "Service planning"),
}
_STAGE_PROMPTS = {
    "school": ("a short activity at school", "a school assignment or club activity", "Use your result to compare subjects for your next qualification."),
    "senior_secondary": ("an activity for your current subjects", "a class assignment or independent exercise", "Check subject prerequisites for your next qualification."),
    "diploma": ("a small applied task for your programme", "a workshop, placement, or practical assignment", "Compare certifications, further study and work experience in your field."),
    "undergraduate": ("a project for your degree or specialization", "a degree project, internship, or portfolio piece", "Compare specializations, projects and internships that use this skill."),
    "postgraduate": ("a research or professional project", "a thesis, publication, or professional project", "Compare research groups and specialist roles that use this skill."),
}


def profile_preference_text(value, assessment=None):
    """Keep the server-owned assessment separate from student-editable preferences."""
    parts = str(value or "").split("|")
    visible = [part for part in parts if part.partition(":")[0].strip().casefold() != _STORAGE_LABEL.casefold()]
    if len(visible) == len(parts) and not assessment:
        return value
    public = "|".join(visible).rstrip()
    if assessment:
        return f"{public} | {_STORAGE_LABEL}: {assessment}" if public else f"{_STORAGE_LABEL}: {assessment}"
    return public or None


def _scope(context):
    values = (context.stage, context.system, context.stream.casefold(), context.qualification.casefold())
    return sha256(json.dumps(values).encode()).hexdigest()[:16]


def _answers(context):
    try:
        saved = json.loads(context.assessment)
    except (ValueError, TypeError):
        return {}
    if isinstance(saved, dict) and saved.get("version") == _VERSION and saved.get("scope") == _scope(context):
        answers = saved.get("answers")
        if isinstance(answers, dict):
            return answers
    return {}


def assessed_focus(context):
    answers = _answers(context)
    domain = answers.get("focus")
    if {"focus", "approach", "experience"} <= answers.keys() and domain in _ACTIVITIES:
        if not context.focus_domains or domain in related_domains(context.focus_domains):
            return domain
    return None


def _question(key, category, prompt, measures, choices):
    return {
        "id": key, "category": category, "prompt": prompt, "measures": measures,
        "choices": [{"id": key, "label": label} for key, label in choices],
    }


def assessment_state(profile, answers=None):
    context = normalize_student(profile)
    base = {"stage": context.stage, "country": context.system, "stream": context.stream, "total": 3}
    if context.stage not in _STAGE_PROMPTS:
        return {**base, "status": "profile_needed", "answered": 0}
    answers = _answers(context) if answers is None else answers
    task, example, next_step = _STAGE_PROMPTS[context.stage]
    if context.system == "PK" and context.stage == "school":
        next_step = "Compare Intermediate and technical or vocational options, and confirm entry requirements with your institution."
    domains = [*sorted(context.focus_domains), *(domain for domain in _ACTIVITIES if domain not in context.focus_domains)]
    focus = answers.get("focus")
    if focus not in _ACTIVITIES:
        question = _question(
            "focus", "Interest", f"Imagine choosing {task}. Which activity would you try first?",
            "Your current exploration preference.", [(domain, _ACTIVITIES[domain][0]) for domain in domains],
        )
    elif "approach" not in answers:
        _, topic, skill = _ACTIVITIES[focus]
        question = _question(
            "approach", "Scenario", f"You are working on {task} about {topic.lower()}. The first result is unclear. What would you do next?",
            f"How you approach an unfamiliar task related to {skill.lower()}.",
            [("evidence", "Check the information and compare another example"),
             ("practice", "Try a smaller version and see what changes"),
             ("support", "Ask someone to explain the result, then try it myself")],
        )
    elif "experience" not in answers:
        _, topic, skill = _ACTIVITIES[focus]
        question = _question(
            "experience", "Experience", f"How much experience do you have with {topic.lower()} through {example}?",
            f"Your self-reported experience with {skill.lower()}.",
            [("new", "I am new to this"), ("supported", "I have tried it with help"),
             ("independent", "I have done something similar independently")],
        )
    else:
        _, topic, skill = _ACTIVITIES[focus]
        practice = {
            "new": "Start with one introductory example.",
            "supported": "Repeat a small activity and write down what you did.",
            "independent": "Try a second example and explain what changed.",
        }[answers["experience"]]
        approach = {
            "evidence": "Compare two examples and record what supports your conclusion.",
            "practice": "Try a small version first and check what changes.",
            "support": "Ask for feedback on a first attempt, then try it independently.",
        }[answers["approach"]]
        return {**base, "status": "complete", "answered": 3, "report": {
            "domain": DOMAIN_LABELS[focus], "topic": topic,
            "favorite_subjects": context.subjects, "reported_skills": context.skills,
            "skill_to_develop": skill, "practice": practice, "approach": approach, "next_step": next_step,
            "aligned_with_profile": not context.focus_domains or focus in related_domains(context.focus_domains),
        }}
    return {**base, "status": "in_progress", "answered": len(answers), "question": question}


def record_assessment_answer(profile, question_id, choice, *, reset=False):
    context = normalize_student(profile)
    visible = profile_preference_text(profile.study_preference)
    if reset:
        return visible, assessment_state(profile, {})
    current = assessment_state(profile)
    question = current.get("question")
    if question is None or question["id"] != question_id:
        raise ValueError("This question has changed. Reload the assessment to continue.")
    if choice not in {option["id"] for option in question["choices"]}:
        raise ValueError("Choose one of the available answers.")
    answers = {**_answers(context), question_id: choice}
    value = json.dumps({"version": _VERSION, "scope": _scope(context), "answers": answers}, separators=(",", ":"))
    return profile_preference_text(visible, value), assessment_state(profile, answers)
