"""Retrieve stage-scoped MatchMesh facts for conversational career guidance."""

from collections.abc import Mapping
from dataclasses import dataclass
from functools import lru_cache
import re
import unicodedata

from app.services import marketplace_matching_service as marketplace
from app.services.education_stage_service import education_stage
from app.services.local_chat_service import CAREER_FOCUSES, LocalChatError, reply_language


_COMPARE = re.compile(r"\b(?:compare|comparisons?|difference between|versus|vs|muqabla|farq)\b|موازنہ|مقابلہ|فرق")
_OPTIONS = re.compile(r"\b(?:career\w*|pathway\w*|study options?|my options?|my matches|recommendation\w*|top (?:two|2|three|3)|program\w*|degree\w*)\b|کیریئر|شعبہ|پڑھائی")
_RECOMMEND = re.compile(
    r"\b(?:recommend\w*|suggest\w*|best|which|whats?|options?|choose|suits?|right for|fits?|kons[ai]|kauns[ai]|behtar|batao|kya|kia)\b"
    r"|کون سا|کون سی|کیا|بہتر|سفارش"
)
_AFTER_STAGE = re.compile(
    r"\b(?:after|following) (?:my )?(?:matric\w*|high school|grade (?:10|12)|class (?:10|12)|intermediate|f ?sc|ics|icom|hssc|dae|diploma|bachelor\w*)\b"
    r"|\b(?:matric|intermediate|f ?sc|ics|icom|hssc|diploma|dae) ke baad\b|میٹرک کے بعد"
)
_DETAIL = re.compile(
    r"\b(?:explain|tell me (?:more )?about|what about|how about|what (?:is|are)|how does|how (?:do|can|should) i (?:start|pursue|choose|study|become)|roadmap|"
    r"next steps?|subjects?|why|requirements?|better|should i|can i|kya hai|kaise|ky[uo]n)\b|کیا ہے|کیوں|کیسے"
)
_NAMED_TARGET = re.compile(
    r"\b(?:(?:how (?:do|can|should) i|how to|can i|should i) (?:become|pursue|study)|pathway to become|roadmap (?:for|to become))"
    r" (?:an? |the )?(?P<goal>.+)"
)
_FIRST_STEP = re.compile(r"(?:what should i do first|what is the first step|where should i start|how (?:do|can) i start)")
_STUDY_CHOICE = re.compile(r"(?:what should i study(?: next)?|help me choose what to study|which field should i choose)")
_CONTEXTUAL_COMPARE = re.compile(r"(?:(?:can you |please )?compare (?:them|those|both|these|the two)|which of (?:those|these) is better)")
_FOLLOW_UP = re.compile(
    r"(?:and )?(?:(?:why|what about|explain|tell me more about|ky[uo]n) (?:(?:the |my )?(first|second|third|pehl[aei]|doosr[aei]|teesr[aei])(?: (?:one|option|path))?)"
    rf"|(?:tell me more|why that one|why this option|{_FIRST_STEP.pattern}|aur batao))"
)
_LIVE = re.compile(r"\b(?:deadlines?|scholarships?|admissions? (?:open|dates?|deadline)|apply (?:today|this week|this month)|current vacancies|latest news)\b|آخری تاریخ|وظیفہ")
_ROMAN = re.compile(r"\b(?:ke baad|farq|muqabla|ky[uo]n|pehl[aei]|doosr[aei]|behtar|kauns[ai]|kons[ai])\b")
_LEARNED_INTENTS = {"career_suggest": "suggest", "career_compare": "compare", "career_detail": "detail"}
_WRITING_TASK = re.compile(
    r"\b(?:name|title|outline|draft|summary)\b.*\b(?:project|presentation|assignment|essay)\b"
)

