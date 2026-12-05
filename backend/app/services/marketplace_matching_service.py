"""Knowledge-grounded pathway discovery and learned ranking."""

from collections import Counter, defaultdict
from collections.abc import Mapping
from dataclasses import dataclass
from functools import lru_cache
from hashlib import sha256
import json
from math import log, sqrt
from pathlib import Path
import re
import unicodedata

from app.services.career_assessment_service import assessed_focus
from app.services.matchmesh_ranker import CHANNELS, load_matchmesh_ranker
from app.services.recommendation_profile import (
    DOMAIN_LABELS, STRATEGY_VERSION, career_domain_allowed, country_code, domains_for, normalize_student,
)


_CATALOG_PATH = Path(__file__).resolve().parents[2] / "ml" / "data" / "marketplace_pathways.json"
_PROFILE_FIELDS = {"subjects": "favorite_subjects", "skills": "skills", "interests": "interests"}
_EVIDENCE_TYPES = {"subjects": "subject", "skills": "skill", "interests": "interest", "direction": "direction"}
_STOP_WORDS = frozenset(
    "a about an and are at be best by can career careers do for from get how i in into is it job jobs me my "
    "of on or please show the to want what where which with would you your".split()
)
_WORD_VARIANTS = {
    "math": "mathematics", "maths": "mathematics", "programme": "program", "programmes": "program",
    "modelling": "modeling", "analytical": "analysis", "analytics": "analysis", "programming": "program",
    "favourite": "favorite", "behaviour": "behavior", "organisation": "organization",
    "specialisation": "specialization", "colour": "color", "centre": "center",
}
_GENERIC_DIRECTIONS = {
    "other", "general", "not sure", "exploring options", "undeclared exploring", "major concentration",
    "major branch", "degree program", "general study", "professional practice",
}
_DIRECTION_ALIASES = {
    "advanced technical role": "technology engineering data",
    "management & leadership": "management leadership operations business",
    "teaching & academia": "teaching academia education",
}
_SEARCH_FLOOR = 0.11


def _terms(text):
    cleaned = unicodedata.normalize("NFKC", str(text)).casefold()
    tokens = re.findall(r"[^\W_]+", cleaned)
    return tuple(_normalize_word(word) for word in tokens if word not in _STOP_WORDS and len(word) > 1)


def _normalize_word(word):
    if word in _WORD_VARIANTS:
        return _WORD_VARIANTS[word]
    if len(word) > 4 and word.endswith("ies"):
        return f"{word[:-3]}y"
    if len(word) > 4 and word.endswith("s") and not word.endswith(("ss", "ics", "ous", "us", "is")):
        return word[:-1]
    return word


def _term_counts(labels):
    counts = Counter()
    for label in labels:
        tokens = _terms(label)
        counts.update(tokens)
        counts.update(f"{first} {second}" for first, second in zip(tokens, tokens[1:]))
    return counts


def _unit_vector(values):
    norm = sqrt(sum(value * value for value in values.values()))
    return {term: value / norm for term, value in values.items()} if norm else {}


def _similarity(left, right):
    return sum(weight * right.get(term, 0) for term, weight in left.items())


def _scope(country):
    code = country_code(country)
    return code if code != "global" or str(country or "").strip().casefold() == "global" else None


def _profile_value(profile, key):
    if isinstance(profile, Mapping):
        return profile.get(key)
    return getattr(profile, key, None)


def _labels(values):
    if isinstance(values, str):
        values = [values]
    unique = {}
    for value in values or ():
        if isinstance(value, str) and value.strip():
            label = value.strip()[:100]
            unique.setdefault(label.casefold(), label)
        if len(unique) == 24:
            break
    return list(unique.values())


def _profile_signals(profile):
    context = normalize_student(profile)
    signals = {channel: _labels(getattr(context, channel)) for channel in _PROFILE_FIELDS}
    preferences = context.preferences
    directions = _labels([
        context.direction, preferences.get("education stream"), context.qualification,
    ])
    academic_level = _profile_value(profile, "academic_level") or ""
    signals["direction"] = [
        label for label in directions
        if " ".join(_terms(label)) not in _GENERIC_DIRECTIONS and _terms(label) != _terms(academic_level)
        and not re.fullmatch(r"(?:class|grade|year|semester|term)\s+[\d -]+", label.casefold())
    ]
    return signals, preferences


