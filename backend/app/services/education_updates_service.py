"""Curated and verified education opportunities, kept separate from career ranking."""

from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit
from uuid import NAMESPACE_URL, UUID, uuid5
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
import re

from sqlalchemy import and_, exists, func, or_, select, text
from sqlalchemy.dialects.postgresql import JSONB, insert as postgres_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert

from app.models.education_update_model import (
    EducationOpportunity, EducationSource, SavedEducationOpportunity, StudentUpdatePreferences,
)
from app.services.student_updates_service import load_audience


CATEGORIES = {
    "announcement": "University announcements", "admissions": "Admissions",
    "scholarship": "Scholarships", "entry_test": "Entry tests", "application_deadline": "Application deadlines",
    "event": "University events", "workshop": "Workshops", "internship": "Internships",
    "research": "Research opportunities", "conference": "Conferences", "online_course": "Online courses",
    "government": "Government announcements", "international": "International study",
}
PREFERENCE_CATEGORIES = {*CATEGORIES, "career_news", "education", "deadline", "learning", "roadmap", "profile", "recommendation", "account"}
STAGES = ("school", "senior_secondary", "diploma", "undergraduate", "postgraduate")
HEC = "hec-announcements"
IMPORT_NOTE = "Verified with the public HEC announcements feed"
HEC_NAME = "Higher Education Commission Pakistan"
MAX_CACHED_AGE = timedelta(hours=24)
REVIEW_FRESHNESS = timedelta(days=30)
SOURCES = (
    (HEC, HEC_NAME, "https://www.hec.gov.pk/english/HECAnnouncements/Pages/Announcements.aspx", "public_api"),
    ("hec-etc", "HEC Education Testing Council", "https://www.hec.gov.pk/english/services/students/etc/Pages/Announcements.aspx", "manual"),
    ("nust-admissions", "NUST Undergraduate Admissions", "https://ugadmissions.nust.edu.pk/", "manual"),
    ("pu-admissions", "University of the Punjab", "https://pu.edu.pk/home/admission_notices", "manual"),
)
_SOURCE_CHECK_URLS = frozenset(row[2] for row in SOURCES)
_SOURCE_CHECK_HOSTS = frozenset(urlsplit(url).hostname for url in _SOURCE_CHECK_URLS)


def utc_datetime(value):
    if not isinstance(value, datetime):
        try:
            value = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        except (TypeError, ValueError):
            return None
    return value.astimezone(timezone.utc) if value.tzinfo else value.replace(tzinfo=timezone.utc)


def public_source_url(value):
    value = (value or "").strip()
    if len(value) > 1500 or re.search(r"[\\\s\x00-\x1f\x7f]", value):
        return None
    try:
        url = urlsplit(value)
        host = url.hostname or ""
        if (
            url.scheme != "https" or url.username or url.password or url.port
            or not re.fullmatch(r"(?:[a-z0-9-]+\.)+[a-z]{2,63}", host)
            or host.endswith((".local", ".internal", ".localhost"))
        ):
            return None
        query = sorted((key, val) for key, val in parse_qsl(url.query, keep_blank_values=True, max_num_fields=40)
                       if not key.lower().startswith("utm_") and key.lower() not in {"fbclid", "gclid", "trk"})
        return urlunsplit(("https", host, url.path.rstrip("/") or "/", urlencode(query), ""))
    except ValueError:
        return None


def source_owns_url(source_url, url):
    source_host = urlsplit(source_url).hostname or ""
    host = urlsplit(url).hostname or ""
    # Limit publishing to the registered publisher host. A portal on another
    # domain or subdomain gets its own explicit source entry.
    return bool(host and host == source_host)


def source_check_allowed(url):
    return url in _SOURCE_CHECK_URLS


def notice_check_allowed(source_url, url):
    return urlsplit(source_url).hostname in _SOURCE_CHECK_HOSTS and source_owns_url(source_url, url)


def _insert(table, connection):
    return sqlite_insert(table) if connection.dialect.name == "sqlite" else postgres_insert(table)


def seed_education_sources(connection):
    table = EducationSource.__table__
    rows = [dict(source_id=key, name=name, url=url, country="Pakistan", access_method=method, enabled=True)
            for key, name, url, method in SOURCES]
    connection.execute(_insert(table, connection).values(rows).on_conflict_do_nothing())


