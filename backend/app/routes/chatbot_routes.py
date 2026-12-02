import json
import logging
import os
from types import SimpleNamespace
from uuid import UUID

from anyio import from_thread
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.user_model import User
from app.models.profile_model import StudentProfile
from app.models.career_model import Career
from app.models.recommendation_model import Recommendation
from app.models.roadmap_model import RoadmapStage
from app.models.resource_model import LearningResource
from app.models.saved_career_model import SavedCareer
from app.models.chat_model import ChatMessage
from app.schemas.chatbot_schema import ChatbotRequest
from app.services.bedrock_career_service import ask_bedrock_career
from app.services.casual_chat_service import answer_casual_chat
from app.services.career_knowledge_base import answer_from_knowledge_base
from app.services.chatbot_analysis_service import answer_profile_analysis
from app.services.chat_intent_service import predict_chat_signal
from app.services.chatbot_service import (
    CHATBOT_PROVIDER,
    ChatbotReply,
    ChatbotServiceError,
    answer_learning_resources,
    answer_from_saved_guidance,
    build_chatbot_context,
    ask_career_chatbot,
    learning_resource_format,
)
from app.services.career_ranker import rank_recommendations, ranker_configured
from app.services.chatbot_knowledge_service import (
    empty_evidence, evidence_only_answer, knowledge_topic, retrieve_chat_evidence,
)
from app.services.general_chat_service import answer_general_question
from app.services.local_chat_service import (
    LocalChatError, ask_local_chatbot, ask_local_general_chatbot, local_chat_pilot_available, reply_language,
)
from app.services.matchmesh_chat_service import render_matchmesh_focus, retrieve_matchmesh_chat
from app.services.resource_service import find_missing_skills
from app.services.student_updates_service import UpdateAudience, academic_fields, education_stage, load_audience
from app.services.video_learning_service import recommend_video_courses
from app.utils.auth_dependency import get_current_firebase_user

router = APIRouter(
    prefix="/chatbot",
    tags=["AI Chatbot"]
)
logger = logging.getLogger(__name__)


def get_current_db_user(firebase_user, db: Session):
    firebase_uid = firebase_user.get("uid")

    user = db.query(User).filter(User.firebase_uid == firebase_uid).first()

    if not user:
        raise HTTPException(
            status_code=404,
            detail="User not found. Please login first."
        )

    return user


def active_career(db, career_id):
    return (
        db.query(Career)
        .filter(Career.career_id == career_id, Career.status.is_(True))
        .first()
    )


def save_chat_reply(db, user_id, question, reply, evidence=None):
    message = ChatMessage(user_id=user_id, question=question, response=str(reply))
    db.add(message)
    db.commit()
    db.refresh(message)

    result = {
        "message_id": str(message.message_id),
        "question": message.question,
        "response": message.response,
    }
    if mode := getattr(reply, "mode", None):
        result["reply_mode"] = mode
    if evidence:
        result["sources"] = evidence["items"]
        result["source_status"] = evidence["status"]
        result["sources_checked_at"] = evidence["checked_at"]
        result["source_topic"] = evidence.get("topic")
    return result


def answer_matchmesh_chat(question, match):
    options = match.context["career_options"]
    if match.context["career_task"]["status"] == "ready" and options:
        try:
            if answer := ask_bedrock_career(match):
                return ChatbotReply(answer, "bedrock_career_llm")
            context = {
                "career_task": match.context["career_task"],
                "profile": match.context["profile"],
                "career_options": [
                    {"id": option["id"], "title": option["title"], "route_type": option["route_type"]}
                    for option in options
                ],
            }
            focus = ask_local_chatbot(question, json.dumps(context, ensure_ascii=False))
            answer = render_matchmesh_focus(match, focus)
            return ChatbotReply(answer, "career_llm")
        except LocalChatError:
            pass
        except Exception as exc:
            logger.warning("Local career generation failed (%s).", type(exc).__name__)
    return ChatbotReply(match.fallback, "career_guidance")