def _document_labels(row):
    return [row["title"], row["field"], row["description"], *(label for key in _PROFILE_FIELDS for label in row[key])]


@lru_cache(maxsize=1)
def _catalog_digest():
    # Hash decoded text so Git checkout line endings do not invalidate the bundle.
    return sha256(_CATALOG_PATH.read_text(encoding="utf-8").encode("utf-8")).hexdigest()


class _CorpusModel:
    """Fit inverse frequency and word associations using the catalog text and tags."""

    def __init__(self, rows):
        frequencies = Counter()
        postings = defaultdict(list)
        for index, row in enumerate(rows):
            frequencies.update(_term_counts(_document_labels(row)).keys())
            labels = [row["title"], *(label for key in _PROFILE_FIELDS for label in row[key])]
            for term in {word for label in labels for word in _terms(label)}:
                postings[term].append(index)
        self.weights = {term: 1 + log((1 + len(rows)) / (1 + count)) for term, count in frequencies.items()}

        associations = defaultdict(Counter)
        for term, indexes in postings.items():
            if len(indexes) >= 2:
                for index in indexes:
                    associations[index][term] += 1
        self.related = {}
        for term, indexes in postings.items():
            co_occurrence = Counter()
            for index in indexes:
                co_occurrence.update(associations[index])
            neighbors = [
                (word, support / sqrt(len(indexes) * len(postings[word])))
                for word, support in co_occurrence.items() if word != term and support >= 2
            ]
            self.related[term] = tuple(
                (word, strength) for word, strength in sorted(neighbors, key=lambda pair: (-pair[1], pair[0]))[:4]
                if strength >= 0.25
            )

    def vector(self, labels, *, expand=False):
        counts = _term_counts(labels)
        values = {term: (1 + log(count)) * self.weights[term] for term, count in counts.items() if term in self.weights}
        if expand:
            for term in sorted(counts):
                for word, strength in self.related.get(term, ()):
                    if word not in counts:
                        values[word] = max(values.get(word, 0), 0.22 * strength * self.weights[word])
        return _unit_vector(values)


@dataclass(frozen=True)
class _Candidate:
    row: dict
    document: dict
    title: dict
    channels: dict


@lru_cache(maxsize=1)
def _index():
    with _CATALOG_PATH.open(encoding="utf-8") as catalog_file:
        catalog = json.load(catalog_file)
    model = _CorpusModel(catalog["pathways"])
    candidates = []
    for row in catalog["pathways"]:
        channels = {key: model.vector(row[key]) for key in _PROFILE_FIELDS}
        channels["direction"] = model.vector([row["field"]])
        candidates.append(_Candidate(
            row=row,
            document=model.vector(_document_labels(row)),
            title=model.vector([row["title"]]),
            channels=channels,
        ))
    return model, tuple(candidates), catalog["sources"], catalog["version"]


def _eligible(candidate, stage, country):
    row = candidate.row
    if stage not in row["stages"]:
        return False
    if stage in {"school", "exploring"} and row["kind"] != "pathway":
        return False
    return "global" in row["countries"] or country in row["countries"]


def _search_score(vector, words, candidate):
    if not vector:
        return 0.0
    title_terms = _terms(candidate.row["title"])
    if words and f" {' '.join(words)} " in f" {' '.join(title_terms)} ":
        return 1.0
    return max(_similarity(vector, candidate.document), 0.85 * _similarity(vector, candidate.title))


