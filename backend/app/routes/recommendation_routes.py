from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as postgres_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import Session, contains_eager

from app.database import get_db
from app.models.user_model import User
from app.models.profile_model import StudentProfile
from app.models.career_model import Career
from app.models.recommendation_model import Recommendation, RecommendationFeedback
from app.models.saved_career_model import SavedCareer
from app.schemas.recommendation_schema import CareerAssessmentRequest, RecommendationFeedbackRequest
from app.services.career_assessment_service import assessment_state, assessed_focus, record_assessment_answer
from app.services.career_ranker import personalize_recommendations, rank_recommendations, ranker_configured
from app.services.pathway_plan_service import build_pathway_recommendations
from app.services.recommendation_profile import STRATEGY_VERSION, career_domain_allowed, normalize_student
from app.services.recommendation_service import generate_recommendation_analysis
from app.services.student_updates_service import record_student_update
from app.utils.auth_dependency import get_current_firebase_user

router = APIRouter(
    prefix="/recommendations",
    tags=["Recommendations"]
)

Ranking = Literal["rules", "model", "personalized"]


def get_current_db_user(firebase_user, db: Session):
    firebase_uid = firebase_user.get("uid")

    user = db.query(User).filter(User.firebase_uid == firebase_uid).first()

    if not user:
        raise HTTPException(
            status_code=404,
            detail="User not found. Please login first."
        )

    return user


def recommendation_to_dict(recommendation: Recommendation):
    career = recommendation.career

    return {
        "recommendation_id": str(recommendation.recommendation_id),
        "career_id": str(career.career_id),

        "title": career.title,
        "field": career.field,
        "overview": career.overview,
        "required_education": career.required_education,
        "required_skills": career.required_skills or [],
        "required_subjects": career.required_subjects or [],
        "future_scope": career.future_scope,
        "difficulty_level": career.difficulty_level,

        "match_score": float(recommendation.match_score),
        "confidence_level": recommendation.confidence_level,
        "eligibility_status": recommendation.eligibility_status,

        "matched_interests": recommendation.matched_interests or [],
        "matched_skills": recommendation.matched_skills or [],
        "matched_subjects": recommendation.matched_subjects or [],

        "missing_skills": recommendation.missing_skills or [],
        "missing_subjects": recommendation.missing_subjects or [],

        "explanation": recommendation.explanation,
        "improvement_advice": recommendation.improvement_advice,
    }


def get_saved_ranking_preferences(db, user_id):
    return (
        db.query(SavedCareer.career_id, Career.field)
        .select_from(SavedCareer)
        .join(Career, SavedCareer.career_id == Career.career_id)
        .filter(SavedCareer.user_id == user_id, Career.status.is_(True))
        .all()
    )


def get_ranking_feedback(db, user_id):
    return dict(
        db.query(RecommendationFeedback.career_id, RecommendationFeedback.feedback)
        .filter(RecommendationFeedback.user_id == user_id)
        .all()
    )


def _rule_order(recommendation):
    return -float(recommendation.match_score), str(recommendation.career_id)


def list_active_recommendations(db, user_id, profile=None):
    """Return one current recommendation per active career in rule-score order."""
    recommendations = (
        db.query(Recommendation)
        .join(Recommendation.career)
        .options(contains_eager(Recommendation.career))
        .filter(Recommendation.user_id == user_id, Career.status.is_(True))
        .order_by(Recommendation.created_at.desc().nulls_last(), Recommendation.recommendation_id.asc())
        .all()
    )
    context = normalize_student(profile) if profile is not None else None
    newest_by_career = {}
    for recommendation in recommendations:
        if context is None or career_domain_allowed(context, recommendation.career):
            newest_by_career.setdefault(recommendation.career_id, recommendation)
    return sorted(newest_by_career.values(), key=_rule_order)


def school_discovery_payload(profile):
    if profile is not None and normalize_student(profile).stage == "school":
        return {
            "recommendations": [], "ranking_source": "discovery", "model_ranking_available": False,
            "discovery_path": "/career-discovery?view=matches",
            "match_status": {"state": "study_pathways"},
        }
    return None


