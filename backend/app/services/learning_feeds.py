"""Read link metadata from the publishers' public RSS feeds."""

from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from hashlib import sha256
from html import unescape
import re
from threading import Lock
from time import monotonic, sleep
from urllib.parse import quote, urlsplit, urlunsplit
from xml.etree import ElementTree

import requests

from app.services.learning_sources import LearningSourceError


PUBLISHER_FEEDS = {
    "w3c": ("W3C Blog", "https://www.w3.org/blog/feed/", "www.w3.org", "/blog/"),
    "freecodecamp": (
        "freeCodeCamp", "https://www.freecodecamp.org/news/rss/", "www.freecodecamp.org", "/news/",
    ),
}
CROSSREF_ENDPOINT = "https://api.crossref.org/works"
CROSSREF_QUERIES = ("computer science", "biology", "engineering", "medicine", "business")
CROSSREF_RESULT_LIMIT = 12
CROSSREF_MIN_INTERVAL_SECONDS = 1.1
LIVE_SEARCH_RESULT_LIMIT = 8
LIVE_SEARCH_CACHE_SECONDS = 600
MAX_FEED_BYTES = 3 * 1024 * 1024
MAX_FEED_ITEMS = 40
SKILL_TOPICS = (
    ("Accessible web design", "Accessibility", ["UI/UX Design", "Web Development"], r"accessib\w*|wcag|aria"),
    ("Web development", "Web development", ["Web Development"], r"web development|html|css|javascript|typescript|react"),
    ("Cybersecurity", "Digital skills", ["Cyber Security"], r"cybersecurity|authentication|web security|security"),
    ("Data analysis", "Data science", ["Data Science"], r"data analysis|data analytics|pandas|statistics|data visualization"),
    ("SQL", "Data science", ["Data Science"], r"sql|postgres(?:ql)?|database\w*"),
    ("Python", "Programming", ["Software Development"], r"python"),
    ("Programming", "Programming", ["Software Development"], r"programming|algorithm\w*|java|rust|git"),
    ("Artificial intelligence", "Artificial intelligence", ["Artificial Intelligence"], r"artificial intelligence|machine learning|llms?|generative ai"),
)


def _publisher_url(value, source):
    try:
        parsed = urlsplit(value.strip())
    except ValueError:
        return None
    _, _, hostname, path_prefix = PUBLISHER_FEEDS[source]
    if (parsed.scheme != "https" or parsed.netloc.casefold() != hostname
            or not parsed.path.startswith(path_prefix) or len(parsed.path) <= len(path_prefix)
            or len(parsed.path) > 900 or "\\" in parsed.path or any(char.isspace() for char in parsed.path)):
        return None
    return urlunsplit(("https", hostname, parsed.path.rstrip("/") + "/", "", ""))


def _date(value):
    try:
        stamp = parsedate_to_datetime(value)
    except (ValueError, TypeError, OverflowError):
        try:
            stamp = datetime.fromisoformat((value or "").replace("Z", "+00:00"))
        except (ValueError, TypeError, OverflowError):
            return None
    return stamp.astimezone(timezone.utc).isoformat() if stamp and stamp.tzinfo else None


def _feed_bytes(url):
    cutoff = monotonic() + 15
    try:
        with requests.get(url, stream=True, timeout=(3, 5), allow_redirects=False,
                          headers={"User-Agent": "CareerCompassAI/1.0 (learning feed reader)"}) as response:
            if response.status_code != 200:
                raise LearningSourceError("unavailable", f"Publisher feed returned HTTP {response.status_code}.")
            document = bytearray()
            for chunk in response.iter_content(chunk_size=16_384):
                if monotonic() > cutoff or len(document) + len(chunk) > MAX_FEED_BYTES:
                    raise LearningSourceError("unavailable", "Publisher feed exceeded its download limit.")
                document.extend(chunk)
        return bytes(document)
    except requests.RequestException:
        raise LearningSourceError("unavailable", "Publisher feed could not be reached.") from None


def _article(item, source, language):
    title = " ".join("".join(item.find("title").itertext()).split()) if item.find("title") is not None else ""
    url = _publisher_url(item.findtext("link", default=""), source)
    if not title or not url:
        return None
    title = title[:255]
    provider, feed, _, _ = PUBLISHER_FEEDS[source]
    topics = " ".join([title, *[" ".join(tag.itertext()) for tag in item.findall("category")]])
    matches = [entry for entry in SKILL_TOPICS if re.search(rf"\b(?:{entry[3]})\b", topics, re.I)]
    return {
        "id": f"feed-{source}-{sha256(url.encode()).hexdigest()[:24]}",
        "source_url": url,
        "title": title,
        "description": "",
        "provider": provider,
        "provider_feed_url": feed,
        "provider_published_at": _date(item.findtext("pubDate")),
        "format": "article",
        "category": matches[0][1] if matches else "General learning",
        "skills": [skill for skill, _, _, _ in matches],
        "career_fields": list(dict.fromkeys(field for _, _, fields, _ in matches for field in fields)),
        "language": language,
        "lessons": [{"id": "resource", "title": title, "source_url": url}],
    }