def _evidence(model, labels, candidate, channel):
    relevant = candidate.channels[channel]
    tags = candidate.row.get(channel, [candidate.row["field"], candidate.row["title"]])
    direct = []
    inferred = []
    for label in labels:
        search_label = _DIRECTION_ALIASES.get(label.casefold(), label) if channel == "direction" else label
        terms = _terms(search_label)
        label_terms = set(terms)
        ranked_tags = [(len(label_terms.intersection(_terms(tag))), tag) for tag in tags]
        shared_terms, tag = max(ranked_tags, key=lambda match: match[0], default=(0, None))
        if shared_terms and (search_label != label or shared_terms / len(label_terms) >= 0.5):
            direct.append({"type": _EVIDENCE_TYPES[channel], "value": label, "matched_term": tag})
        elif len(terms) <= 5:
            related = next((
                word for term in terms for word, strength in model.related.get(term, ())
                if word in relevant and strength >= 0.45 and term in dict(model.related.get(word, ()))
            ), None)
            if related:
                inferred.append({"type": "related", "value": label, "matched_term": related})
    return (direct or inferred)[:2]


def _profile_vectors(model, signals):
    labels = {
        **signals, "direction": [_DIRECTION_ALIASES.get(label.casefold(), label) for label in signals["direction"]],
    }
    return {
        channel: (model.vector(values), model.vector(values, expand=True))
        for channel, values in labels.items() if values
    }


def _fit_features(model, signals, vectors, candidate, stage):
    features = []
    evidence = []
    supported_channels = 0
    for channel in CHANNELS:
        direct, expanded = vectors.get(channel, ({}, {}))
        comparable = candidate.channels[channel]
        support = _evidence(model, signals[channel], candidate, channel) if direct else []
        supported_channels += bool(support)
        evidence.extend(support)
        features.extend((
            _similarity(direct, comparable), _similarity(expanded, comparable),
            _similarity(expanded, candidate.document), len(support) / max(1, len(signals[channel])),
        ))
    direction_title = _similarity(vectors.get("direction", ({}, {}))[1], candidate.title)
    direct_signals = features[::4]
    features.extend((
        direction_title, max(direct_signals), supported_channels / len(CHANNELS),
        sum(value * other for index, value in enumerate(direct_signals) for other in direct_signals[index + 1:]) / 6,
    ))
    unique = {}
    for item in evidence:
        unique.setdefault((item["type"], item["value"].casefold()), item)
    # Training can learn different channel importance for school exploration
    # while pooling evidence for pathways and occupations across stages.
    features.extend(tuple(features) if stage == "school" else [0.0] * len(features))
    return features, list(unique.values())[:6]


def _route_type(row):
    return row.get("route_type") or ("Occupation" if row["kind"] == "occupation" else "Study pathway")


def _match_reason(evidence):
    direct = list(dict.fromkeys(item["value"] for item in evidence if item["type"] != "related"))
    if direct:
        return f"This option connects with topics in your profile, including {', '.join(direct[:3])}."
    if evidence:
        first = evidence[0]
        return f"Catalog topics related to your interest or experience with {first['value']} include {first['matched_term']}."
    return None


def _catalog_option(row, sources):
    source = sources.get(row.get("source"))
    return {
        "id": row["id"], "title": row["title"], "field": row["field"], "kind": row["kind"],
        "route_type": _route_type(row),
        "considerations": row.get("considerations", []),
        "description": row["description"], "education_requirement": row["education_requirement"],
        "next_steps": row["next_steps"], "countries": row["countries"], "skills": row["skills"],
        "subjects": row["subjects"], "interests": row["interests"],
        "source": {"label": source["title"], "url": source["url"], "scope": source["scope"]} if source else None,
    }


def discovery_catalog_options(option_ids):
    ids = set(option_ids)
    if not ids:
        return {}
    _, candidates, sources, _ = _index()
    return {candidate.row["id"]: _catalog_option(candidate.row, sources)
            for candidate in candidates if candidate.row["id"] in ids}


def _result(match, sources, student_skills):
    candidate, _, score, evidence = match
    row = candidate.row
    student_skill_terms = [set(_terms(skill)) for skill in student_skills]
    skills_to_explore = [
        skill for skill in row["skills"]
        if not any(set(_terms(skill)).issubset(known) for known in student_skill_terms)
    ]
    return {
        **_catalog_option(row, sources), "why": _match_reason(evidence), "skills_to_explore": skills_to_explore,
        "match_score": round(score * 100) if score else None, "evidence": evidence,
    }