def setup_education_schema(connection):
    for model in (EducationSource, EducationOpportunity, SavedEducationOpportunity, StudentUpdatePreferences):
        model.__table__.create(connection, checkfirst=True)
        connection.execute(text(f"ALTER TABLE {model.__tablename__} ENABLE ROW LEVEL SECURITY"))
    connection.execute(text("ALTER TABLE education_sources ADD COLUMN IF NOT EXISTS sync_state JSON NOT NULL DEFAULT '{}'"))
    connection.execute(text("ALTER TABLE education_sources ADD COLUMN IF NOT EXISTS sync_due_at TIMESTAMPTZ"))
    connection.execute(text("ALTER TABLE education_opportunities ADD COLUMN IF NOT EXISTS application_url VARCHAR(1500)"))
    connection.execute(text(
        "CREATE INDEX IF NOT EXISTS ix_education_opportunities_published_deadline ON education_opportunities (deadline) "
        "WHERE status = 'published' AND deadline IS NOT NULL"
    ))
    connection.execute(text("ALTER TABLE student_update_reads ADD COLUMN IF NOT EXISTS archived_at TIMESTAMPTZ"))
    connection.execute(text("ALTER TABLE student_update_reads ADD COLUMN IF NOT EXISTS archived_payload JSON"))
    connection.execute(text(
        "CREATE INDEX IF NOT EXISTS ix_student_update_reads_archive ON student_update_reads (user_id, archived_at) "
        "WHERE archived_at IS NOT NULL"
    ))
    seed_education_sources(connection)


def _hec_category(title):
    if re.search(r"scholarship|fellowship|financial aid", title, re.I):
        return "scholarship"
    if re.search(r"aptitude test|admission test|\b[U]?SAT\b|\bHAT\b|\bHAAT\b", title, re.I):
        return "entry_test"
    return "admissions" if re.search(r"admissions?|enrol", title, re.I) else "government"


def import_hec_updates(db, feed, *, now=None, report=None, commit=True):
    now = now or datetime.now(timezone.utc)
    source = db.get(EducationSource, HEC, with_for_update=True)
    if not source or not source.enabled:
        return 0
    source_entry = next((item for item in feed.get("sources", []) if item.get("name") == HEC_NAME), None)
    checked = utc_datetime(source_entry.get("checked_at")) if source_entry and source_entry.get("status") == "live" else None
    if not checked or now - checked > MAX_CACHED_AGE:
        return 0

    unique = {}
    candidates = duplicates = rejected = 0
    for item in feed.get("items", []):
        if item.get("source") != HEC_NAME:
            continue
        candidates += 1
        url = public_source_url(item.get("url"))
        published = utc_datetime(item.get("published_at"))
        actual_expiry = utc_datetime(item.get("expires_at"))
        title = str(item.get("title") or "").strip()[:180]
        if not url or not source_owns_url(source.url, url) or not title or not published or (actual_expiry and actual_expiry <= now):
            rejected += 1
            continue
        duplicates += url in unique
        expires = min(actual_expiry or checked + MAX_CACHED_AGE, checked + MAX_CACHED_AGE)
        unique[url] = dict(
            opportunity_id=uuid5(NAMESPACE_URL, url), source_id=HEC, url=url,
            title=title, summary=item.get("summary") or "", category=_hec_category(title),
            organization=source.name, country=source.country, location="", eligibility="",
            academic_levels=item.get("stages") or [], fields=item.get("fields") or [],
            qualifications=[], institution="", tags=[], status="published", verification_note=IMPORT_NOTE,
            published_at=published, last_verified_at=checked, expires_at=expires,
        )
    if report is not None:
        existing = set(db.scalars(select(EducationOpportunity.url).where(EducationOpportunity.url.in_(unique)))) if unique else set()
        report.update(candidates=candidates, added=len(unique) - len(existing), duplicates=duplicates + len(existing), rejected=rejected)
    if not unique:
        return 0
    table = EducationOpportunity.__table__
    statement = _insert(table, db.get_bind()).values(list(unique.values()))
    db.execute(statement.on_conflict_do_update(
        index_elements=[table.c.url],
        set_={key: getattr(statement.excluded, key) for key in (
            "title", "summary", "category", "academic_levels", "fields", "published_at", "expires_at", "last_verified_at",
        )},
        where=and_(table.c.status == "published", table.c.verification_note == IMPORT_NOTE,
                   or_(table.c.last_verified_at.is_(None), table.c.last_verified_at < checked)),
    ))
    if commit:
        db.commit()
    return len(unique)


