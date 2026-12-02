import os
from pathlib import Path
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from fastapi.responses import FileResponse
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.user_model import User
from app.models.profile_model import StudentProfile
from app.models.career_model import Career
from app.models.resource_model import LearningResource
from app.schemas.resource_schema import LearningResourceCreate, LearningResourceUpdate
from app.services.learning_articles import suggested_articles
from app.services.pathway_plan_service import build_pathway_recommendations
from app.services.resource_service import find_missing_skills, normalize_list, normalize_text
from app.services.video_learning_service import recommend_video_courses
from app.utils.auth_dependency import get_current_firebase_user

router = APIRouter(
    prefix="/resources",
    tags=["Learning Resources"]
)
FRONTEND_INDEX = Path(__file__).resolve().parents[3] / "frontend" / "dist" / "index.html"


def get_current_db_user(firebase_user, db: Session):
    firebase_uid = firebase_user.get("uid")

    user = db.query(User).filter(User.firebase_uid == firebase_uid).first()

    if not user:
        raise HTTPException(
            status_code=404,
            detail="User not found. Please login first."
        )

    return user


def resource_to_dict(resource: LearningResource):
    return {
        "resource_id": str(resource.resource_id),
        "title": resource.title,
        "platform": resource.platform,
        "url": resource.url,
        "skill": resource.skill,
        "career_field": resource.career_field,
        "difficulty": resource.difficulty,
        "resource_type": resource.resource_type,
        "description": resource.description,
        "is_free": resource.is_free,
        "status": resource.status,
    }


def require_resource_admin(firebase_user=Depends(get_current_firebase_user), db: Session = Depends(get_db)):
    user = get_current_db_user(firebase_user, db)
    if user.role.casefold() != "admin" or user.status.casefold() != "active":
        raise HTTPException(403, "An active admin account is required to manage resources.")


def _learning_items(db, required_skills, missing_skills, field, *, include_field_matches):
    topics = normalize_list(required_skills) | normalize_list(missing_skills)
    gaps = normalize_list(missing_skills)
    filters = [func.lower(func.trim(LearningResource.skill)).in_(topics)]
    if include_field_matches and field:
        filters.append(func.lower(func.trim(LearningResource.career_field)) == normalize_text(field))
    catalog = db.scalars(select(LearningResource).where(
        LearningResource.status.is_(True), LearningResource.is_free.is_(True), or_(*filters),
    ))
    unique = {item.url: resource_to_dict(item) for item in catalog}
    for article in suggested_articles([*missing_skills, *required_skills], field):
        unique.setdefault(article["url"], article)

    def priority(item):
        skill = normalize_text(item["skill"])
        return (0 if skill in gaps else 1 if skill in topics else 2, item["title"].casefold())

    return sorted(unique.values(), key=priority)


def _find_plan_stage(stages, stage_id):
    for stage in stages:
        if stage["id"] == stage_id:
            return stage
        if branch := _find_plan_stage(stage["branches"], stage_id):
            return branch
    return None


@router.get("/pathways")
def get_pathway_resources(
    response: Response,
    pathway_id: str | None = Query(default=None, max_length=100),
    stage_id: str | None = Query(default=None, max_length=100),
    live: bool = True,
    firebase_user=Depends(get_current_firebase_user),
    db: Session = Depends(get_db),
):
    response.headers["Cache-Control"] = "private, no-store"
    user = get_current_db_user(firebase_user, db)
    if user.role.casefold() != "student" or user.status.casefold() != "active":
        raise HTTPException(403, "Pathway resources are for active students.")
    profile = db.scalar(select(StudentProfile).where(StudentProfile.user_id == user.user_id))
    recommendations = build_pathway_recommendations(profile)
    primary = recommendations["primary_paths"]
    if pathway_id:
        choices = [*primary, *(item["plan"] for item in recommendations["alternatives"])]
        selected = next((path for path in choices if path["id"] == pathway_id), None)
        if selected is None:
            raise HTTPException(404, "This pathway is unavailable for your current profile.")
    elif primary:
        selected = primary[0]
    else:
        return {
            "status": recommendations["status"], "career": None, "required_skills": [], "missing_skills": [],
            "recommended_resources": [], "video_courses": [],
        }

    node = _find_plan_stage(selected["stages"], stage_id) if stage_id else selected["stages"][-1]
    if node is None:
        raise HTTPException(404, "This study stage does not belong to the selected pathway.")
    topics = list(dict.fromkeys(node["resource_topics"]))
    missing_skills = selected["stages"][0]["skills"] if node is selected["stages"][-1] else node["skills"]
    career = {"career_id": None, "title": node["title"], "field": selected["field"]}
    required_skills = list(dict.fromkeys([*missing_skills, *topics]))
    learning_items = _learning_items(db, required_skills, missing_skills, career["field"], include_field_matches=False)
    return {
        "status": "ready", "career": career, "pathway_id": selected["id"], "stage_id": node["id"],
        "required_skills": required_skills, "missing_skills": missing_skills,
        "recommended_resources": learning_items,
        "video_courses": recommend_video_courses(
            db, node["title"], career["field"], required_skills, missing_skills, live=live,
        ),
    }


