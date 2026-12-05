"""Publisher references and read-only YouTube Data API playlist discovery."""

from collections import Counter
from copy import deepcopy
from datetime import datetime, timezone
from html import unescape
import logging
import os
import re
from urllib.parse import urlsplit

import requests

from app.services.learning_catalog_data import CURATED_COURSES
from app.services.youtube_service import youtube_video_links


logger = logging.getLogger(__name__)
_YOUTUBE_API = "https://www.googleapis.com/youtube/v3"
_PLAYLIST_ID = re.compile(r"[A-Za-z0-9_-]{10,100}")
_CHANNEL_ID = re.compile(r"UC[A-Za-z0-9_-]{22}")
_DURATION = re.compile(r"PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?")
_PAGE_SIZE = 50
_MAX_LESSONS = 100


class LearningSourceError(RuntimeError):
    """A safe provider error suitable for presenting in the admin workspace."""

    def __init__(self, status: str, message: str):
        super().__init__(message)
        self.status = status


def curated_courses() -> list[dict]:
    return deepcopy(list(CURATED_COURSES))


def youtube_key_configured() -> bool:
    key = os.getenv("YOUTUBE_API_KEY", "").strip()
    return bool(key and key != "your_youtube_api_key_here")


def approved_youtube_channels() -> list[str]:
    configured = os.getenv("LEARNING_YOUTUBE_CHANNEL_IDS", "").split(",")
    return list(dict.fromkeys(value.strip() for value in configured if _CHANNEL_ID.fullmatch(value.strip())))[:3]


def _api_key() -> str:
    key = os.getenv("YOUTUBE_API_KEY", "").strip()
    if not key or key == "your_youtube_api_key_here":
        raise LearningSourceError("unconfigured", "YouTube discovery requires a server API key.")
    return key


def _youtube_items(endpoint: str, key: str, **params) -> dict:
    try:
        response = requests.get(
            f"{_YOUTUBE_API}/{endpoint}",
            params={**params, "key": key},
            timeout=(2, 4),
            allow_redirects=False,
        )
        if response.status_code == 404:
            raise LearningSourceError("not_found", "The YouTube source could not be found.")
        if response.status_code != 200:
            logger.info("YouTube learning %s unavailable (HTTP %d)", endpoint, response.status_code)
            raise LearningSourceError("unavailable", "YouTube discovery is temporarily unavailable.")
        data = response.json()
    except (requests.RequestException, ValueError) as error:
        logger.info("YouTube learning %s unavailable (%s)", endpoint, type(error).__name__)
        raise LearningSourceError("unavailable", "YouTube discovery is temporarily unavailable.") from None

    if not isinstance(data, dict) or not isinstance(data.get("items"), list):
        raise LearningSourceError("unavailable", "YouTube returned an invalid response.")
    return data


def _text(value, limit: int) -> str:
    return unescape(value).strip()[:limit] if isinstance(value, str) else ""


def _part(item: dict, name: str) -> dict:
    value = item.get(name)
    return value if isinstance(value, dict) else {}


def _playlist_metadata(playlist_id: str, snippet: dict) -> dict:
    thumbnails = _part(_part(snippet, "thumbnails"), "medium")
    thumbnail_url = _text(thumbnails.get("url"), 500)
    parsed_thumbnail = urlsplit(thumbnail_url) if thumbnail_url.startswith("https://i.ytimg.com/") else None
    return {
        "id": f"youtube-{playlist_id}",
        "playlist_id": playlist_id,
        "title": _text(snippet.get("title"), 255),
        "description": _text(snippet.get("description"), 500),
        "provider": "YouTube",
        "channel_title": _text(snippet.get("channelTitle"), 150) or None,
        "source_url": f"https://www.youtube.com/playlist?list={playlist_id}",
        "thumbnail_url": thumbnail_url if parsed_thumbnail and parsed_thumbnail.netloc == "i.ytimg.com" else None,
        "format": "playlist",
        "language": _text(snippet.get("defaultLanguage"), 35) or None,
        "provider_published_at": _text(snippet.get("publishedAt"), 40) or None,
        "discovered_at": datetime.now(timezone.utc).isoformat(),
        "publication_status": "draft",
        "verification_status": "unverified",
    }


def discover_youtube_channel_playlists(channel_id: str) -> list[str | None]:
    """List a bounded number of public playlists from a publisher selected by the operator."""
    if not _CHANNEL_ID.fullmatch(channel_id):
        raise ValueError("Enter a valid YouTube channel ID.")
    data = _youtube_items(
        "playlists", _api_key(), part="snippet,status", channelId=channel_id, maxResults=3,
    )
    ids = []
    for item in data["items"][:3]:
        if not isinstance(item, dict):
            ids.append(None)
            continue
        playlist_id = item.get("id")
        ids.append(playlist_id if isinstance(playlist_id, str) and _PLAYLIST_ID.fullmatch(playlist_id)
                   and _part(item, "status").get("privacyStatus") == "public"
                   and _part(item, "snippet").get("channelId") == channel_id else None)
    return ids


