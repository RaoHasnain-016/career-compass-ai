"""Normalize profile evidence without changing the submitted profile."""

from collections.abc import Mapping
from dataclasses import dataclass
from math import isfinite
import re
import unicodedata

from app.services.education_stage_service import education_stage


STRATEGY_VERSION = "context-gates-v2"
COUNTRIES = {
    "pakistan": "PK", "united kingdom": "GB", "england": "GB", "great britain": "GB", "uk": "GB",
    "united states": "US", "united states of america": "US", "usa": "US", "canada": "CA",
    "australia": "AU", "india": "IN", "global": "global",
}
DOMAIN_LABELS = {
    "health": "Health and life sciences", "computing": "Computing and technology", "data": "Data and statistics",
    "engineering": "Engineering and technical design", "business": "Business and finance",
    "creative": "Arts, design and media", "society": "Social sciences and public service",
    "law": "Law and policy", "education": "Education", "environment": "Environment and agriculture",
    "trades": "Skilled trades", "hospitality": "Hospitality and tourism",
}
DOMAIN_PATTERNS = {
    "health": r"health|healthcare|medical|medicine|mdcat|mbbs|allied|nursing|biolog\w*|biotech\w*|life sciences?|bioinformatics|nutrition|pharmacy|anatomy|physiology|dentistry",
    "computing": r"ics|comput\w*|software|programming|web development|web accessibility|javascript|python|databases?|sql|networking|cyber\w*|bioinformatics|informatics|information systems|information technology|it support|digital literacy|health technology|medical technology",
    "data": r"data|analytics|statistics|artificial intelligence|machine learning",
    "engineering": r"engineering|physics|electronics|electrical|mechanical|mechatronics|circuits?|robotics|energy|architecture|construction|technical design|technical drawing|cad|bim|civil technology|built environment",
    "business": r"icom|commerce|business|management|accounting|finance|economics|marketing|entrepreneurship|logistics|administration|spreadsheets?|excel",
    "creative": r"arts?|design|media|illustration|creative|video production|photography|journalism",
    "society": r"humanities|social (studies|sciences|impact)|psychology|sociology|history|community|public service",
    "law": r"law|legal|policy",
    "education": r"education|teaching|academia",
    "environment": r"environment\w*|agricultur\w*|horticulture|geography|food technology",
    "trades": r"trades?|dae|vocational|workshop|craft|welding|automotive|industrial maintenance",
    "hospitality": r"hospitality|tourism|culinary|hotel",
}
_PATTERNS = {name: re.compile(rf"\b(?:{pattern})\b") for name, pattern in DOMAIN_PATTERNS.items()}
_NEIGHBORS = {"computing": {"data"}, "data": {"computing"}, "engineering": {"trades"}, "trades": {"engineering"}}
_GENERIC = {"education stream", "degree program", "exploring options", "other", "general", "science", "general science", "technology exploration", "technical design"}


def normalized_text(value):
    return " ".join(re.findall(r"[\w+#]+", unicodedata.normalize("NFKC", str(value or "")).casefold()))


def profile_value(profile, key):
    return profile.get(key) if isinstance(profile, Mapping) else getattr(profile, key, None)


def labels(values):
    if isinstance(values, str):
        values = [values]
    if not isinstance(values, (list, tuple, set)):
        return ()
    unique = {}
    for item in values:
        if isinstance(item, str) and item.strip():
            unique.setdefault(normalized_text(item), item.strip())
    return tuple(unique.values())


def preference_fields(value):
    return {
        key.strip().casefold(): detail.strip()
        for part in (value if isinstance(value, str) else "").split("|")
        for key, separator, detail in [part.partition(":")]
        if separator and detail.strip()
    }


def country_code(value):
    text = str(value or "").strip()
    if re.fullmatch(r"[a-zA-Z]{2}", text):
        return "GB" if text.upper() == "UK" else text.upper()
    return COUNTRIES.get(text.casefold(), "global")


def subject_stream(value):
    text = normalized_text(value)
    collapsed = text.replace(" ", "")
    for marker, stream in (("premedical", "Pre-Medical"), ("preengineering", "Pre-Engineering")):
        if marker in collapsed:
            return stream
    if text in {"ics", "icom", "i com", "fa", "f a", "dae", "d a e"}:
        return {"ics": "ICS", "icom": "ICom", "fa": "Humanities", "dae": "DAE"}[collapsed]
    return str(value or "").strip()