_ALIASES = {
    "ics": "school-ics-pk", "intermediate in computer science": "school-ics-pk",
    "icom": "school-icom-pk", "i com": "school-icom-pk", "intermediate in commerce": "school-icom-pk",
    "dae": "school-dae-exploration", "diploma of associate engineering": "school-dae-exploration",
    "fsc pre engineering": "school-fsc-pre-engineering-pk", "f sc pre engineering": "school-fsc-pre-engineering-pk",
    "pre engineering": "school-fsc-pre-engineering-pk", "pre medical": "school-fsc-pre-medical-pk",
    "fsc pre medical": "school-fsc-pre-medical-pk", "f sc pre medical": "school-fsc-pre-medical-pk",
    "fa humanities": "school-fa-humanities-pk", "fa fine arts": "school-fa-fine-arts-pk",
    "inter tech": "school-inter-tech-pk",
}

_COPY = {
    "en": {
        "need_profile": "What are you studying now, and in which country? Add that and your favorite subjects in Profile Setup so I can find suitable routes.",
        "unavailable": "I can look up study routes, but personalized ranking is unavailable right now. Which subjects or fields would you like to explore?",
        "low_evidence": "I need a little more detail to recommend a route. Which subject or activity would you most like to keep doing?",
        "unconfirmed": "I couldn't find the requested option in the catalog for your current stage and country. Which study route or career area would you like to explore?",
        "related": "Here are related starting points at your education stage. Check the requirements for the longer-term path separately.",
        "stage_conflict": "The stage in your question differs from your saved education stage. Tell me which stage you mean so I can suggest the right options.",
        "partial_compare": "I found one of those paths for your current stage. Which other option would you like to compare it with?",
        "clarify": "Which path do you mean? Tell me its name or ask me to compare your top matches.",
        "suggest": "These options have supporting evidence in your profile.",
        "compare": "Here's how those paths compare for your current stage.",
        "detail": "Here's what the catalog supports for this path.",
        "match": "Your profile connects with {topics}.",
        "consideration": "Check this before deciding. {text}",
        "next": "A practical first step is to {text}.",
    },
    "ur-Latn": {
        "need_profile": "Aap abhi kya parh rahe hain aur kis mulk mein? Profile Setup mein ye maloomat aur apne pasandeeda subjects darj karein.",
        "unavailable": "Main study routes dekh sakta hoon, lekin abhi personal ranking available nahi hai. Aap kis subject ya field ko explore karna chahte hain?",
        "low_evidence": "Behtar raasta batane ke liye thori aur maloomat chahiye. Aap ko kaunsa subject ya kaam sab se zyada pasand hai?",
        "unconfirmed": "Aap ki maujooda taleemi satah aur mulk ke liye yeh option catalog mein nahi mila. Aap kis study route ya field ko explore karna chahte hain?",
        "related": "Aap ki maujooda taleemi satah se milte julte shuruati raaste yeh hain. Aage ki taleem ki sharaait alag se check karein.",
        "stage_conflict": "Aap ke sawal aur saved profile mein taleemi satah alag hai. Batayein kis satah ke options dekhne hain.",
        "partial_compare": "Aap ki taleemi satah ke liye in mein se ek raasta mila. Kis doosre option ke saath iska muqabla karein?",
        "clarify": "Aap kis raaste ki baat kar rahe hain? Naam batayein ya apne top matches ka muqabla poochhein.",
        "suggest": "Aap ki profile ke mutabiq yeh options dekhne ke qabil hain.",
        "compare": "Aap ki maujooda taleemi satah ke liye in raaston ka muqabla yeh hai.",
        "detail": "Is raaste ke baare mein catalog ki maloomat yeh hai.",
        "match": "Aap ki profile mein {topics} se mutalliq maloomat hai.",
        "consideration": "Faisla karne se pehle yeh check karein. {text}",
        "next": "Pehla qadam. {text}",
    },
    "ur": {
        "need_profile": "آپ کیا پڑھ رہے ہیں اور کس ملک میں؟ پروفائل میں یہ معلومات اور اپنے پسندیدہ مضامین درج کریں تاکہ مناسب راستے تلاش کر سکوں۔",
        "unavailable": "میں تعلیمی راستے دیکھ سکتا ہوں، مگر ذاتی درجہ بندی فی الحال دستیاب نہیں۔ آپ کس مضمون یا شعبے میں دلچسپی رکھتے ہیں؟",
        "low_evidence": "مناسب راستہ بتانے کے لیے تھوڑی مزید معلومات چاہیے۔ آپ کون سا مضمون یا سرگرمی جاری رکھنا چاہتے ہیں؟",
        "unconfirmed": "آپ کی موجودہ تعلیمی سطح اور ملک کے لیے یہ انتخاب فہرست میں نہیں ملا۔ آپ کس تعلیمی راستے یا شعبے میں دلچسپی رکھتے ہیں؟",
        "related": "آپ کی موجودہ تعلیمی سطح سے متعلق ابتدائی راستے یہ ہیں۔ آئندہ تعلیم کے تقاضے الگ سے دیکھیں۔",
        "stage_conflict": "آپ کے سوال اور محفوظ پروفائل کی تعلیمی سطح الگ ہے۔ بتائیں کہ کس سطح کے انتخاب دیکھنے ہیں۔",
        "partial_compare": "آپ کی تعلیمی سطح کے لیے ان میں سے ایک راستہ ملا۔ کس دوسرے راستے سے اس کا موازنہ کریں؟",
        "clarify": "آپ کس راستے کی بات کر رہے ہیں؟ نام بتائیں یا اپنے بہتر انتخاب کا موازنہ پوچھیں۔",
        "suggest": "آپ کی پروفائل کے مطابق یہ راستے دیکھنے کے قابل ہیں۔",
        "compare": "آپ کی موجودہ تعلیمی سطح کے لیے ان راستوں کا موازنہ یہ ہے۔",
        "detail": "اس راستے کے بارے میں دستیاب معلومات یہ ہیں۔",
        "match": "آپ کی پروفائل میں {topics} سے متعلق معلومات ہے۔",
        "consideration": "فیصلہ کرنے سے پہلے یہ دیکھیں۔ {text}",
        "next": "پہلا قدم۔ {text}",
    },
}