def fetch_publisher_articles(source):
    document = _feed_bytes(PUBLISHER_FEEDS[source][1])
    if b"<!DOCTYPE" in document.upper() or b"<!ENTITY" in document.upper():
        raise LearningSourceError("unavailable", "Publisher feed contains unsupported XML declarations.")
    try:
        channel = ElementTree.fromstring(document).find("channel")
    except ElementTree.ParseError:
        raise LearningSourceError("unavailable", "Publisher feed returned invalid XML.") from None
    if channel is None:
        raise LearningSourceError("unavailable", "Publisher feed returned an unsupported format.")
    reported_language = channel.findtext("language", default="").strip().replace("_", "-")
    language = reported_language if re.fullmatch(r"[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*", reported_language) else None
    entries = [_article(article, source, language) for article in channel.findall("item")[:MAX_FEED_ITEMS]]
    return len(entries), [article for article in entries if article]


_CROSSREF_TOPICS = (
    ("Computer science", "Technology", ["Technology", "Data"], r"computer science|software|programming|artificial intelligence|machine learning|data science"),
    ("Biology", "Science and health", ["Science", "Medical"], r"biology|biological|life science|cell biology|biochemistry"),
    ("Medical sciences", "Science and health", ["Medical", "Science"], r"medical|medicine|clinical|nursing|public health|health science"),
    ("Engineering", "Engineering", ["Engineering", "Technology"], r"engineering|robotics|electrical|mechanical|civil engineering"),
    ("Mathematics", "Mathematics", ["Science", "Data", "Engineering"], r"mathematics|mathematical|calculus|algebra|statistics|probability"),
    ("Physics", "Physics", ["Science", "Engineering"], r"physics|quantum|thermodynamics|mechanics|electromagnetism"),
    ("Chemistry", "Chemistry", ["Science", "Medical"], r"chemistry|chemical|molecular|organic chemistry"),
    ("Business", "Business and finance", ["Business", "Finance"], r"business|economics|finance|accounting|management|marketing"),
    ("Education", "Education", ["Education"], r"education|teaching|learning|curriculum|pedagogy"),
)
_DOI = re.compile(r"10\.\d{4,9}/[^\s<>\"']{1,240}", re.I)
_CROSSREF_SEARCH_LOCK = Lock()
_CROSSREF_SEARCH_CACHE = {}
_CROSSREF_SEARCH_LAST_REQUEST = 0.0


def _crossref_request_locked(params, timeout):
    """Serialize all Crossref traffic and stay under its public request rate."""
    global _CROSSREF_SEARCH_LAST_REQUEST
    wait = CROSSREF_MIN_INTERVAL_SECONDS - (monotonic() - _CROSSREF_SEARCH_LAST_REQUEST)
    if wait > 0:
        sleep(wait)
    _CROSSREF_SEARCH_LAST_REQUEST = monotonic()
    try:
        response = requests.get(
            CROSSREF_ENDPOINT,
            params=params,
            timeout=timeout,
            allow_redirects=False,
            headers={"User-Agent": "CareerCompassAI/1.0 (learning discovery)"},
        )
    except requests.RequestException:
        raise LearningSourceError("unavailable", "Crossref metadata search could not be completed.") from None
    return response


def _crossref_date(item):
    published = item.get("published") or item.get("published-print") or item.get("published-online") or {}
    parts = published.get("date-parts") if isinstance(published, dict) else None
    if not isinstance(parts, list) or not parts or not isinstance(parts[0], list) or not parts[0]:
        return None
    try:
        year, month, day = (parts[0] + [1, 1])[:3]
        return datetime(int(year), int(month), int(day), tzinfo=timezone.utc).isoformat()
    except (TypeError, ValueError, OverflowError):
        return None


def _crossref_article(item, discovered_at, *, allow_general=False):
    doi = item.get("DOI")
    if not isinstance(doi, str) or not _DOI.fullmatch(doi.strip()):
        return None
    doi = doi.strip()
    titles = item.get("title")
    title = " ".join(unescape(titles[0]).split())[:255] if isinstance(titles, list) and titles and isinstance(titles[0], str) else ""
    url = f"https://doi.org/{quote(doi, safe='/')}"
    if not title:
        return None
    subjects = item.get("subject") if isinstance(item.get("subject"), list) else []
    searchable = " ".join([title, *(value for value in subjects if isinstance(value, str))])
    match = next((entry for entry in _CROSSREF_TOPICS if re.search(rf"\b(?:{entry[3]})\b", searchable, re.I)), None)
    if not match and not allow_general:
        return None
    published_at = _crossref_date(item)
    provider = "Crossref"
    return {
        "id": f"crossref-{sha256(doi.casefold().encode()).hexdigest()[:24]}",
        "source_url": url,
        "title": title,
        "description": "Scholarly work indexed by Crossref. Full-text access, cost, and reuse terms depend on the publisher.",
        "provider": provider,
        "doi": doi,
        "publisher": " ".join(item.get("publisher", "").split())[:180] or None
        if isinstance(item.get("publisher"), str) else None,
        "provider_published_at": published_at,
        "format": "article",
        "category": match[1] if match else "Research and Academia",
        "skills": [match[0]] if match else [next((value[:80] for value in subjects if isinstance(value, str)), "Research")],
        "career_fields": match[2] if match else ["Research"],
        "academic_levels": ["undergraduate", "postgraduate"],
        "language": None,
        "is_free": None,
        "lessons": [{"id": "article", "title": title, "source_url": url}],
        "discovered_at": discovered_at,
    }


