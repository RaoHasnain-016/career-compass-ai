"""Build stage-aware study plans from ranked starts and curated transitions."""

from collections import defaultdict
from collections.abc import Mapping
from functools import lru_cache
import json
from pathlib import Path
import re

from app.services.marketplace_matching_service import analyze_marketplace


GRAPH_PATH = Path(__file__).resolve().parents[2] / "ml" / "data" / "pathway_progressions.json"
STAGE_LABELS = {
    "school": "Secondary school",
    "senior_secondary": "Senior secondary",
    "diploma": "Diploma or vocational training",
    "undergraduate": "Undergraduate study",
    "postgraduate": "Postgraduate study",
    "career": "Career outcome",
}
PLAN_LIMIT = 3
STOP_WORDS = {"and", "or", "in", "of", "the", "a", "bs", "ms"}


@lru_cache(maxsize=1)
def _graph():
    return json.loads(GRAPH_PATH.read_text(encoding="utf-8"))


def _plan_node(
    ident, title, stage, detail="", *,
    skills=(), related_skills=(), known_skills=(), subjects=(), resource_topics=(),
    requirements=(), outcomes=(), sources=(), branches=(),
):
    return {
        "id": ident,
        "title": title,
        "stage": STAGE_LABELS[stage],
        "stage_code": stage,
        "detail": detail,
        "skills": list(skills),
        "related_skills": list(related_skills),
        "recorded_skills": [skill for skill in related_skills if skill.casefold() in known_skills],
        "subjects": list(subjects),
        "resource_topics": list(resource_topics),
        "requirements": list(requirements),
        "outcomes": list(outcomes),
        "sources": list(sources),
        "branches": list(branches),
    }


def _terms(labels):
    return set(re.findall(r"[^\W_]+", " ".join(labels).casefold())).difference(STOP_WORDS)


def _ordered(branches, graph, profile_topics):
    def relevance(ident):
        node = graph["nodes"][ident]
        title_terms = _terms([node["title"]])
        skill_terms = _terms(node["skills"])
        return 2 * len(title_terms & profile_topics) + len(skill_terms & profile_topics)

    return sorted(branches, key=relevance, reverse=True)


def _branch(ident, graph, known_skills, profile_topics):
    node = graph["nodes"][ident]
    branches = _ordered(node.get("branches", []), graph, profile_topics)
    return _plan_node(
        ident, node["title"], node["stage"], node["detail"],
        skills=(skill for skill in node["skills"] if skill.casefold() not in known_skills),
        related_skills=node["skills"],
        known_skills=known_skills,
        subjects=node.get("subjects", []),
        resource_topics=node["skills"],
        requirements=node["requirements"],
        outcomes=node.get("outcomes", []),
        sources=(graph["sources"][source] for source in node.get("sources", [])),
        branches=(_branch(child, graph, known_skills, profile_topics) for child in branches),
    )


def _next_stage(row, stage):
    if row["kind"] == "occupation":
        return "career"
    if stage == "school":
        if row["route_type"] in {"Intermediate", "Senior secondary", "Technical Intermediate"}:
            return "senior_secondary"
        if row["route_type"] == "Diploma":
            return "diploma"
    return stage


