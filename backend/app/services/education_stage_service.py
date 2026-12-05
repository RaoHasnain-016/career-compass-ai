"""Canonical education-stage labels shared by ranking and source retrieval."""

import re


_STAGES = (
    ("diploma", r"\b(diploma|dae|technical|vocational|vet|polytechnic|associate degree|short.cycle|post.secondary)\b"),
    ("senior_secondary", r"\b(intermediate|(?:senior|upper|higher) secondary|sixth form|a.level|high school senior|(?:class|grade) (?:11|12)|hssc|f\.?sc|ics|i\.?com|pre[ -]?(?:medical|engineering))\b|^f\.?a\.?$"),
    ("school", r"\b(secondary|gcse|middle|high school)\b"),
    ("postgraduate", r"\b(master\w*|graduate|post[ -]?grad(?:uate|uation)?|doctoral|ph\.?d|m\.?phil|m\.?sc|ms)\b"),
    ("undergraduate", r"\b(bachelor\w*|undergraduate|b\.?sc|bba|bs|llb|mbbs)\b|^graduation$"),
)
_CANONICAL_STAGES = frozenset(stage for stage, _ in _STAGES)
_SCHOOL_MARKERS = re.compile(r"\b(matric\w*|ssc|(?:class|grade)\s+(?:6|7|8|9|10)|o[ -]?levels?)\b")


def education_stage(level):
    label = str(level or "").strip().casefold()
    if label in _CANONICAL_STAGES:
        return label
    if _SCHOOL_MARKERS.search(label):
        return "school"
    return next((stage for stage, pattern in _STAGES if re.search(pattern, label)), "exploring")