def _audience_fields(audience):
    return tuple(dict.fromkeys([*audience.fields, *audience.education_interests]))


def _optional_matches(db, column, values):
    matches = [func.json_array_length(column) == 0]
    if values and db.get_bind().dialect.name == "postgresql":
        matches.extend(column.cast(JSONB).contains([value]) for value in values)
    elif values:
        elements = func.json_each(column).table_valued("value", joins_implicitly=True)
        matches.append(exists(select(1).select_from(elements).where(elements.c.value.in_(values))))
    return or_(*matches)


def _active_filter(db, audience, now):
    model = EducationOpportunity
    country = audience.country.strip().casefold()
    institution = audience.institution.strip().casefold()
    qualification = audience.qualification.strip().casefold()
    date_in_pakistan = now.astimezone(ZoneInfo("Asia/Karachi")).date()
    return (
        model.status == "published",
        EducationSource.enabled.is_(True),
        model.last_verified_at >= now - REVIEW_FRESHNESS,
        or_(model.published_at.is_(None), model.published_at <= now),
        or_(model.expires_at.is_(None), model.expires_at > now),
        or_(model.deadline.is_(None),
            and_(func.lower(EducationSource.country) == "pakistan", model.deadline >= date_in_pakistan),
            and_(func.lower(EducationSource.country) != "pakistan", model.deadline >= now.date())),
        or_(model.country == "", func.lower(model.country) == country),
        or_(model.institution == "", func.lower(model.institution) == institution),
        _optional_matches(db, model.academic_levels, [audience.stage]),
        _optional_matches(db, model.fields, _audience_fields(audience)),
        _optional_matches(db, model.qualifications, [qualification] if qualification else []),
    )


def education_item(item, source, *, saved=False, audience=None):
    response = {
        "id": str(item.opportunity_id), "title": item.title, "summary": item.summary,
        "category": item.category, "url": item.url, "application_url": item.application_url,
        "source": source.name, "source_id": source.source_id,
        "published_at": utc_datetime(item.published_at), "discovered_at": utc_datetime(item.discovered_at),
        "last_verified_at": utc_datetime(item.last_verified_at), "deadline": item.deadline,
        "eligibility": item.eligibility, "country": item.country, "organization": item.organization,
        "location": item.location, "academic_levels": item.academic_levels, "fields": item.fields,
        "qualifications": item.qualifications, "institution": item.institution, "tags": item.tags,
        "verification_status": "verified" if item.last_verified_at else "unverified", "status": item.status, "saved": saved,
    }
    if audience:
        common = sorted(set(item.fields or ()) & set(_audience_fields(audience)))
        matched = [", ".join(field.replace("_", " ") for field in common)] if common else []
        matched.extend(name for name, applies in [
            ("your institution", item.institution), ("your qualification", item.qualifications),
            ("your education stage", item.academic_levels), ("your country", item.country),
        ] if applies)
        response["match_reason"] = "Matches " + " and ".join(matched) if matched else ""
    return response


def _opportunities(db, audience, now):
    return select(EducationOpportunity, EducationSource).join(EducationSource).where(*_active_filter(db, audience, now))


def visible_education_opportunity(db, user_id, opportunity_id):
    try:
        key = UUID(str(opportunity_id))
    except (TypeError, ValueError):
        return None
    audience = load_audience(db, user_id)
    if audience.stage == "exploring":
        return None
    found = db.execute(_opportunities(db, audience, datetime.now(timezone.utc))
                       .where(EducationOpportunity.opportunity_id == key)).one_or_none()
    if not found:
        return None
    return education_item(*found, saved=db.get(SavedEducationOpportunity, (user_id, key)) is not None, audience=audience)


