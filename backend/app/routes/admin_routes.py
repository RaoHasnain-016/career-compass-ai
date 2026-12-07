from datetime import datetime, timedelta, timezone
import os
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from firebase_admin import auth as firebase_auth
from firebase_admin.exceptions import FirebaseError
from sqlalchemy.orm import Session
from sqlalchemy import func, select

from app.database import get_db
from app.models.user_model import User
from app.models.profile_model import StudentProfile
from app.models.career_model import Career
from app.models.resource_model import LearningResource
from app.models.roadmap_model import RoadmapStage
from app.models.recommendation_model import Recommendation, RecommendationFeedback
from app.models.saved_career_model import SavedCareer
from app.models.chat_model import ChatMessage
from app.models.video_resource_model import VideoResource
from app.models.learning_model import LearningCourse, LearningState
from app.models.education_update_model import EducationOpportunity
from app.models.student_update_model import StudentUpdate
from app.services.education_stage_service import education_stage
from app.utils.admin_dependency import require_active_admin
from app.utils.auth_dependency import get_current_firebase_user

router = APIRouter(
    prefix="/admin",
    tags=["Admin"]
)


def get_current_db_user(firebase_user, db: Session):
    firebase_uid = firebase_user.get("uid")

    user = db.query(User).filter(User.firebase_uid == firebase_uid).first()

    if not user:
        raise HTTPException(
            status_code=404,
            detail="User not found. Please login first."
        )

    return user


def require_admin(user: User):
    if user.role.lower() != "admin" or (user.status or "").casefold() != "active":
        raise HTTPException(
            status_code=403,
            detail="Admin access required."
        )


def _is_allowlisted_admin(firebase_user):
    allowed = {value.strip().casefold() for value in os.getenv("ADMIN_EMAILS", "").split(",") if value.strip()}
    return bool(firebase_user.email_verified and (firebase_user.email or "").casefold() in allowed)


def _get_or_create_synced_user(firebase_uid: str, db: Session):
    user = db.query(User).filter(User.firebase_uid == firebase_uid).first()
    if user:
        return user
    try:
        firebase_user = firebase_auth.get_user(firebase_uid)
    except FirebaseError as error:
        raise HTTPException(status_code=503, detail="Firebase account could not be loaded. Try again shortly.") from error
    if not firebase_user.email:
        raise HTTPException(status_code=409, detail="This Firebase account has no email and cannot be added to the student workspace.")
    existing_email = db.query(User).filter(func.lower(User.email) == firebase_user.email.casefold()).first()
    if existing_email:
        raise HTTPException(status_code=409, detail="A different Firebase account already uses this email in the app database.")
    provider_ids = [provider.provider_id for provider in (firebase_user.provider_data or []) if provider.provider_id]
    admin_role = _is_allowlisted_admin(firebase_user)
    user = User(
        firebase_uid=firebase_user.uid,
        full_name=firebase_user.display_name or firebase_user.email.split("@")[0],
        email=firebase_user.email,
        role="admin" if admin_role else "student",
        auth_provider=provider_ids[0] if provider_ids else "unknown",
        photo_url=firebase_user.photo_url,
        status="disabled" if firebase_user.disabled else "active",
    )
    db.add(user)
    db.flush()
    return user


@router.get("/careers", dependencies=[Depends(require_active_admin)])
def admin_careers(db: Session = Depends(get_db)):
    careers = db.query(Career).order_by(func.lower(Career.field), func.lower(Career.title)).all()
    return {"careers": [{
        "career_id": str(item.career_id), "title": item.title, "field": item.field,
        "overview": item.overview, "required_education": item.required_education,
        "required_skills": item.required_skills or [], "required_subjects": item.required_subjects or [],
        "related_interests": item.related_interests or [],
        "minimum_marks": float(item.minimum_marks) if item.minimum_marks is not None else None,
        "future_scope": item.future_scope, "difficulty_level": item.difficulty_level, "status": item.status,
    } for item in careers]}


@router.get("/resources", dependencies=[Depends(require_active_admin)])
def admin_resources(db: Session = Depends(get_db)):
    resources = db.query(LearningResource).order_by(func.lower(LearningResource.title)).all()
    return {"resources": [{
        "resource_id": str(item.resource_id), "title": item.title, "platform": item.platform,
        "url": item.url, "skill": item.skill, "career_field": item.career_field,
        "difficulty": item.difficulty, "resource_type": item.resource_type,
        "description": item.description, "is_free": item.is_free, "status": item.status,
    } for item in resources]}


