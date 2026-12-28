"""Local search and profile relevance for imported global occupation records."""

import unicodedata

from sqlalchemy import String, cast, or_, select

from app.models.global_occupation_model import GlobalOccupation
from app.services.marketplace_matching_service import _terms
from app.services.occupation_ranker import CATALOG_VERSION, load_model, phrase_key, rank_terms


ESCO_SOURCE = {
    "label": "European Skills, Competences, Qualifications and Occupations (ESCO)",
    "url": "https://esco.ec.europa.eu/en/use-esco/download",
    "scope": "International occupation and skill taxonomy. It does not establish local admission or licensing eligibility.",
}


def _profile_signals(profile):
    profile_labels = []
    if profile is not None:
        for key in ("favorite_subjects", "interests", "skills"):
            value = getattr(profile, key, None) or []
            profile_labels.extend([value] if isinstance(value, str) else value)
    labels = [words for label in profile_labels if (words := _terms(label))]
    return {word for words in labels for word in words}, {phrase_key(words) for words in labels}


def occupation_option(row, profile=None, ranking=None):
    title_skills = row.skills or []
    profile_terms, _ = _profile_signals(profile)
    score, evidence = ranking or (None, [])
    return {
        "id": row.occupation_id,
        "title": row.title,
        "field": row.field or "Occupation",
        "kind": "occupation",
        "route_type": "Global occupation · explore",
        "description": row.description or "Occupation entry imported from the ESCO taxonomy.",
        "education_requirement": "Not specified by this global occupation record. Confirm the local qualification and licensing route.",
        "next_steps": [
            "Review the occupation profile and associated skills.",
            "Check official education, admissions, and licensing sources for your country.",
        ],
        "countries": ["global"],
        "skills": title_skills[:24],
        "subjects": [],
        "interests": [],
        "considerations": ["This is a global occupation match, not confirmation that you are eligible for a local course or regulated practice."],
        "why": ("Related profile terms: " + ", ".join(evidence) + ".") if evidence else None,
        "evidence": [{"type": "related", "value": word, "matched_term": word} for word in evidence],
        "match_score": max(1, round(100 * score)) if score is not None else None,
        "skills_to_explore": [skill for skill in title_skills if set(_terms(skill)) - profile_terms][:24],
        "isco_code": row.isco_code,
        "source": ESCO_SOURCE,
        "source_uri": row.source_uri,
        "catalog_source": row.source_id,
        "catalog_version": row.source_version,
        "local_route_verified": False,
    }


def search_global_occupations(db, *, query="", profile=None, limit=12, offset=0, matches_only=False):
    stmt = select(GlobalOccupation.occupation_id, GlobalOccupation.source_id, GlobalOccupation.source_version).where(GlobalOccupation.active.is_(True))
    clean_query = unicodedata.normalize("NFKC", (query or "").strip())[:160]
    if clean_query:
        escaped = clean_query.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        needle = f"%{escaped}%"
        stmt = stmt.where(or_(
            cast(GlobalOccupation.skills, String).ilike(needle, escape="\\"),
            cast(GlobalOccupation.aliases, String).ilike(needle, escape="\\"),
            GlobalOccupation.title.ilike(needle, escape="\\"),
            GlobalOccupation.description.ilike(needle, escape="\\"),
            GlobalOccupation.isco_code.ilike(needle, escape="\\"),
        ))
    entries = db.execute(stmt.order_by(GlobalOccupation.title.asc(), GlobalOccupation.occupation_id.asc())).all()
    words, phrases = _profile_signals(profile)
    terms = words | phrases
    model = load_model() if terms else None
    scored = rank_terms(terms, model) if model else {}
    ranked = [(uid, scored.get(uid) if source == "esco" and version == CATALOG_VERSION else None)
              for uid, source, version in entries]
    if matches_only:
        ranked = [(uid, fit) for uid, fit in ranked if fit]
    ranked.sort(key=lambda item: -item[1][0] if item[1] else 0)
    page = ranked[offset:offset + limit]
    rows = {r.occupation_id: r for r in db.scalars(select(GlobalOccupation).where(
        GlobalOccupation.occupation_id.in_([uid for uid, _ in page]), GlobalOccupation.active.is_(True)
    ))} if page else {}
    options = [occupation_option(rows[uid], profile, fit) for uid, fit in page if uid in rows]
    total = len(ranked)
    return {"results": options, "match_count": total, "limit": limit, "offset": offset,
            "query": clean_query, "source": ESCO_SOURCE,
            "ranking_model": model["version"] if model else None,
            "ranking_unavailable": bool(terms) and model is None,
            "note": "Relative career relevance learned from ESCO skill associations. Local study and licensing requirements vary."}


def get_global_occupation(db, occupation_id):
    return db.scalar(select(GlobalOccupation).where(
        GlobalOccupation.occupation_id == occupation_id, GlobalOccupation.active.is_(True),
    ))