def _plan(row, stage, country, graph, known_skills, profile_topics, *, conditional=False):
    root = row["id"]
    links = graph["links"]
    branch_ids = links.get(country, {}).get(root, links["global"].get(root, []))
    branches = [
        _branch(child, graph, known_skills, profile_topics)
        for child in _ordered(branch_ids, graph, profile_topics)
    ]
    steps = row["next_steps"]
    source = row.get("source")
    step = _plan_node(
        root, row["title"], _next_stage(row, stage), row["description"],
        subjects=row["subjects"],
        skills=row["skills_to_explore"],
        related_skills=row["skills"],
        known_skills=known_skills,
        resource_topics=[*row["skills"], *row["subjects"]],
        requirements=[row["education_requirement"]],
        outcomes=[row["title"]] if row["kind"] == "occupation" else [],
        sources=[{"title": source["label"], "url": source["url"], "scope": source.get("scope")}] if source else [],
        branches=branches,
    )
    prep = _plan_node(
        f"{root}-prep", "Start with your next step", stage,
        steps[0] if steps else row["description"],
        skills=(
            skill for skill in (row["skills"] if conditional else row["skills_to_explore"])
            if skill.casefold() not in known_skills
        ),
        related_skills=row["skills"],
        known_skills=known_skills,
        resource_topics=row["skills"],
        requirements=steps[1:],
    )
    return {
        "id": root, "title": row["title"], "field": row["field"], "description": row["description"],
        "route_type": row["route_type"], "kind": row["kind"],
        "why": [] if conditional or not row["why"] else [row["why"]],
        "evidence": [] if conditional else row["evidence"],
        "stages": [prep, step],
    }


def _starting_options(results, country, graph):
    """Prefer the local equivalent when both entries have model evidence."""
    by_id = {row["id"]: row for row in results}
    aliases = graph["local_equivalents"].get(country, {})
    selected = {}
    for row in results:
        alternate_id = aliases.get(row["id"])
        representative = by_id.get(alternate_id, row)
        selected.setdefault(representative["id"], representative)
    return list(selected.values())


def build_pathway_recommendations(profile):
    ranked = analyze_marketplace(profile, limit=36)
    stage, country = ranked["education_stage"], ranked["country"]
    payload = {
        "status": "profile_needed", "education_stage": stage, "country": country,
        "ranking_source": ranked["method"]["status"], "model_version": ranked["method"]["model_version"],
        "analysis": ranked.get("analysis"),
        "primary_paths": [], "alternatives": [],
    }
    if ranked["needs_profile"]:
        return payload
    payload["status"] = "limited_evidence"
    if not ranked["results"]:
        return payload

    graph = _graph()
    signals = ranked["profile_signals"]
    known_skills = {skill.casefold() for skill in signals["skills"]}
    profile_topics = _terms([value for channel in signals.values() for value in channel])
    ordered = _starting_options(ranked["results"], country, graph)
    primary = ordered[:PLAN_LIMIT]
    payload["status"] = "ready"
    payload["primary_paths"] = [_plan(row, stage, country, graph, known_skills, profile_topics) for row in primary]

    # What-if scenarios only open for an eligible study stage and jurisdiction.
    # Browsing provides the scenario root; it never gives it a personalized score.
    primary_ids = {row["id"] for row in primary}
    scenarios = [
        scenario for scenario in graph["alternatives"].get(country, []) + graph["alternatives"].get("global", [])
        if scenario["stage"] == stage and scenario["root"] not in primary_ids
        and (not scenario.get("related_to") or primary_ids.intersection(scenario["related_to"]))
    ]
    if not scenarios:
        return payload
    roots_by_field = defaultdict(dict)
    for scenario in scenarios:
        roots_by_field[scenario["field"]][scenario["root"]] = scenario
    weak_subjects = profile.get("weak_subjects") if isinstance(profile, Mapping) else getattr(profile, "weak_subjects", None)
    subjects_to_improve = {subject.strip().casefold() for subject in weak_subjects or () if isinstance(subject, str)}
    alternatives = []
    for field, roots in roots_by_field.items():
        for row in analyze_marketplace(profile, field=field, mode="browse", limit=36)["results"]:
            if row["id"] not in roots:
                continue
            scenario = roots[row["id"]]
            focus = [subject for subject in scenario.get("focus_subjects", []) if subject.casefold() in subjects_to_improve]
            requirements = list(scenario["requirements"])
            if focus:
                requirements.insert(0, f"Focus first on {', '.join(focus)}, which you marked for improvement.")
            alternatives.append({
                "id": row["id"], "title": scenario["title"], "description": scenario["description"],
                "requirements": requirements,
                "plan": _plan(row, stage, country, graph, known_skills, profile_topics, conditional=True),
            })
    payload["alternatives"] = alternatives
    return payload