@dataclass(frozen=True)
class MatchMeshChat:
    context: dict
    fallback: str
    evidence: dict
    language: str


def _value(record, key):
    return record.get(key) if isinstance(record, Mapping) else getattr(record, key, None)


def _normalize(text):
    value = unicodedata.normalize("NFKC", str(text or "")).casefold()
    return " ".join(re.findall(r"[^\W_]+", value))


@lru_cache(maxsize=1)
def _mentions_pattern():
    # Titles from other stages are recognized only to report that the user's
    # scoped catalog cannot support a requested option. No facts are retrieved
    # from those rows.
    _, candidates, _, _ = marketplace._index()
    aliases = {_normalize(item.row["title"]): item.row["id"] for item in candidates}
    aliases.update(_ALIASES)
    pattern = re.compile(r"(?<!\w)(?:" + "|".join(map(re.escape, sorted(aliases, key=len, reverse=True))) + r")(?!\w)")
    return pattern, aliases


def _mentioned_ids(text):
    pattern, aliases = _mentions_pattern()
    return list(dict.fromkeys(aliases[match.group()] for match in pattern.finditer(_normalize(text))))


def _intent(question, named, follow, has_prior_path):
    is_career = _OPTIONS.search(question)
    if _LIVE.search(question):
        return None
    if _COMPARE.search(question) and (named or is_career or has_prior_path):
        return "compare"
    if len(named) > 1 and _RECOMMEND.search(question):
        return "compare"
    if follow and has_prior_path:
        return "detail"
    if named and (_DETAIL.search(question) or _RECOMMEND.search(question) or len(question.split()) <= 5):
        return "detail"
    if _FIRST_STEP.fullmatch(question) or _STUDY_CHOICE.fullmatch(question):
        return "suggest"
    if _NAMED_TARGET.search(_AFTER_STAGE.sub("", question).strip()):
        return "detail"
    if (_AFTER_STAGE.search(question) or is_career) and _RECOMMEND.search(question):
        return "suggest"
    return None