def career_match_status(db, profile, recommendations):
    if recommendations:
        generated = max((row.created_at for row in recommendations if row.created_at is not None), default=None)
        return {"state": "available", "generated_at": generated}
    if profile is None:
        return {"state": "profile_required"}

    missing_inputs = [
        field for field in ("favorite_subjects", "interests", "skills")
        if not any(str(value or "").strip() for value in (getattr(profile, field) or []))
    ]
    if not (profile.academic_level or "").strip():
        missing_inputs.append("academic_level")
    if profile.marks_cgpa is None:
        missing_inputs.append("marks_cgpa")
    active_career = db.scalar(select(Career.career_id).where(Career.status.is_(True)).limit(1))
    state = "awaiting_calculation" if active_career is not None else "catalog_empty"
    return {"state": state, "missing_inputs": missing_inputs}


def recommendation_context_status(db, profile):
    context = normalize_student(profile)
    status = {"clarification_suggested": True} if context.has_conflicting_interests and not assessed_focus(context) else {}
    if context.selected_career_id and context.focus_domains:
        selected = db.scalar(select(Career).where(
            Career.career_id == context.selected_career_id, Career.status.is_(True),
        ))
        status["active_career_relevant"] = selected is not None and career_domain_allowed(context, selected)
    return status


def assessment_profile(db, firebase_user, *, lock=False):
    user = get_current_db_user(firebase_user, db)
    if user.role.casefold() != "student" or user.status.casefold() != "active":
        raise HTTPException(403, "Career assessments are for active students.")
    statement = select(StudentProfile).where(StudentProfile.user_id == user.user_id)
    profile = db.scalar(statement.with_for_update() if lock else statement)
    if profile is None:
        raise HTTPException(404, "Save your student profile before starting the career assessment.")
    return profile


@router.get("/assessment")
def get_career_assessment(
    response: Response, firebase_user=Depends(get_current_firebase_user), db: Session = Depends(get_db),
):
    response.headers["Cache-Control"] = "private, no-store"
    return assessment_state(assessment_profile(db, firebase_user))


@router.put("/assessment")
def answer_career_assessment(
    request: CareerAssessmentRequest, response: Response,
    firebase_user=Depends(get_current_firebase_user), db: Session = Depends(get_db),
):
    response.headers["Cache-Control"] = "private, no-store"
    profile = assessment_profile(db, firebase_user, lock=True)
    try:
        profile.study_preference, state = record_assessment_answer(
            profile, request.question_id, request.choice, reset=request.reset,
        )
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc
    db.commit()
    return state


def ranked_payload(recommendations, profile, ranking, saved_careers=(), feedback=None):
    model_available = ranker_configured()
    feedback = feedback or {}
    ordered, source = recommendations, "rules"
    reasons = {}
    if ranking == "model" and model_available:
        ordered, source = rank_recommendations(profile, recommendations)
    elif ranking == "personalized" and (saved_careers or feedback):
        ordered, reasons = personalize_recommendations(recommendations, saved_careers, feedback)
        if reasons:
            source = "personalized"

    rows = [
        {**recommendation_to_dict(item), "feedback": feedback.get(item.career_id)}
        for item in ordered
    ]
    if source == "trained":
        for rank, row in enumerate(rows, 1):
            row["model_rank"] = rank
    elif reasons:
        for item, row in zip(ordered, rows):
            if item.career_id in reasons:
                row["personalization_reason"] = reasons[item.career_id]
    return {
        "ranking_source": source,
        "model_ranking_available": model_available,
        "eligibility_version": STRATEGY_VERSION,
        "recommendations": rows,
    }


@router.get("/pathways")
def get_student_pathways(
    response: Response,
    firebase_user=Depends(get_current_firebase_user),
    db: Session = Depends(get_db),
):
    response.headers["Cache-Control"] = "private, no-store"
    user = get_current_db_user(firebase_user, db)
    if user.role.casefold() != "student" or user.status.casefold() != "active":
        raise HTTPException(403, "Pathway recommendations are for active students.")
    profile = db.scalar(select(StudentProfile).where(StudentProfile.user_id == user.user_id))
    return build_pathway_recommendations(profile)


@router.put("/{career_id}/feedback")
def set_recommendation_feedback(
    career_id: UUID,
    request: RecommendationFeedbackRequest,
    firebase_user=Depends(get_current_firebase_user),
    db: Session = Depends(get_db),
):
    user = get_current_db_user(firebase_user, db)
    if request.feedback is None:
        db.query(RecommendationFeedback).filter(
            RecommendationFeedback.user_id == user.user_id,
            RecommendationFeedback.career_id == career_id,
        ).delete(synchronize_session=False)
    else:
        recommendation = (
            db.query(Recommendation.career_id)
            .join(Career, Recommendation.career_id == Career.career_id)
            .filter(
                Recommendation.user_id == user.user_id,
                Recommendation.career_id == career_id,
                Career.status.is_(True),
            )
            .first()
        )
        if recommendation is None:
            raise HTTPException(status_code=404, detail="Active recommendation not found.")
        insert = sqlite_insert if db.get_bind().dialect.name == "sqlite" else postgres_insert
        statement = insert(RecommendationFeedback).values(
            user_id=user.user_id, career_id=career_id, feedback=request.feedback,
        )
        db.execute(statement.on_conflict_do_update(
            index_elements=[RecommendationFeedback.user_id, RecommendationFeedback.career_id],
            set_={"feedback": statement.excluded.feedback},
        ))
    db.commit()
    return {"career_id": str(career_id), "feedback": request.feedback}