def search_crossref_articles(query, *, mailto=None):
    """Search current scholarly metadata without retaining it in the student catalog."""
    query = " ".join(query.split()) if isinstance(query, str) else ""
    if len(query) < 3 or len(query) > 120:
        raise ValueError("Enter a search of 3 to 120 characters.")
    email = (mailto or "").strip()
    if email and (len(email) > 254 or not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email)):
        raise ValueError("CROSSREF_MAILTO must be a valid contact email address.")
    key = (query.casefold(), email.casefold())
    with _CROSSREF_SEARCH_LOCK:
        cached = _CROSSREF_SEARCH_CACHE.get(key)
        if cached and cached[0] > monotonic():
            return cached[1]
        params = {
            "query.bibliographic": query,
            "filter": "type:journal-article,from-pub-date:2020-01-01",
            "select": "DOI,title,published,published-print,published-online,publisher,subject,type",
            "rows": LIVE_SEARCH_RESULT_LIMIT,
        }
        if email:
            params["mailto"] = email
        try:
            response = _crossref_request_locked(params, (3, 8))
            if response.status_code != 200:
                raise LearningSourceError("unavailable", "Crossref is temporarily unavailable for live search.")
            payload = response.json()
        except LearningSourceError:
            raise
        except (requests.RequestException, ValueError):
            raise LearningSourceError("unavailable", "Crossref could not complete this live search.") from None
        message = payload.get("message") if isinstance(payload, dict) else None
        works = message.get("items") if isinstance(message, dict) else None
        if not isinstance(works, list):
            raise LearningSourceError("unavailable", "Crossref returned an invalid search response.")
        discovered_at = datetime.now(timezone.utc).isoformat()
        articles, seen = [], set()
        for work in works[:LIVE_SEARCH_RESULT_LIMIT]:
            if not isinstance(work, dict):
                continue
            article = _crossref_article(work, discovered_at, allow_general=True)
            if article and article["id"] not in seen:
                seen.add(article["id"])
                articles.append(article)
        result = articles
        _CROSSREF_SEARCH_CACHE[key] = (monotonic() + LIVE_SEARCH_CACHE_SECONDS, result)
        while len(_CROSSREF_SEARCH_CACHE) > 128:
            _CROSSREF_SEARCH_CACHE.pop(next(iter(_CROSSREF_SEARCH_CACHE)))
        return result


def fetch_crossref_articles(*, mailto=None):
    """Fetch bounded scholarly metadata. Results remain drafts for admin review."""
    email = (mailto or "").strip()
    if email and (len(email) > 254 or not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email)):
        raise ValueError("CROSSREF_MAILTO must be a valid contact email address.")
    discovered_at = datetime.now(timezone.utc).isoformat()
    articles, seen = [], set()
    for topic in CROSSREF_QUERIES:
        params = {
            "query.bibliographic": topic,
            "filter": "type:journal-article,from-pub-date:2020-01-01",
            "select": "DOI,title,published,published-print,published-online,publisher,subject,type",
            "rows": CROSSREF_RESULT_LIMIT,
        }
        if email:
            params["mailto"] = email
        try:
            with _CROSSREF_SEARCH_LOCK:
                response = _crossref_request_locked(params, (3, 10))
            if response.status_code != 200:
                raise LearningSourceError("unavailable", f"Crossref metadata search returned HTTP {response.status_code}.")
            payload = response.json()
        except (requests.RequestException, ValueError):
            raise LearningSourceError("unavailable", "Crossref metadata search could not be completed.") from None
        message = payload.get("message") if isinstance(payload, dict) else None
        items = message.get("items") if isinstance(message, dict) else None
        if not isinstance(items, list):
            raise LearningSourceError("unavailable", "Crossref returned an invalid metadata response.")
        for item in items[:CROSSREF_RESULT_LIMIT]:
            if not isinstance(item, dict):
                continue
            article = _crossref_article(item, discovered_at)
            if article and article["id"] not in seen:
                seen.add(article["id"])
                articles.append(article)
    return len(CROSSREF_QUERIES) * CROSSREF_RESULT_LIMIT, articles