def _safe_topic(text):
    # Profile tags can contain free-form account data. Keep only short plain
    # catalog match topics in a fallback reply or separate model evidence.
    value = re.sub(r"https?://\S+", "", str(text or ""), flags=re.I)
    return " ".join(re.sub(r"[^\w\s&+./-]", "", value).split())[:70]


def _facts(row):
    source = row.get("source") or {}
    evidence = row.get("evidence", [])
    topics = list(dict.fromkeys(_safe_topic(item.get("matched_term")) for item in evidence if item.get("type") != "related"))
    topics = [topic for topic in topics if topic][:2]
    return {
        "id": row["id"], "title": row["title"], "route_type": row.get("route_type"),
        "match_score": row.get("match_score"), "matched_topics": topics,
        "why": f"The saved profile has related catalog topics including {', '.join(topics)}." if topics else None,
        "description": row.get("description"), "education_requirement": row.get("education_requirement"),
        "next_steps": row.get("next_steps", [])[:2], "considerations": row.get("considerations", [])[:1],
        "url": source.get("url"), "source": source.get("label"), "scope": source.get("scope"),
    }


def _model_facts(option):
    # Keep several option records within the local CLI's context budget. The
    # browser receives complete evidence separately.
    return {
        "id": option["id"], "title": option["title"], "route_type": option["route_type"],
        "description": (option["description"] or "")[:220],
        "matched_topics": option["matched_topics"], "match_score": option["match_score"],
        "education_requirement": option["education_requirement"],
        "next_steps": option["next_steps"][:1], "considerations": option["considerations"],
        "url": option["url"],
    }


def _format_reply(options, intent, status, copy, focus=None):
    intro = copy[status] if status in copy else copy[intent]
    details = [intro]
    for option in options:
        facts = [f"**{option['title']}**"]
        if option["matched_topics"]:
            facts.append(copy["match"].format(topics=", ".join(option["matched_topics"])))
        if option["description"] and (intent != "suggest" or not option["matched_topics"]):
            facts.append(option["description"])
        if (focus == "requirements" or (focus is None and intent != "suggest")) and option["education_requirement"]:
            facts.append(option["education_requirement"])
        if intent == "compare" and focus in {None, "requirements"} and option["considerations"]:
            facts.append(copy["consideration"].format(text=option["considerations"][0]))
        if option["next_steps"]:
            step = option["next_steps"][0].rstrip(".")
            if copy is _COPY["en"]:
                # Preserve programme initials when attaching an imperative.
                step = step[0].lower() + step[1:] if len(step) > 1 and step[1].islower() else step
            facts.append(copy["next"].format(text=step))
        details.append(" ".join(facts))
    return "\n\n".join(details)


def render_matchmesh_focus(match, focus):
    """Compose the reply from retrieved facts using the model's bounded choice."""
    if focus not in CAREER_FOCUSES:
        raise LocalChatError("The local model returned an unknown career focus.")
    task = match.context["career_task"]
    return _format_reply(match.evidence["items"], task["intent"], task["status"], _COPY[match.language], focus)