def analyze_marketplace(profile, *, query="", country=None, field=None, kind=None, limit=12, offset=0, mode="match"):
    """Return scoped and optionally personalized suggestions from a trusted, local catalog."""
    model, candidates, sources, version = _index()
    signals, preferences = _profile_signals(profile)
    context = normalize_student(profile)
    focus = assessed_focus(context)
    stage = context.stage
    profile_country = _profile_value(profile, "country") or preferences.get("country")
    scoped_country = _scope(country or profile_country)
    eligible = [item for item in candidates if _eligible(item, stage, scoped_country)]
    query = (query or "").strip()
    query_vector = model.vector([query], expand=True)
    query_terms = _terms(query)
    browse = mode == "browse"
    signal_vectors = _profile_vectors(model, signals)
    usable_profile = any(direct for direct, _ in signal_vectors.values())
    ranker = None if browse else load_matchmesh_ranker(_catalog_digest())

    fields = Counter()
    results = []
    for item in eligible:
        if kind and item.row["kind"] != kind:
            continue
        search_score = _search_score(query_vector, query_terms, item) if query else 0.0
        if query and search_score < _SEARCH_FLOOR:
            continue
        profile_score, evidence = 0.0, []
        if ranker and usable_profile and stage != "exploring" and career_domain_allowed(context, item.row):
            features, recorded_facts = _fit_features(model, signals, signal_vectors, item, stage)
            model_fit = ranker.predict(features)
            if any(fact["type"] != "skill" for fact in recorded_facts) and model_fit >= ranker.minimum_fit:
                profile_score, evidence = model_fit, recorded_facts
        if not browse and not query and not profile_score:
            continue
        fields[item.row["field"]] += 1
        if field and item.row["field"].casefold() != field.strip().casefold():
            continue
        results.append((item, search_score, profile_score, evidence))

    def rank_order(match):
        item, search_score, model_fit, _ = match
        assessment_preference = bool(focus and focus in domains_for([item.row["field"]]) and model_fit)
        return -search_score, -(model_fit + 0.025 * assessment_preference), item.row["title"].casefold(), item.row["id"]

    results.sort(key=rank_order)
    ranked = [match for match in results if match[2]]
    route_types = list(dict.fromkeys(_route_type(item.row) for item, _, _, _ in ranked))
    evidence_count = len({fact["value"].casefold() for _, _, _, evidence in ranked for fact in evidence})
    analysis = None
    if not browse:
        if stage == "exploring":
            summary = "Add your current qualification and education stage to get personalized pathways."
        elif context.has_conflicting_interests and not focus:
            summary = "Your profile covers more than one field. Use the career assessment to choose which one to explore first."
        elif ranker is None:
            summary = "The trained model is unavailable. You can still browse pathways for your stage."
        elif ranked:
            summary = f"The trained model found {len(ranked)} options with supporting profile evidence. Compare their study requirements and first steps."
        else:
            summary = "The model found too little supporting evidence for a recommendation. Browse eligible options or add more detail to your profile."
        analysis = {
            "summary": summary, "route_count": len(route_types), "route_types": route_types,
            "profile_evidence_count": evidence_count,
            "clarification_suggested": context.has_conflicting_interests and not focus,
            "assessment_focus": DOMAIN_LABELS.get(focus),
            "country_verification_required": not scoped_country or scoped_country == "global",
        }
    return {
        "education_stage": stage, "country": scoped_country, "catalog_version": version, "catalog_count": len(candidates),
        "eligible_count": len(eligible), "match_count": len(results), "scored_count": sum(bool(match[2]) for match in results),
        "limit": limit, "offset": offset, "query": query, "mode": "browse" if browse else "match", "analysis": analysis,
        "fields": [{"value": value, "count": count} for value, count in sorted(fields.items())],
        "results": [_result(match, sources, [] if browse else signals["skills"]) for match in results[offset:offset + limit]],
        "method": {
            "name": "MatchMesh learned pathway ranking",
            "status": "browse" if browse else "trained" if ranker else "unavailable",
            "summary": "The model learns preferences from labeled profiles and ranks options using evidence in the education catalog.",
            "score_label": "Model fit", "model_version": ranker.version if ranker else None,
            "eligibility_version": STRATEGY_VERSION,
        },
        "profile_signals": signals, "needs_profile": stage == "exploring" or not usable_profile,
    }