@router.get("/roadmaps/{career_id}", dependencies=[Depends(require_active_admin)])
def admin_roadmap_stages(career_id: UUID, db: Session = Depends(get_db)):
    career = db.query(Career).filter(Career.career_id == career_id).first()
    if not career:
        raise HTTPException(status_code=404, detail="Career not found.")
    stages = db.query(RoadmapStage).filter(RoadmapStage.career_id == career.career_id).order_by(RoadmapStage.stage_order).all()
    return {"career": {"career_id": str(career.career_id), "title": career.title, "field": career.field},
            "roadmap": [{"stage_id": str(item.stage_id), "career_id": str(item.career_id),
                         "stage_order": item.stage_order, "title": item.title, "description": item.description,
                         "required_skills": item.required_skills or [], "suggested_resources": item.suggested_resources or [],
                         "status": item.status} for item in stages]}


@router.get("/recommendation-diagnostics")
def admin_recommendation_diagnostics(
    response: Response,
    firebase_user=Depends(get_current_firebase_user),
    db: Session = Depends(get_db),
):
    user = get_current_db_user(firebase_user, db)
    require_admin(user)
    if user.status.casefold() != "active":
        raise HTTPException(status_code=403, detail="An active admin account is required.")
    response.headers["Cache-Control"] = "private, no-store"

    catalog_size = db.scalar(select(func.count()).select_from(Career).where(Career.status.is_(True)))
    has_active_match = (
        select(Recommendation.recommendation_id)
        .join(Career, Recommendation.career_id == Career.career_id)
        .where(Recommendation.user_id == User.user_id, Career.status.is_(True))
        .exists()
    )
    stage_totals = db.execute(
        select(
            StudentProfile.academic_level,
            func.count(User.user_id),
            func.count(User.user_id).filter(has_active_match),
        )
        .select_from(User)
        .outerjoin(StudentProfile, StudentProfile.user_id == User.user_id)
        .where(func.lower(User.role) == "student", func.lower(User.status) == "active")
        .group_by(StudentProfile.academic_level)
    )
    counts = {"profile_required": 0, "study_pathways": 0, "with_matches": 0, "without_matches": 0}
    for stage, total, matched in stage_totals:
        if stage is None:
            counts["profile_required"] += total
        elif education_stage(stage) == "school":
            counts["study_pathways"] += total
        else:
            counts["with_matches"] += matched
            counts["without_matches"] += total - matched

    return {"active_careers": catalog_size, **counts}


