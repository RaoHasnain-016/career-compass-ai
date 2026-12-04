"""Validate approved media and resolve playback for existing learning lessons."""

import re
from urllib.parse import parse_qs, urlsplit

from app.services.learning_catalog_data import _CS50P, _PYTHON_LECTURE_SOURCES

_YOUTUBE_ID = re.compile(r"[A-Za-z0-9_-]{11}")
_VIMEO_ID = re.compile(r"[1-9][0-9]{0,11}")
_CAPTIONS_LANGUAGE = re.compile(r"[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8}){0,3}")
_CURATED_PYTHON_VIDEOS = (
    "JP7ITIXGpHk", "_b6NgY_pMdw", "-7xg8pGcP6w", "LW7g1169v7w", "MztLZWibctI",
    "tIrcxwLqzjQ", "KD-Yoel6EVQ", "hy3sd9MOAcc", "e4fwY9ZsxPw", "6pgodt1mezg",
)


def _public_https(value):
    if not isinstance(value, str) or not value or len(value.encode()) > 2000 or re.search(r"[\s\\\x00-\x1f\x7f]", value):
        raise ValueError("Use a public HTTPS media URL.")
    try:
        parts = urlsplit(value)
        host = parts.hostname or ""
        if (parts.scheme != "https" or not re.fullmatch(r"[a-z0-9.-]+\.[a-z]{2,63}", host)
                or parts.username is not None or parts.password is not None or parts.port not in (None, 443)
                or host.endswith((".localhost", ".local", ".internal"))):
            raise ValueError
    except ValueError:
        raise ValueError("Use a public HTTPS media URL.") from None
    return parts


def _youtube_id(parts):
    host, path = parts.hostname, parts.path.rstrip("/")
    if host == "youtu.be":
        candidate = path.removeprefix("/")
    elif host in {"www.youtube.com", "youtube.com", "m.youtube.com"} and path == "/watch":
        values = parse_qs(parts.query, max_num_fields=30).get("v", [])
        candidate = values[0] if len(values) == 1 else ""
    elif host in {"www.youtube-nocookie.com", "www.youtube.com", "youtube.com"} and path.startswith("/embed/"):
        candidate = path.removeprefix("/embed/")
    else:
        candidate = ""
    if not _YOUTUBE_ID.fullmatch(candidate):
        raise ValueError("Use the official link for a public YouTube video.")
    return candidate


def _vimeo_id(parts):
    path = parts.path.strip("/")
    if parts.hostname == "player.vimeo.com":
        path = path.removeprefix("video/") if path.startswith("video/") else ""
    elif parts.hostname not in {"www.vimeo.com", "vimeo.com"}:
        path = ""
    if parts.query or parts.fragment or not _VIMEO_ID.fullmatch(path):
        raise ValueError("Use a public Vimeo video URL without access tokens.")
    return path


def _file_url(url, extensions, message):
    parts = _public_https(url)
    if parts.query or parts.fragment or "%" in parts.path or not parts.path.lower().endswith(extensions):
        raise ValueError(message)
    return url


def approved_playback(value):
    """Return canonical media with no arbitrary iframe HTML or private URL tokens."""
    if value is None:
        return None
    if not isinstance(value, dict) or value.get("approved") is not True:
        raise ValueError("Confirm the publisher permits in-app playback.")
    provider, url = value.get("provider"), value.get("url")
    if provider == "youtube":
        url = f"https://www.youtube.com/watch?v={_youtube_id(_public_https(url))}"
    elif provider == "vimeo":
        url = f"https://vimeo.com/{_vimeo_id(_public_https(url))}"
    elif provider == "html5":
        url = _file_url(url, (".mp4", ".webm"), "Use a public MP4 or WebM file URL without access tokens.")
    else:
        raise ValueError("Choose a supported video provider.")
    playback = {"provider": provider, "url": url, "approved": True}
    if value.get("captions_url") or value.get("captions_language"):
        if provider != "html5" or not _CAPTIONS_LANGUAGE.fullmatch(value.get("captions_language") or ""):
            raise ValueError("For direct video captions, provide a WebVTT URL and a language code such as en.")
        captions = _file_url(value.get("captions_url"), (".vtt",), "Use a public WebVTT file URL without access tokens.")
        if urlsplit(captions).netloc != urlsplit(url).netloc:
            raise ValueError("Host the video and captions on the same server.")
        playback.update(captions_url=captions, captions_language=value["captions_language"])
    return playback


def _curated_video(course_id, lesson_id, source_url):
    """Only use exact seeded links published in Harvard's CS50P lecture pages."""
    if course_id == "harvard-cs50p-functions-lecture":
        return _CURATED_PYTHON_VIDEOS[0] if (lesson_id, source_url) == ("lecture", _PYTHON_LECTURE_SOURCES[0]) else None
    for week, video_id in enumerate(_CURATED_PYTHON_VIDEOS):
        if course_id == "harvard-cs50p" and (lesson_id, source_url) == (f"week-{week}", f"{_CS50P}weeks/{week}/"):
            return video_id
        if course_id == "harvard-cs50p-lecture-playlist" and (lesson_id, source_url) == (
            f"lecture-{week}", _PYTHON_LECTURE_SOURCES[week],
        ):
            return video_id
    return None


def lesson_playback(course, lesson):
    if "playback" in lesson:
        try:
            return approved_playback(lesson["playback"])
        except ValueError:
            return None
    video_id = None
    if course.provenance == "youtube" and lesson.get("embeddable") is True:
        video_id = lesson.get("video_id")
    if course.provenance == "curated":
        video_id = _curated_video(course.id, lesson.get("id"), lesson.get("source_url"))
    if isinstance(video_id, str) and _YOUTUBE_ID.fullmatch(video_id):
        return {"provider": "youtube", "url": f"https://www.youtube.com/watch?v={video_id}", "approved": True}
    return None