def domains_for(values):
    domains = set()
    for value in labels(values):
        text = normalized_text(value)
        if text in _GENERIC:
            continue
        matched = {name for name, pattern in _PATTERNS.items() if pattern.search(text)}
        if text in {"technology", "it", "tech"}:
            matched.add("computing")
        if "engineering" in matched and not re.search(r"\b(software|computer) engineering\b", text):
            if not re.search(r"\b(art|arts|media|creative|graphic)\b", text):
                matched.discard("creative")
        elif re.search(r"\b(software|computer) engineering\b", text):
            matched.discard("engineering")
        if len(matched) > 1 and "teaching" not in text:
            matched.discard("education")
        if "engineering" in matched and "built environment" in text:
            matched.discard("environment")
        domains.update(matched)
    return frozenset(domains)


@dataclass(frozen=True)
class StudentContext:
    academic_level: str
    stage: str
    country: str
    system: str
    qualification: str
    stream: str
    subjects: tuple
    weak_subjects: tuple
    interests: tuple
    skills: tuple
    direction: str
    direction_domains: frozenset
    interest_domains: frozenset
    academic_domains: frozenset
    assessment: str
    selected_career_id: object
    performance: float | None
    previous_qualifications: tuple
    preferences: dict

    @property
    def focus_domains(self):
        return self.direction_domains | self.interest_domains or self.academic_domains or domains_for(self.subjects)

    @property
    def has_conflicting_interests(self):
        explicit = self.direction_domains | self.interest_domains
        return len(explicit) > 1 and not any(explicit <= ({name} | _NEIGHBORS.get(name, set())) for name in explicit)


def normalize_student(profile):
    level = profile_value(profile, "academic_level")
    qualification = profile_value(profile, "class_degree")
    level = level.strip() if isinstance(level, str) else ""
    qualification = qualification.strip() if isinstance(qualification, str) else ""
    preferences = preference_fields(profile_value(profile, "study_preference"))
    country = profile_value(profile, "country") or preferences.get("country")
    country = country.strip() if isinstance(country, str) else ""
    stream = subject_stream(preferences.get("education stream") or qualification)
    if normalized_text(stream) in _GENERIC and qualification:
        stream = subject_stream(qualification)
    direction = preferences.get("career direction", "")
    interests = labels(profile_value(profile, "interests"))
    stage = education_stage(level)
    if stage == "exploring":
        stage = education_stage(qualification)
    try:
        marks = float(profile_value(profile, "marks_cgpa"))
        scale = {"gpa out of 4": 4, "gpa out of 5": 5}.get(preferences.get("academic scale", "").casefold(), 100)
        performance = min(100, max(0, marks * 100 / scale)) if isfinite(marks) else None
    except (TypeError, ValueError):
        performance = None
    return StudentContext(
        academic_level=level, stage=stage, country=country, system=country_code(country),
        qualification=qualification, stream=stream, subjects=labels(profile_value(profile, "favorite_subjects")),
        weak_subjects=labels(profile_value(profile, "weak_subjects")), interests=interests,
        skills=labels(profile_value(profile, "skills")), direction=direction, direction_domains=domains_for([direction]),
        interest_domains=domains_for(interests), academic_domains=domains_for([stream, qualification]),
        assessment=preferences.get("career assessment", ""), selected_career_id=profile_value(profile, "selected_career_id"),
        performance=performance, previous_qualifications=labels(
            profile_value(profile, "previous_qualifications") or preferences.get("previous qualifications")
        ),
        preferences=preferences,
    )


def related_domains(domains):
    return frozenset({*domains, *(neighbor for name in domains for neighbor in _NEIGHBORS.get(name, ()))})


def career_domain_allowed(context, career):
    title = profile_value(career, "title")
    field = profile_value(career, "field")
    domains = domains_for([field]) or domains_for([title])
    interdisciplinary = re.search(r"\b(bioinformatics|medical ai|health technology|health informatics)\b", normalized_text(title))
    if interdisciplinary:
        domains |= {"health", "computing"}
        return {"health", "computing"} <= related_domains(context.focus_domains)
    return not context.focus_domains or bool(related_domains(context.focus_domains) & domains)
