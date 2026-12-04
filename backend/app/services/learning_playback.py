"""Private playback positions for authenticated students."""

from app.services.learning_media import lesson_playback
from app.services.learning_service import date_string, locked_learning_state, utc_now


def _source_key(playback):
    return f"{playback['provider']}:{playback['url']}"


def course_playback_positions(course, records):
    """Return positions only for still available lessons with the same media."""
    positions = {}
    for lesson in course.content.get("lessons", []):
        record = records.get(lesson["id"])
        if record and (playback := lesson_playback(course, lesson)) and record.get("source") == _source_key(playback):
            positions[lesson["id"]] = {key: record[key] for key in ("position_seconds", "duration_seconds", "watched_at")}
    return positions


def save_playback_position(db, user_id, course, lesson, playback, position_seconds, duration_seconds):
    state = locked_learning_state(db, user_id, course.id)
    studio = state.studio or {}
    records = studio.get("playback") or {}
    existing = records.get(lesson["id"], {})
    now = utc_now()
    position = round(position_seconds, 2)
    duration = round(duration_seconds, 2) if duration_seconds is not None else None
    if duration is not None and position > duration:
        position = duration
    source = _source_key(playback)
    if existing.get("source") == source and existing.get("position_seconds") == position and existing.get("duration_seconds") == duration:
        db.commit()
        return {key: existing[key] for key in ("position_seconds", "duration_seconds", "watched_at")}
    current = {
        "position_seconds": position,
        "duration_seconds": duration,
        "watched_at": date_string(now),
    }
    available_ids = {item["id"] for item in course.content.get("lessons", [])}
    recent = {ident: record for ident, record in records.items() if ident in available_ids}
    recent[lesson["id"]] = {**current, "source": source}
    state.studio = {
        **studio, "playback": recent,
    }
    day = now.date().isoformat()
    if day not in (state.activity_days or []):
        state.activity_days = [*(state.activity_days or []), day]
    if state.last_lesson_id in (None, lesson["id"]):
        state.last_lesson_id = lesson["id"]
        state.last_accessed_at = now
    db.commit()
    return current
