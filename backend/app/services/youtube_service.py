from functools import lru_cache
from html import unescape
import logging
import os
import re
from time import monotonic

import requests


logger = logging.getLogger(__name__)
_VIDEO_ID = re.compile(r"[A-Za-z0-9_-]{11}")
_SEARCH_INTERVAL_SECONDS = 6 * 60 * 60

YOUTUBE_LEARNING_CATEGORIES = (
    {"id": "software", "title": "Programming & Software", "query": "programming software development full course tutorial beginner"},
    {"id": "data-ai", "title": "AI, Data & Cybersecurity", "query": "data science AI machine learning cybersecurity full course tutorial"},
    {"id": "business", "title": "Business & Entrepreneurship", "query": "business entrepreneurship digital marketing full course tutorial"},
    {"id": "design", "title": "Design & Creative Media", "query": "graphic design UX UI video editing full course tutorial"},
    {"id": "finance", "title": "Finance & Accounting", "query": "finance accounting economics full course tutorial"},
    {"id": "engineering", "title": "Engineering & Robotics", "query": "engineering robotics electronics full course tutorial"},
    {"id": "health", "title": "Health & Life Sciences", "query": "biology healthcare life sciences full course tutorial"},
    {"id": "communication", "title": "Communication & Education", "query": "communication teaching education writing full course tutorial"},
)
_MAX_RESULTS = 50


def _empty_page():
    return {"items": [], "next_page_token": None, "total_results": 0}


def youtube_video_links(video_id: str):
    if not isinstance(video_id, str) or not _VIDEO_ID.fullmatch(video_id):
        return None
    return {
        "youtube_video_id": video_id,
        "video_url": f"https://www.youtube.com/watch?v={video_id}",
        "thumbnail_url": f"https://i.ytimg.com/vi/{video_id}/mqdefault.jpg",
    }


def search_youtube_videos(query: str, max_results: int = 5):
    return search_youtube_video_page(query, max_results=max_results)["items"]


def search_youtube_video_page(query: str, max_results: int = 5, *, page_token: str | None = None):
    api_key = os.getenv("YOUTUBE_API_KEY", "").strip()
    if not api_key or api_key == "your_youtube_api_key_here":
        return _empty_page()

    window = int(monotonic() // _SEARCH_INTERVAL_SECONDS)
    return _search_youtube_videos(query, min(max(1, int(max_results)), _MAX_RESULTS), page_token or "", window)


@lru_cache(maxsize=128)
def _search_youtube_videos(query: str, max_results: int, page_token: str, _window: int):
    params = {
        "part": "snippet",
        "q": query,
        "type": "video",
        "maxResults": max_results,
        "key": os.environ["YOUTUBE_API_KEY"].strip(),
        "safeSearch": "strict",
        "videoEmbeddable": "true",
        "videoDuration": "long",
        "order": "relevance",
    }
    if page_token:
        params["pageToken"] = page_token
    try:
        response = requests.get(
            "https://www.googleapis.com/youtube/v3/search",
            params=params,
            timeout=(2, 3),
            allow_redirects=False,
        )
        if response.status_code != 200:
            logger.info("YouTube learning search unavailable (HTTP %d)", response.status_code)
            return _empty_page()
        data = response.json()
    except (requests.RequestException, ValueError) as error:
        logger.info("YouTube learning search unavailable (%s)", type(error).__name__)
        return _empty_page()

    items = data.get("items") if isinstance(data, dict) else None
    if not isinstance(items, list):
        return _empty_page()

    videos = []
    for item in items:
        if not isinstance(item, dict):
            continue
        identity, snippet = item.get("id"), item.get("snippet")
        if not isinstance(identity, dict) or not isinstance(snippet, dict):
            continue
        links = youtube_video_links(identity.get("videoId"))
        title = unescape(str(snippet.get("title") or "")).strip()[:255]
        if links and title:
            videos.append({
                **links,
                "title": title,
                "description": unescape(str(snippet.get("description") or "")).strip()[:600],
                "channel_title": unescape(str(snippet.get("channelTitle") or "")).strip()[:150],
                "published_at": str(snippet.get("publishedAt") or "")[:40] or None,
            })
    page_info = data.get("pageInfo") or {}
    return {
        "items": videos[:max_results],
        "next_page_token": data.get("nextPageToken"),
        "total_results": int(page_info.get("totalResults") or 0),
    }