@router.post("", dependencies=[Depends(require_resource_admin)])
def create_resource(
    resource_data: LearningResourceCreate,
    db: Session = Depends(get_db)
):
    resource = LearningResource(
        title=resource_data.title,
        platform=resource_data.platform,
        url=resource_data.url,
        skill=resource_data.skill,
        career_field=resource_data.career_field,
        difficulty=resource_data.difficulty,
        resource_type=resource_data.resource_type,
        description=resource_data.description,
        is_free=resource_data.is_free,
        status=resource_data.status,
    )

    db.add(resource)
    db.commit()
    db.refresh(resource)

    return {
        "message": "Learning resource created successfully",
        "resource": resource_to_dict(resource)
    }


@router.get("")
def get_resources(request: Request, response: Response, db: Session = Depends(get_db)):
    if os.getenv("VERCEL") != "1" and "text/html" in request.headers.get("accept", "") and FRONTEND_INDEX.is_file():
        return FileResponse(FRONTEND_INDEX, headers={"Vary": "Accept"})

    response.headers["Vary"] = "Accept"
    resources = (
        db.query(LearningResource)
        .filter(LearningResource.status == True)
        .all()
    )

    return {
        "resources": [resource_to_dict(resource) for resource in resources]
    }


@router.get("/recommended/{career_id}")
def get_recommended_resources(
    career_id: UUID,
    firebase_user=Depends(get_current_firebase_user),
    db: Session = Depends(get_db)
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

    career = db.query(Career).filter(Career.career_id == career_id, Career.status.is_(True)).first()

    if not career:
        raise HTTPException(
            status_code=404,
            detail="Career not found"
        )

    missing_skills = find_missing_skills(
        student_skills=profile.skills,
        required_skills=career.required_skills
    )

    return {
        "career": {
            "career_id": str(career.career_id),
            "title": career.title,
            "field": career.field,
        },
        "student_skills": profile.skills or [],
        "required_skills": career.required_skills or [],
        "missing_skills": missing_skills,
        "recommended_resources": _learning_items(
            db, career.required_skills or [], missing_skills, career.field, include_field_matches=True,
        ),
    }


@router.get("/videos/{career_id}")
def get_recommended_video_courses(
    career_id: UUID,
    firebase_user=Depends(get_current_firebase_user),
    db: Session = Depends(get_db),
    live: bool = True,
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

    career = db.query(Career).filter(Career.career_id == career_id, Career.status.is_(True)).first()

    if not career:
        raise HTTPException(
            status_code=404,
            detail="Career not found"
        )

    career_info = {
        "career_id": str(career.career_id),
        "title": career.title,
        "field": career.field,
    }
    student_skills = profile.skills or []
    required_skills = career.required_skills or []
    missing_skills = find_missing_skills(student_skills, required_skills)
    return {
        "career": career_info,
        "student_skills": student_skills,
        "required_skills": required_skills,
        "missing_skills": missing_skills,
        "video_courses": recommend_video_courses(
            db, career_info["title"], career_info["field"], required_skills, missing_skills, live=live,
        ),
    }


@router.put("/{resource_id}", dependencies=[Depends(require_resource_admin)])
def update_resource(
    resource_id: UUID,
    resource_data: LearningResourceUpdate,
    db: Session = Depends(get_db)
):
    resource = (
        db.query(LearningResource)
        .filter(LearningResource.resource_id == resource_id)
        .first()
    )

    if not resource:
        raise HTTPException(
            status_code=404,
            detail="Learning resource not found"
        )

    update_data = resource_data.model_dump(exclude_unset=True)

    for key, value in update_data.items():
        setattr(resource, key, value)

    db.commit()
    db.refresh(resource)

    return {
        "message": "Learning resource updated successfully",
        "resource": resource_to_dict(resource)
    }


@router.delete("/{resource_id}", dependencies=[Depends(require_resource_admin)])
def delete_resource(
    resource_id: UUID,
    db: Session = Depends(get_db)
):
    resource = (
        db.query(LearningResource)
        .filter(LearningResource.resource_id == resource_id)
        .first()
    )

    if not resource:
        raise HTTPException(
            status_code=404,
            detail="Learning resource not found"
        )

    resource.status = False

    db.commit()
    db.refresh(resource)

    return {
        "message": "Learning resource deleted successfully"
    }