@router.post("/generate")
def generate_recommendations(
    firebase_user=Depends(get_current_firebase_user),
    db: Session = Depends(get_db),
    ranking: Ranking = "rules",
):
    user = get_current_db_user(firebase_user, db)

    profile = (
        db.query(StudentProfile)
        .filter(StudentProfile.user_id == user.user_id)
        .first()
    )

    if not profile:
        raise HTTPException(
            status_code=404,
            detail="Student profile not found. Please complete your profile first."
        )

    if discovery := school_discovery_payload(profile):
        return {"message": "Study pathways are available in Career Discovery.", "total_careers_analyzed": 0, **discovery}

    context = normalize_student(profile)
    if context.stage == "exploring" or not (context.subjects or context.interests or context.direction or context.academic_domains):
        return {
            "message": "Add your current qualification and subjects or career interests to calculate matches.",
            "total_careers_analyzed": 0,
            "match_status": {"state": "insufficient_profile"},
            **ranked_payload([], profile, "rules"),
        }

    careers = db.query(Career).filter(Career.status == True).all()

    if not careers:
        raise HTTPException(
            status_code=404,
            detail="No career records found."
        )

    # Delete old recommendations before generating fresh results
    db.query(Recommendation).filter(
        Recommendation.user_id == user.user_id
    ).delete()

    generated_recommendations = []
    for career in careers:
        if not career_domain_allowed(context, career):
            continue
        analysis = generate_recommendation_analysis(profile, career)

        recommendation = Recommendation(
            user_id=user.user_id,
            career_id=career.career_id,

            match_score=analysis["score"],
            confidence_level=analysis["confidence_level"],
            eligibility_status=analysis["eligibility_status"],

            matched_interests=analysis["matched_interests"],
            matched_skills=analysis["matched_skills"],
            matched_subjects=analysis["matched_subjects"],

            missing_skills=analysis["missing_skills"],
            missing_subjects=analysis["missing_subjects"],

            explanation=analysis["explanation"],
            improvement_advice=analysis["improvement_advice"],
        )

        db.add(recommendation)
        generated_recommendations.append(recommendation)

    record_student_update(
        db, user.user_id, category="recommendations", title="New career recommendations",
        summary="Your recommendations were refreshed. Open them to compare careers and review your learning gaps.",
        url="/recommendations",
    )
    db.commit()

    for recommendation in generated_recommendations:
        db.refresh(recommendation)

    generated_recommendations.sort(key=_rule_order)
    saved_careers = get_saved_ranking_preferences(db, user.user_id) if ranking == "personalized" else ()

    return {
        "message": "Recommendations generated successfully",
        "total_careers_analyzed": len(generated_recommendations),
        "match_status": {
            **career_match_status(db, profile, generated_recommendations), **recommendation_context_status(db, profile),
        },
        **ranked_payload(generated_recommendations, profile, ranking, saved_careers, get_ranking_feedback(db, user.user_id)),
    }


@router.get("/me")
def get_my_recommendations(
    response: Response,
    firebase_user=Depends(get_current_firebase_user),
    db: Session = Depends(get_db),
    ranking: Ranking = "rules",
):
    response.headers["Cache-Control"] = "private, no-store"
    user = get_current_db_user(firebase_user, db)
    profile = db.query(StudentProfile).filter(StudentProfile.user_id == user.user_id).first()
    if discovery := school_discovery_payload(profile):
        return discovery

    recommendations = list_active_recommendations(db, user.user_id, profile)

    saved_careers = get_saved_ranking_preferences(db, user.user_id) if recommendations and ranking == "personalized" else ()
    feedback = get_ranking_feedback(db, user.user_id) if recommendations else {}
    return {
        "match_status": {**career_match_status(db, profile, recommendations), **recommendation_context_status(db, profile)},
        **ranked_payload(recommendations, profile, ranking, saved_careers, feedback),
    }