def search_youtube_playlists(query: str, max_results: int = 8) -> list[dict]:
    query = " ".join(query.split()) if isinstance(query, str) else ""
    if len(query) < 3 or len(query) > 80:
        raise ValueError("Enter a learning topic of 3 to 80 characters.")
    max_results = min(max(int(max_results), 1), 12)
    data = _youtube_items(
        "search", _api_key(), part="snippet", q=query, type="playlist", maxResults=max_results,
        safeSearch="strict",
    )
    candidates = []
    seen = set()
    for item in data["items"]:
        if not isinstance(item, dict):
            continue
        playlist_id = _part(item, "id").get("playlistId")
        if not isinstance(playlist_id, str) or not _PLAYLIST_ID.fullmatch(playlist_id) or playlist_id in seen:
            continue
        metadata = _playlist_metadata(playlist_id, _part(item, "snippet"))
        if metadata["title"]:
            candidates.append(metadata)
            seen.add(playlist_id)
    return candidates[:max_results]


def _incomplete():
    return LearningSourceError("incomplete", "The full ordered playlist could not be verified.")


def _ordered_items(playlist_id: str, key: str, expected_count: int) -> list[tuple[int, str]]:
    ordered = []
    page_token = None
    for _ in range((_MAX_LESSONS + _PAGE_SIZE - 1) // _PAGE_SIZE):
        params = {"part": "snippet,contentDetails", "playlistId": playlist_id, "maxResults": _PAGE_SIZE}
        if page_token:
            params["pageToken"] = page_token
        page = _youtube_items("playlistItems", key, **params)
        for item in page["items"]:
            if not isinstance(item, dict):
                raise _incomplete()
            position = _part(item, "snippet").get("position")
            video_id = _part(item, "contentDetails").get("videoId")
            if type(position) is not int or youtube_video_links(video_id) is None:
                raise _incomplete()
            ordered.append((position, video_id))
        page_token = page.get("nextPageToken")
        if not page_token:
            break
        if not isinstance(page_token, str) or len(page_token) > 2048:
            raise _incomplete()

    ordered.sort(key=lambda item: item[0])
    if page_token or [position for position, _ in ordered] != list(range(expected_count)):
        raise _incomplete()
    return ordered


def _duration_seconds(value) -> int | None:
    match = _DURATION.fullmatch(value) if isinstance(value, str) else None
    if not match or not any(match.groups()):
        return None
    hours, minutes, seconds = (int(segment or 0) for segment in match.groups())
    return hours * 3600 + minutes * 60 + seconds or None


def _video_details(ordered: list[tuple[int, str]], key: str) -> dict[str, dict]:
    ids = list(dict.fromkeys(video_id for _, video_id in ordered))
    details = {}
    for start in range(0, len(ids), _PAGE_SIZE):
        data = _youtube_items(
            "videos", key, part="snippet,contentDetails,status", id=",".join(ids[start:start + _PAGE_SIZE]),
        )
        for item in data["items"]:
            if not isinstance(item, dict):
                continue
            status = _part(item, "status")
            snippet = _part(item, "snippet")
            content = _part(item, "contentDetails")
            video_id = item.get("id")
            title = _text(snippet.get("title"), 255)
            if (
                video_id in ids and title and status.get("privacyStatus") == "public"
                and status.get("uploadStatus", "processed") == "processed"
                and snippet.get("liveBroadcastContent", "none") == "none"
                and _part(content, "contentRating").get("ytRating") != "ytAgeRestricted"
            ):
                details[video_id] = {
                    "title": title,
                    "seconds": _duration_seconds(content.get("duration")),
                    "embeddable": status.get("embeddable") is True and not content.get("regionRestriction"),
                }
    if set(ids) != set(details):
        raise _incomplete()
    return details


def fetch_youtube_playlist(playlist_id: str) -> dict:
    """Verify public playlist metadata and every lesson before returning a draft."""
    if not isinstance(playlist_id, str) or not _PLAYLIST_ID.fullmatch(playlist_id):
        raise ValueError("Enter a valid YouTube playlist ID.")
    key = _api_key()
    data = _youtube_items("playlists", key, part="snippet,contentDetails,status", id=playlist_id)
    playlist = next((item for item in data["items"] if isinstance(item, dict) and item.get("id") == playlist_id), None)
    if not playlist or _part(playlist, "status").get("privacyStatus") != "public":
        raise LearningSourceError("not_found", "The public YouTube playlist could not be found.")
    count = _part(playlist, "contentDetails").get("itemCount")
    metadata = _playlist_metadata(playlist_id, _part(playlist, "snippet"))
    if type(count) is not int or not 0 < count <= _MAX_LESSONS or not metadata["title"]:
        raise LearningSourceError("incomplete", f"Choose a public playlist with 1–{_MAX_LESSONS} lessons.")

    ordered = _ordered_items(playlist_id, key, count)
    details = _video_details(ordered, key)
    lessons = []
    occurrences = Counter()
    for _, video_id in ordered:
        video = details[video_id]
        occurrences[video_id] += 1
        seconds = video["seconds"]
        lessons.append({
            "id": f"yt-{video_id}-{occurrences[video_id]}",
            "title": video["title"],
            "source_url": youtube_video_links(video_id)["video_url"],
            "duration_minutes": (seconds + 59) // 60 if seconds is not None else None,
            "video_id": video_id,
            "embeddable": video["embeddable"],
        })

    return {
        **metadata,
        "lessons": lessons,
        "verification_status": "verified",
        "last_verified_at": datetime.now(timezone.utc).isoformat(),
    }