@router.post("/ask")
def ask_chatbot(
    request: ChatbotRequest,
    firebase_user=Depends(get_current_firebase_user),
    db: Session = Depends(get_db)
):
    question = request.message.strip()
    if not question:
        raise HTTPException(
            status_code=400,
            detail="Message is required."
        )

    user = get_current_db_user(firebase_user, db)
    user_id = user.user_id

    selected_career = None
    if request.career_id:
        try:
            career_uuid = UUID(request.career_id)
        except ValueError:
            raise HTTPException(status_code=400, detail="Invalid career_id format.") from None
        selected_career = active_career(db, career_uuid)
        if selected_career is None:
            raise HTTPException(status_code=404, detail="Selected career not found.")

    casual = answer_casual_chat(question)
    if casual is not None:
        return save_chat_reply(db, user_id, question, ChatbotReply(casual, "casual_chat"))
    if reference := answer_from_knowledge_base(question):
        reply, evidence = reference
        return save_chat_reply(db, user_id, question, ChatbotReply(reply, "knowledge_base"), evidence)
    if (general := answer_general_question(question)) is not None:
        return save_chat_reply(db, user_id, question, ChatbotReply(general, "general_guidance"))


    profile = (
        db.query(StudentProfile)
        .filter(StudentProfile.user_id == user.user_id)
        .first()
    )

    local_chat = CHATBOT_PROVIDER == "local"
    use_local_general = local_chat or bool(os.getenv("LOCAL_CHAT_MODEL_PATH", "").strip())
    pilot_requested = request.mode == "pilot"
    pilot_available = pilot_requested and local_chat_pilot_available()
    live_enabled = os.getenv("CHATBOT_LIVE_KNOWLEDGE", "").strip().lower() in {"true", "1"}
    topic = knowledge_topic(question) if use_local_general or live_enabled or pilot_available else None
    if topic:
        stage = education_stage(profile.academic_level) if profile is not None else "exploring"
        audience = load_audience(db, user_id) if live_enabled and profile is not None else None
        if audience and request.career_id and selected_career:
            audience = UpdateAudience(
                audience.stage, audience.country, tuple(academic_fields(selected_career.field)), selected_career.title,
            )
        db.rollback()
        evidence = (
            from_thread.run(retrieve_chat_evidence, topic, audience) if audience else
            empty_evidence(topic, stage, "offline" if profile is not None else "profile_needed")
        )
        reply = ChatbotReply(evidence_only_answer(evidence, question), "official_sources")
        return save_chat_reply(db, user_id, question, reply, evidence)

    recent = (
        db.query(ChatMessage)
        .filter(ChatMessage.user_id == user_id)
        .order_by(ChatMessage.created_at.desc())
        .limit(3)
        .all()
    )
    chat_history = list(reversed(recent))
    signal = predict_chat_signal(question)
    resource_tab = learning_resource_format(question, signal.intent)
    match = retrieve_matchmesh_chat(
        question, profile, history=chat_history, intent_hint=signal.intent, learned_language=signal.language,
    )
    if match and (resource_tab is None or match.context["career_task"]["intent"] == "compare"):
        db.rollback()
        return save_chat_reply(db, user_id, question, answer_matchmesh_chat(question, match), match.evidence)

    recommendation_query = (
        db.query(Recommendation)
        .filter(Recommendation.user_id == user.user_id)
        .order_by(Recommendation.match_score.desc())
    )
    if local_chat and ranker_configured() and profile is not None:
        ranked, _ = rank_recommendations(profile, recommendation_query.all())
        recommendations = ranked[:3]
    else:
        recommendations = recommendation_query.limit(3).all()

    roadmap_stages = []
    learning_resources = []
    video_courses = []

    if selected_career is None and profile is not None:
        career_uuid = profile.selected_career_id
        if career_uuid is None and recommendations:
            career_uuid = recommendations[0].career_id
        if career_uuid is not None:
            selected_career = active_career(db, career_uuid)

    if selected_career:
        roadmap_stages = (
            db.query(RoadmapStage)
            .filter(
                RoadmapStage.career_id == selected_career.career_id,
                RoadmapStage.status == True
            )
            .order_by(RoadmapStage.stage_order.asc())
            .all()
        )

        missing_skills = []

        if profile:
            missing_skills = find_missing_skills(
                student_skills=profile.skills,
                required_skills=selected_career.required_skills
            )

        resource_query = (
            db.query(LearningResource)
            .filter(
                LearningResource.status == True,
                LearningResource.is_free == True
            )
        )

        if missing_skills:
            resource_query = resource_query.filter(func.lower(LearningResource.skill).in_(missing_skills))
        else:
            resource_query = resource_query.filter(LearningResource.career_field == selected_career.field)
        learning_resources = resource_query.order_by(LearningResource.title).limit(5).all()

        videos = recommend_video_courses(
            db, selected_career.title, selected_career.field,
            selected_career.required_skills or [], missing_skills, live=False,
        )
        video_courses = [SimpleNamespace(**video) for video in videos[:3]]

    saved_careers = (
        db.query(SavedCareer)
        .filter(SavedCareer.user_id == user.user_id)
        .all()
    )

    context = build_chatbot_context(
        user=user,
        profile=profile,
        recommendations=recommendations,
        selected_career=selected_career,
        roadmap_stages=roadmap_stages,
        learning_resources=learning_resources,
        video_courses=video_courses,
        saved_careers=saved_careers,
        chat_history=chat_history,
    )

    previous_turn = {"question": recent[0].question, "response": recent[0].response} if recent else None
    # Return the read connection before any publisher or model request.
    db.rollback()

    if resource_tab:
        reply, evidence = answer_learning_resources(question, resource_tab, reply_language(question, signal.language), context)
        return save_chat_reply(db, user_id, question, reply, evidence)

    try:
        if (analysis := answer_profile_analysis(question, context)) is not None:
            ai_response = ChatbotReply(analysis, "profile_analysis")
        elif pilot_requested:
            if not pilot_available or len(question) > 1600:
                raise LocalChatError("The conversation pilot is unavailable for this request.")
            answer = ask_local_chatbot(request.message, context)
            ai_response = ChatbotReply(answer, "conversation_pilot")
        else:
            ai_response = answer_from_saved_guidance(question, context)
            if ai_response is None and use_local_general:
                answer = ask_local_general_chatbot(question, previous_turn=previous_turn, language=signal.language)
                ai_response = ChatbotReply(answer, "local_llm")
            elif ai_response is None:
                ai_response = ask_career_chatbot(user_message=question, context=context)
    except (ChatbotServiceError, LocalChatError):
        ai_response = answer_from_saved_guidance(question, context, fallback=True, learned_language=signal.language)

    return save_chat_reply(db, user_id, question, ai_response)


@router.get("/history")
def get_chat_history(
    firebase_user=Depends(get_current_firebase_user),
    db: Session = Depends(get_db)
):
    user = get_current_db_user(firebase_user, db)

    messages = (
        db.query(ChatMessage)
        .filter(ChatMessage.user_id == user.user_id)
        .order_by(ChatMessage.created_at.asc())
        .all()
    )

    return {
        "pilot_available": local_chat_pilot_available(),
        "history": [
            {
                "message_id": str(message.message_id),
                "question": message.question,
                "response": message.response,
                "created_at": message.created_at,
            }
            for message in messages
        ]
    }
