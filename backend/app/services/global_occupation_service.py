"""Local search and profile relevance for imported global occupation records."""

from functools import lru_cache
import unicodedata

from sqlalchemy import String, cast, or_, select

from app.models.global_occupation_model import GlobalOccupation
from app.services.marketplace_matching_service import _terms


ESCO_SOURCE = {
    "label": "European Skills, Competences, Qualifications and Occupations (ESCO)",
    "url": "https://esco.ec.europa.eu/en/use-esco/download",
    "scope": "International occupation and skill taxonomy. It does not establish local admission or licensing eligibility.",
}


def _profile_terms(profile):
    profile_labels = []
    if profile is not None:
        for key in ("favorite_subjects", "interests", "skills"):
            value = getattr(profile, key, None) or []
            profile_labels.extend([value] if isinstance(value, str) else value)
    return set(_terms(" ".join(str(value) for value in profile_labels)))


@lru_cache(maxsize=4096)
def _occupation_terms(document):
    return frozenset(_terms(document))


def _terms_for_row(row):
    return _occupation_terms(" ".join([row.title, row.description, *(row.skills or []), *(row.aliases or [])]))


def occupation_option(row, profile=None):
    title_skills = row.skills or []
    profile_terms = _profile_terms(profile)
    occupation_terms = _terms_for_row(row)
    overlap = len(profile_terms & occupation_terms)
    score = round(100 * overlap / max(1, len(profile_terms))) if profile_terms else None
    evidence = sorted(profile_terms & occupation_terms)[:8]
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
        "match_score": score,
        "skills_to_explore": [skill for skill in title_skills if set(_terms(skill)) - profile_terms][:24],
        "isco_code": row.isco_code,
        "source": ESCO_SOURCE,
        "source_uri": row.source_uri,
        "catalog_source": row.source_id,
        "catalog_version": row.source_version,
        "local_route_verified": False,
    }


def search_global_occupations(db, *, query="", profile=None, limit=12, offset=0):
    stmt = select(GlobalOccupation).where(GlobalOccupation.active.is_(True))
    clean_query = unicodedata.normalize("NFKC", (query or "").strip())[:160]
    if clean_query:
        escaped = clean_query.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        needle = f"%{escaped}%"
        stmt = stmt.where(or_(
            cast(GlobalOccupation.skills, String).ilike(needle, escape=chr(92)),
            cast(GlobalOccupation.aliases, String).ilike(needle, escape=chr(92)),
            GlobalOccupation.title.ilike(needle, escape="\\"),
            GlobalOccupation.description.ilike(needle, escape="\\"),
            GlobalOccupation.isco_code.ilike(needle, escape="\\"),
        ))
    rows = db.scalars(stmt.order_by(GlobalOccupation.title.asc(), GlobalOccupation.occupation_id.asc())).all()
    terms = _profile_terms(profile)
    if terms:
        rows.sort(key=lambda row: -len(terms.intersection(_terms_for_row(row))))
    options = [occupation_option(row, profile) for row in rows[offset:offset + limit]]
    total = len(rows)
    return {"results": options, "match_count": total, "limit": limit, "offset": offset,
            "query": clean_query, "source": ESCO_SOURCE,
            "note": "Global occupation relevance is profile term overlap, not a trained-model probability or eligibility decision."}


def get_global_occupation(db, occupation_id):
    return db.scalar(select(GlobalOccupation).where(
        GlobalOccupation.occupation_id == occupation_id, GlobalOccupation.active.is_(True),
    ))