def retrieve_matchmesh_chat(question, profile, *, history=(), intent_hint=None, learned_language=None):
    """Return safe options and an offline answer for a career-guidance turn.

    History is chronological. A short follow-up may reference options actually
    named in the most recent answer, but today's scope is always reapplied.
    """
    text = _normalize(question)
    if not text or _LIVE.search(text):
        return None
    follow = _FOLLOW_UP.fullmatch(text)
    context_compare = _CONTEXTUAL_COMPARE.fullmatch(text)
    learned_intent = _LEARNED_INTENTS.get(intent_hint)
    last = history[-1] if history and (follow or context_compare or learned_intent == "compare") else None
    previous_question = _normalize(_value(last, "question"))
    previous_ids = _mentioned_ids(_value(last, "response")) if previous_question else []
    named = _mentioned_ids(_AFTER_STAGE.sub("", text))
    has_prior_path = bool(previous_ids) and bool(
        _OPTIONS.search(previous_question) or _AFTER_STAGE.search(previous_question) or _mentioned_ids(previous_question)
        or _FIRST_STEP.fullmatch(previous_question) or _FOLLOW_UP.fullmatch(previous_question)
    )
    parsed_intent = "compare" if context_compare and has_prior_path else _intent(text, named, follow, has_prior_path)
    if parsed_intent is None and _WRITING_TASK.search(text):
        return None
    intent = parsed_intent or learned_intent
    if intent is None:
        return None

    language = reply_language(question, learned_language)
    if language == "en" and _ROMAN.search(text) and not re.search(r"\bin english\b", text):
        language = "ur-Latn"
    copy = _COPY[language]
    stage = education_stage(_value(profile, "academic_level"))
    stage_mention = _AFTER_STAGE.search(text)
    asked_stage = education_stage(stage_mention.group().replace("f sc", "fsc")) if stage_mention else stage
    if stage_mention and "میٹرک" in stage_mention.group():
        asked_stage = "school"
    status = "ready"
    selected = []
    country = None
    if stage == "exploring":
        status = "need_profile"
    elif asked_stage not in {"exploring", stage}:
        status = "stage_conflict"
    elif (context_compare or (parsed_intent is None and intent == "compare" and not named)) and has_prior_path:
        named = previous_ids[:2]
    elif follow and has_prior_path:
        ordinal = follow.group(1) or "first"
        position = 2 if ordinal.startswith(("third", "teesr")) else 1 if ordinal.startswith(("second", "doosr")) else 0
        named = previous_ids[position:position + 1]
        if not named:
            status = "clarify"
    if stage != "exploring" and status == "ready":
        ranked = marketplace.analyze_marketplace(profile, limit=36)
        country = ranked["country"]
        by_id = {row["id"]: row for row in ranked["results"]}
        if named:
            scoped = marketplace.analyze_marketplace(profile, mode="browse", limit=ranked["eligible_count"])
            scoped_rows = {row["id"]: row for row in scoped["results"]}
            selected = [by_id.get(option_id) or scoped_rows[option_id] for option_id in named if option_id in scoped_rows][:3]
            if not selected:
                status = "unconfirmed"
            elif intent == "compare" and len(selected) < 2:
                status = "partial_compare"
        elif intent == "detail":
            goal = _NAMED_TARGET.search(_AFTER_STAGE.sub("", text).strip())
            if goal:
                search = marketplace.analyze_marketplace(profile, query=goal.group("goal")[:160], limit=2)
                selected = search["results"]
            status = "related" if selected else "unconfirmed" if parsed_intent else "clarify"
        elif ranked["method"]["status"] == "unavailable":
            status = "unavailable"
        elif not ranked["results"]:
            status = "low_evidence"
        elif intent == "compare" and not re.search(r"\b(?:top|my matches|my recommendations|my options|my careers)\b", text):
            status = "clarify"
        else:
            count = 2 if intent == "compare" else 1 if _FIRST_STEP.fullmatch(text) else 3
            selected = ranked["results"][:count]
            if intent == "compare" and len(selected) < 2:
                status = "partial_compare"

    options = [_facts(row) for row in selected]
    recent_chat = []
    if has_prior_path and (follow or context_compare):
        recent_chat.append({"question": str(_value(last, "question"))[:240], "response": str(_value(last, "response"))[:400]})
    return MatchMeshChat(
        context={"profile": {"education_stage": stage, "country": country},
                 "career_task": {"intent": intent, "status": status},
                 "career_options": [_model_facts(option) for option in options], "recent_chat": recent_chat},
        fallback=_format_reply(options, intent, status, copy),
        evidence={"topic": "career_recommendations", "status": "catalog" if options else status,
                  "checked_at": None, "items": options},
        language=language,
    )