@router.get("/dashboard")
def admin_dashboard(
    firebase_user=Depends(get_current_firebase_user),
    db: Session = Depends(get_db)
):
    user = get_current_db_user(firebase_user, db)
    require_admin(user)

    total_users = db.query(User).count()
    total_students = db.query(User).filter(func.lower(User.role) == "student").count()
    total_admins = db.query(User).filter(func.lower(User.role) == "admin").count()
    active_users = db.query(User).filter(func.lower(User.status) == "active").count()
    blocked_users = db.query(User).filter(func.coalesce(func.lower(User.status), "") != "active").count()
    auth_providers = {provider or "unknown": count for provider, count in db.query(
        User.auth_provider, func.count(User.user_id)
    ).group_by(User.auth_provider).all()}
    total_profiles = db.query(StudentProfile).count()
    total_careers = db.query(Career).filter(Career.status == True).count()
    total_resources = db.query(LearningResource).filter(LearningResource.status == True).count()
    total_video_resources = db.query(VideoResource).filter(VideoResource.status == True).count()
    total_roadmap_stages = db.query(RoadmapStage).filter(RoadmapStage.status == True).count()
    total_recommendations = db.query(Recommendation).count()
    recommendation_students = db.query(func.count(func.distinct(Recommendation.user_id))).scalar() or 0
    average_match_score = db.query(func.avg(Recommendation.match_score)).scalar()
    total_saved_careers = db.query(SavedCareer).count()
    total_chat_messages = db.query(ChatMessage).count()

    popular_careers = (
        db.query(
            Career.title,
            Career.field,
            func.count(Recommendation.recommendation_id).label("recommendation_count")
        )
        .join(Recommendation, Recommendation.career_id == Career.career_id)
        .group_by(Career.title, Career.field)
        .order_by(func.count(Recommendation.recommendation_id).desc())
        .limit(8)
        .all()
    )

    total_learning_courses = db.query(LearningCourse).count()
    course_statuses = {status: count for status, count in db.query(
        LearningCourse.publication_status, func.count(LearningCourse.id)
    ).group_by(LearningCourse.publication_status).all()}
    category_expression = func.coalesce(LearningCourse.content["category"].as_string(), "Uncategorized")
    learning_categories = {str(name): count for name, count in db.query(
        category_expression, func.count(LearningCourse.id)
    ).group_by(category_expression).all()}
    course_lessons = db.query(func.coalesce(func.sum(func.json_array_length(LearningCourse.content["lessons"])), 0)).scalar() or 0
    latest_courses = []
    recent_courses = db.query(LearningCourse).order_by(LearningCourse.created_at.desc()).limit(8).all()
    for course in recent_courses:
        content = course.content if isinstance(course.content, dict) else {}
        category = str(content.get("category") or "Uncategorized").strip() or "Uncategorized"
        latest_courses.append({
            "id": course.id,
            "title": content.get("title") or course.id,
            "provider": content.get("provider") or course.provenance,
            "category": category,
            "publication_status": course.publication_status,
            "created_at": course.created_at.isoformat() if course.created_at else None,
        })

    confidence_bands = {name or "Not recorded": count for name, count in db.query(
        Recommendation.confidence_level, func.count(Recommendation.recommendation_id)
    ).group_by(Recommendation.confidence_level).all()}
    eligibility_bands = {name or "Not recorded": count for name, count in db.query(
        Recommendation.eligibility_status, func.count(Recommendation.recommendation_id)
    ).group_by(Recommendation.eligibility_status).all()}
    education_levels = {name or "Not recorded": count for name, count in db.query(
        StudentProfile.academic_level, func.count(StudentProfile.profile_id)
    ).group_by(StudentProfile.academic_level).all()}
    education_statuses = {name or "Not recorded": count for name, count in db.query(
        EducationOpportunity.status, func.count(EducationOpportunity.opportunity_id)
    ).group_by(EducationOpportunity.status).all()}

    today = datetime.now(timezone.utc).date()
    start_day = today - timedelta(days=13)
    start_at = datetime.combine(start_day, datetime.min.time())
    signups_by_day = {str(day): count for day, count in db.query(
        func.date(User.created_at), func.count(User.user_id)
    ).filter(User.created_at >= start_at).group_by(func.date(User.created_at)).all() if day is not None}
    recommendations_by_day = {str(day): count for day, count in db.query(
        func.date(Recommendation.created_at), func.count(Recommendation.recommendation_id)
    ).filter(Recommendation.created_at >= start_at).group_by(func.date(Recommendation.created_at)).all() if day is not None}
    activity_trend = [{
        "date": (start_day + timedelta(days=offset)).isoformat(),
        "signups": signups_by_day.get((start_day + timedelta(days=offset)).isoformat(), 0),
        "recommendations": recommendations_by_day.get((start_day + timedelta(days=offset)).isoformat(), 0),
    } for offset in range(14)]

    active_career_pathways = db.query(Career).filter(Career.status.is_(True)).count()
    roadmap_pathways = db.query(func.count(func.distinct(RoadmapStage.career_id))).filter(RoadmapStage.status.is_(True)).scalar() or 0
    learning_completions = db.query(LearningState).filter(LearningState.completed_at.is_not(None)).count()
    published_education = db.query(EducationOpportunity).filter(EducationOpportunity.status == "published").count()
    latest_education_updates = db.query(EducationOpportunity).filter(
        EducationOpportunity.status == "published"
    ).order_by(EducationOpportunity.published_at.desc().nullslast()).limit(6).all()
    helpful_feedback = db.query(RecommendationFeedback).filter(RecommendationFeedback.feedback == "helpful").count()
    total_feedback = db.query(RecommendationFeedback).count()

    return {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "stats": {
            "total_users": total_users,
            "total_students": total_students,
            "total_admins": total_admins,
            "total_profiles": total_profiles,
            "total_careers": total_careers,
            "total_resources": total_resources,
            "total_video_resources": total_video_resources,
            "total_roadmap_stages": total_roadmap_stages,
            "total_recommendations": total_recommendations,
            "total_saved_careers": total_saved_careers,
            "total_chat_messages": total_chat_messages,
            "active_users": active_users,
            "inactive_users": blocked_users,
            "google_users": auth_providers.get("google.com", 0),
            "email_password_users": auth_providers.get("password", 0),
            "average_match_score": round(float(average_match_score), 1) if average_match_score is not None else None,
            "students_with_recommendations": recommendation_students,
            "total_learning_courses": total_learning_courses,
            "published_learning_courses": course_statuses.get("published", 0),
            "draft_learning_courses": course_statuses.get("draft", 0),
            "archived_learning_courses": course_statuses.get("archived", 0),
            "total_course_lessons": course_lessons,
            "learning_completions": learning_completions,
            "published_education_updates": published_education,
            "total_education_updates": sum(education_statuses.values()),
            "total_student_updates": db.query(StudentUpdate).count(),
            "recommendation_feedback": total_feedback,
            "helpful_recommendation_feedback": helpful_feedback,
            "active_career_pathways": active_career_pathways,
            "careers_with_roadmaps": roadmap_pathways,
        },
        "popular_careers": [
            {
                "title": career.title,
                "field": career.field,
                "recommendation_count": career.recommendation_count,
            }
            for career in popular_careers
        ],
        "auth_providers": auth_providers,
        "education_levels": education_levels,
        "recommendation_engine": {
            "confidence_bands": confidence_bands,
            "eligibility_bands": eligibility_bands,
            "average_match_score": round(float(average_match_score), 1) if average_match_score is not None else None,
            "students_with_recommendations": recommendation_students,
            "feedback_count": total_feedback,
            "helpful_feedback_count": helpful_feedback,
        },
        "learning_catalog": {
            "statuses": course_statuses,
            "categories": [{"name": name, "count": count} for name, count in sorted(learning_categories.items(), key=lambda item: (-item[1], item[0].casefold()))],
            "latest_courses": latest_courses[:8],
        },
        "education_updates": {
            "statuses": education_statuses,
            "latest": [{
                "id": str(item.opportunity_id), "title": item.title, "category": item.category,
                "organization": item.organization, "country": item.country,
                "published_at": item.published_at.isoformat() if item.published_at else None,
                "deadline": item.deadline.isoformat() if item.deadline else None,
            } for item in latest_education_updates],
        },
        "activity_trend": activity_trend,
    }


