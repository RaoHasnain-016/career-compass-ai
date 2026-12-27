from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Path, Response
from sqlalchemy import delete, select
from sqlalchemy.dialects.postgresql import insert as postgres_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import Session, joinedload

from app.database import get_db
from app.models.user_model import User
from app.models.career_model import Career
from app.models.saved_career_model import SavedCareer, SavedDiscoveryOption
from app.services.marketplace_matching_service import discovery_catalog_options
from app.models.global_occupation_model import GlobalOccupation
from app.services.global_occupation_service import get_global_occupation, occupation_option
from app.utils.auth_dependency import get_current_firebase_user

router = APIRouter(
    prefix="/saved-careers",
    tags=["Saved Careers"]
)


def get_current_db_user(firebase_user, db: Session):
    firebase_uid = firebase_user.get("uid")

    user = db.query(User).filter(User.firebase_uid == firebase_uid).first()

    if not user:
        raise HTTPException(
            status_code=404,
            detail="User not found. Please login first."
        )

    if user.role.casefold() != "student" or user.status.casefold() != "active":
        raise HTTPException(403, "Your shortlist requires an active student account.")
    return user


def insert_bookmark(db: Session, model, **values):
    insert = sqlite_insert if db.get_bind().dialect.name == "sqlite" else postgres_insert
    return insert(model).values(**values).on_conflict_do_nothing()


DiscoveryId = Annotated[str, Path(max_length=120, pattern=r"^[a-z0-9_-]+$")]


@router.get("/discovery")
def get_saved_discovery_options(
    response: Response,
    firebase_user=Depends(get_current_firebase_user),
    db: Session = Depends(get_db),
):
    user = get_current_db_user(firebase_user, db)
    rows = db.scalars(
        select(SavedDiscoveryOption).where(SavedDiscoveryOption.user_id == user.user_id)
        .order_by(SavedDiscoveryOption.created_at.desc(), SavedDiscoveryOption.option_id)
    ).all()
    options = discovery_catalog_options(row.option_id for row in rows) if rows else {}
    global_ids = [row.option_id for row in rows if row.option_id.startswith("esco_")]
    if global_ids:
        global_rows = db.scalars(select(GlobalOccupation).where(
            GlobalOccupation.occupation_id.in_(global_ids), GlobalOccupation.active.is_(True),
        )).all()
        options.update({row.occupation_id: occupation_option(row) for row in global_rows})
    response.headers["Cache-Control"] = "private, no-store"
    return {
        "saved_options": [
            {**options.get(row.option_id, {"id": row.option_id}), "available": row.option_id in options,
             "created_at": row.created_at}
            for row in rows
        ],
    }


@router.put("/discovery/{option_id}")
def save_discovery_option(
    option_id: DiscoveryId,
    firebase_user=Depends(get_current_firebase_user),
    db: Session = Depends(get_db),
):
    user = get_current_db_user(firebase_user, db)
    option = discovery_catalog_options((option_id,)).get(option_id)
    if option is None and option_id.startswith("esco_"):
        row = get_global_occupation(db, option_id)
        option = occupation_option(row) if row else None
    if not option:
        raise HTTPException(404, "This career discovery option is unavailable.")
    db.execute(insert_bookmark(db, SavedDiscoveryOption, user_id=user.user_id, option_id=option_id))
    created_at = db.scalar(select(SavedDiscoveryOption.created_at).where(
        SavedDiscoveryOption.user_id == user.user_id, SavedDiscoveryOption.option_id == option_id,
    ))
    db.commit()
    return {"saved_option": {**option, "available": True, "created_at": created_at}}


@router.delete("/discovery/{option_id}", status_code=204)
def remove_discovery_option(
    option_id: DiscoveryId,
    firebase_user=Depends(get_current_firebase_user),
    db: Session = Depends(get_db),
):
    user = get_current_db_user(firebase_user, db)
    db.execute(delete(SavedDiscoveryOption).where(
        SavedDiscoveryOption.user_id == user.user_id, SavedDiscoveryOption.option_id == option_id,
    ))
    db.commit()


def saved_career_to_dict(saved_career: SavedCareer):
    career = saved_career.career

    return {
        "saved_id": str(saved_career.saved_id),
        "career_id": str(career.career_id),
        "title": career.title,
        "field": career.field,
        "overview": career.overview,
        "required_education": career.required_education,
        "required_skills": career.required_skills or [],
        "required_subjects": career.required_subjects or [],
        "future_scope": career.future_scope,
        "difficulty_level": career.difficulty_level,
        "available": career.status is not False,
        "created_at": saved_career.created_at,
    }


@router.post("/{career_id}")
def save_career(
    career_id: UUID,
    firebase_user=Depends(get_current_firebase_user),
    db: Session = Depends(get_db)
):
    user = get_current_db_user(firebase_user, db)

    career = db.query(Career).filter(Career.career_id == career_id).first()

    if not career or career.status is False:
        raise HTTPException(
            status_code=404,
            detail="Career not found"
        )

    saved_career = db.scalar(insert_bookmark(
        db, SavedCareer, user_id=user.user_id, career_id=career_id,
    ).returning(SavedCareer))

    if not saved_career:
        raise HTTPException(
            status_code=400,
            detail="Career already saved"
        )

    payload = saved_career_to_dict(saved_career)
    db.commit()

    return {
        "message": "Career saved successfully",
        "saved_career": payload
    }


@router.get("")
def get_saved_careers(
    response: Response,
    firebase_user=Depends(get_current_firebase_user),
    db: Session = Depends(get_db)
):
    user = get_current_db_user(firebase_user, db)

    saved_careers = (
        db.query(SavedCareer).options(joinedload(SavedCareer.career))
        .filter(SavedCareer.user_id == user.user_id)
        .order_by(SavedCareer.created_at.desc().nulls_last(), SavedCareer.career_id)
        .all()
    )
    response.headers["Cache-Control"] = "private, no-store"

    return {
        "saved_careers": [
            saved_career_to_dict(saved_career)
            for saved_career in saved_careers
        ]
    }


@router.delete("/{career_id}")
def remove_saved_career(
    career_id: UUID,
    firebase_user=Depends(get_current_firebase_user),
    db: Session = Depends(get_db)
):
    user = get_current_db_user(firebase_user, db)

    saved_career = (
        db.query(SavedCareer)
        .filter(
            SavedCareer.user_id == user.user_id,
            SavedCareer.career_id == career_id
        )
        .first()
    )

    if not saved_career:
        raise HTTPException(
            status_code=404,
            detail="Saved career not found"
        )

    db.delete(saved_career)
    db.commit()

    return {
        "message": "Saved career removed successfully"
    }