def education_feed(db, user_id, audience, *, query="", category=None, location="", university="",
                   deadline_from=None, deadline_to=None, sort="recent", only_saved=False, offset=0, limit=12, now=None):
    if audience.stage == "exploring":
        return {"items": [], "total": 0, "offset": offset, "limit": limit, "stage": audience.stage}
    now = now or datetime.now(timezone.utc)
    opportunities = _opportunities(db, audience, now)
    saved = select(SavedEducationOpportunity.opportunity_id).where(SavedEducationOpportunity.user_id == user_id)
    if only_saved:
        opportunities = opportunities.where(EducationOpportunity.opportunity_id.in_(saved))
    if category:
        opportunities = opportunities.where(EducationOpportunity.category == category)
    if location.strip():
        opportunities = opportunities.where(or_(
            EducationOpportunity.location.icontains(location.strip(), autoescape=True),
            EducationOpportunity.country.icontains(location.strip(), autoescape=True),
        ))
    if university.strip():
        university = university.strip()
        opportunities = opportunities.where(or_(
            EducationOpportunity.organization.icontains(university, autoescape=True),
            and_(EducationOpportunity.organization == "", EducationSource.name.icontains(university, autoescape=True)),
        ))
    if deadline_from is not None:
        opportunities = opportunities.where(EducationOpportunity.deadline >= deadline_from)
    if deadline_to is not None:
        opportunities = opportunities.where(EducationOpportunity.deadline <= deadline_to)
    if query.strip():
        opportunities = opportunities.where(or_(
            EducationOpportunity.title.icontains(query.strip(), autoescape=True),
            EducationOpportunity.summary.icontains(query.strip(), autoescape=True),
            EducationOpportunity.organization.icontains(query.strip(), autoescape=True),
        ))
    ordered = [func.coalesce(EducationOpportunity.published_at, EducationOpportunity.discovered_at).desc(),
               EducationOpportunity.opportunity_id]
    if sort == "deadline":
        opportunities = opportunities.where(EducationOpportunity.deadline.is_not(None))
        ordered.insert(0, EducationOpportunity.deadline.asc())
    hits = opportunities.with_only_columns(EducationOpportunity.opportunity_id).subquery()
    total = db.scalar(select(func.count()).select_from(hits))
    rows = db.execute(opportunities.order_by(*ordered).offset(offset).limit(limit)).all()
    saved_ids = set(db.scalars(saved.where(SavedEducationOpportunity.opportunity_id.in_([item.opportunity_id for item, _ in rows])))) if rows else set()
    return {"items": [education_item(item, source, saved=item.opportunity_id in saved_ids, audience=audience) for item, source in rows],
            "total": total, "offset": offset, "limit": limit, "stage": audience.stage}


def preference_data(db, user_id):
    row = db.get(StudentUpdatePreferences, user_id)
    return {"disabled_categories": list(row.disabled_categories), "reminder_days": list(row.reminder_days),
            "timezone": row.timezone} if row else {"disabled_categories": [], "reminder_days": [7, 3, 1], "timezone": "UTC"}


def valid_timezone(value):
    try:
        ZoneInfo(value)
    except (ValueError, ZoneInfoNotFoundError):
        return False
    return True


def education_notifications(db, user_id, audience, prefs, *, now=None):
    if audience.stage == "exploring":
        return []
    now = now or datetime.now(timezone.utc)
    rows = db.execute(_opportunities(db, audience, now)
                      .order_by(EducationOpportunity.discovered_at.desc()).limit(40)).all()
    local_day = now.astimezone(ZoneInfo(prefs["timezone"])).date()
    disabled = set(prefs["disabled_categories"])
    reminders = set(prefs["reminder_days"])
    result = []
    for item, source in rows:
        stamp = utc_datetime(item.discovered_at)
        if "education" not in disabled and item.category not in disabled and stamp >= now - timedelta(days=21):
            result.append({
                "id": f"education:{item.opportunity_id}", "title": item.title, "summary": item.summary,
                "category": item.category, "source": source.name, "published_at": stamp.isoformat(),
                "url": f"/education-updates?opportunity={item.opportunity_id}", "priority": "normal",
                "external_url": item.url,
                "deadline": item.deadline.isoformat() if item.deadline else None,
            })
        days = (item.deadline - local_day).days if item.deadline else -1
        if "deadline" not in disabled and item.category not in disabled and days in reminders:
            result.append({
                "id": f"deadline:{item.opportunity_id}:{item.deadline.isoformat()}:{days}",
                "title": f"{days} {'day' if days == 1 else 'days'} until the deadline",
                "summary": item.title, "category": "application_deadline", "source": source.name,
                "published_at": datetime.combine(local_day, datetime.min.time(), ZoneInfo(prefs["timezone"])).isoformat(),
                "url": f"/education-updates?opportunity={item.opportunity_id}", "deadline": item.deadline.isoformat(),
                "priority": "high",
            })
    return result