@router.get("/users")
def get_users(
    cursor: str | None = Query(default=None, max_length=4000),
    limit: int = Query(default=100, ge=25, le=250),
    firebase_user=Depends(get_current_firebase_user),
    db: Session = Depends(get_db)
):
    user = get_current_db_user(firebase_user, db)
    require_admin(user)
    try:
        page = firebase_auth.list_users(page_token=cursor, max_results=limit)
    except ValueError as error:
        raise HTTPException(status_code=400, detail="The Firebase page cursor is invalid. Reload the directory and try again.") from error
    except FirebaseError as error:
        raise HTTPException(status_code=503, detail="Firebase user directory is temporarily unavailable. Check Firebase Admin credentials and try again.") from error
    firebase_accounts = page.users
    firebase_uids = [account.uid for account in firebase_accounts]
    local_by_uid = {}
    if firebase_uids:
        local_by_uid = {item.firebase_uid: item for item in db.query(User).filter(User.firebase_uid.in_(firebase_uids)).all()}

    users = []
    for account in firebase_accounts:
        local = local_by_uid.get(account.uid)
        metadata = account.user_metadata
        providers = list(dict.fromkeys(provider.provider_id for provider in (account.provider_data or []) if provider.provider_id))
        display_name = account.display_name or (local.full_name if local else None) or (account.email or "Firebase user").split("@")[0]
        role = local.role if local else "admin" if _is_allowlisted_admin(account) else "student"
        status = local.status if local else "disabled" if account.disabled else "active"
        users.append({
            "user_id": str(local.user_id) if local else None,
            "firebase_uid": account.uid,
            "full_name": display_name,
            "email": account.email,
            "photo_url": account.photo_url,
            "auth_provider": local.auth_provider if local and local.auth_provider != "unknown" else (providers[0] if providers else "unknown"),
            "auth_providers": providers,
            "email_verified": bool(account.email_verified),
            "firebase_disabled": bool(account.disabled),
            "synced_to_app": local is not None,
            "role": role,
            "status": status,
            "created_at": metadata.creation_timestamp.isoformat() if metadata and metadata.creation_timestamp else None,
            "last_sign_in_at": metadata.last_sign_in_timestamp.isoformat() if metadata and metadata.last_sign_in_timestamp else None,
        })
    return {
        "users": users,
        "next_cursor": page.next_page_token or None,
        "page_size": limit,
        "loaded_count": len(users),
    }


@router.put("/users/{user_id}/role")
def update_user_role(
    user_id: str,
    role: str,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_active_admin),
):
    if role.lower() not in ["student", "admin"]:
        raise HTTPException(
            status_code=400,
            detail="Role must be student or admin."
        )

    firebase_uid = user_id.removeprefix("firebase:")
    user = db.query(User).filter(User.firebase_uid == firebase_uid).first()
    if not user:
        if user_id.startswith("firebase:"):
            user = _get_or_create_synced_user(firebase_uid, db)
        else:
            try:
                user = db.query(User).filter(User.user_id == UUID(user_id)).first()
            except ValueError:
                raise HTTPException(status_code=404, detail="User not found.")
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")

    if user.user_id == admin_user.user_id and role.casefold() != "admin":
        raise HTTPException(status_code=409, detail="You cannot remove your own administrator role.")

    configured_admins = {value.strip().casefold() for value in os.getenv("ADMIN_EMAILS", "").split(",") if value.strip()}
    if user.email.casefold() in configured_admins and role.casefold() != "admin":
        raise HTTPException(status_code=409, detail="This allowlisted administrator must be removed from ADMIN_EMAILS before demotion.")

    if user.role.casefold() == "admin" and role.casefold() != "admin" and user.status.casefold() == "active":
        active_admins = db.query(User).filter(func.lower(User.role) == "admin", func.lower(User.status) == "active").count()
        if active_admins <= 1:
            raise HTTPException(status_code=409, detail="The last active administrator cannot be demoted.")

    user.role = role.lower()
    db.commit()
    db.refresh(user)

    return {
        "message": "User role updated successfully",
        "user": {
            "user_id": str(user.user_id),
            "full_name": user.full_name,
            "email": user.email,
            "firebase_uid": user.firebase_uid,
            "role": user.role,
            "status": user.status,
        }
    }


@router.put("/users/{user_id}/status")
def update_user_status(
    user_id: str,
    status: str,
    db: Session = Depends(get_db),
    admin_user: User = Depends(require_active_admin),
):
    if status.lower() not in ["active", "blocked", "disabled"]:
        raise HTTPException(
            status_code=400,
            detail="Status must be active, blocked, or disabled."
        )

    firebase_uid = user_id.removeprefix("firebase:")
    user = db.query(User).filter(User.firebase_uid == firebase_uid).first()
    if not user:
        if user_id.startswith("firebase:"):
            user = _get_or_create_synced_user(firebase_uid, db)
        else:
            try:
                user = db.query(User).filter(User.user_id == UUID(user_id)).first()
            except ValueError:
                raise HTTPException(status_code=404, detail="User not found.")
    if not user:
        raise HTTPException(status_code=404, detail="User not found.")

    if user.user_id == admin_user.user_id and status.casefold() != "active":
        raise HTTPException(status_code=409, detail="You cannot deactivate your own administrator account.")

    if user.role.casefold() == "admin" and user.status.casefold() == "active" and status.casefold() != "active":
        active_admins = db.query(User).filter(func.lower(User.role) == "admin", func.lower(User.status) == "active").count()
        if active_admins <= 1:
            raise HTTPException(status_code=409, detail="The last active administrator cannot be deactivated.")

    firebase_account = None
    try:
        firebase_account = firebase_auth.get_user(user.firebase_uid)
        target_disabled = status.lower() != "active"
        if firebase_account.disabled != target_disabled:
            firebase_auth.update_user(user.firebase_uid, disabled=target_disabled)
        user.status = status.lower()
        db.commit()
    except FirebaseError as error:
        db.rollback()
        raise HTTPException(status_code=503, detail="Firebase could not update this account. The app status was not changed.") from error
    except Exception:
        db.rollback()
        if firebase_account is not None:
            try:
                firebase_auth.update_user(user.firebase_uid, disabled=firebase_account.disabled)
            except Exception:
                pass
        raise
    db.refresh(user)

    return {
        "message": "User status updated successfully",
        "user": {
            "user_id": str(user.user_id),
            "full_name": user.full_name,
            "email": user.email,
            "firebase_uid": user.firebase_uid,
            "role": user.role,
            "status": user.status,
        }
    }
