from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.profile_model import StudentProfile
from app.routes.recommendation_routes import get_current_db_user
from app.services.marketplace_matching_service import analyze_marketplace
from app.services.global_occupation_service import search_global_occupations
from app.utils.auth_dependency import get_current_firebase_user


router = APIRouter(prefix="/career-discovery", tags=["Career Discovery"])


@router.get("/global-occupations")
def global_occupations(
    response: Response,
    firebase_user=Depends(get_current_firebase_user),
    db: Session = Depends(get_db),
    query: Annotated[str, Query(max_length=160)] = "",
    limit: Annotated[int, Query(ge=1, le=36)] = 12,
    offset: Annotated[int, Query(ge=0, le=100000)] = 0,
    matches_only: bool = False,
):
    """Search imported global occupation titles separately from verified study routes."""
    response.headers["Cache-Control"] = "private, no-store"
    user = get_current_db_user(firebase_user, db)
    if user.role.casefold() != "student" or user.status.casefold() != "active":
        raise HTTPException(403, "Career discovery is for active student accounts.")
    profile = db.scalar(select(StudentProfile).where(StudentProfile.user_id == user.user_id))
    return search_global_occupations(db, query=query, profile=profile, limit=limit, offset=offset, matches_only=matches_only)


@router.get("/{view}")
def career_discovery(
    view: Literal["matches", "catalog"],
    response: Response,
    firebase_user=Depends(get_current_firebase_user),
    db: Session = Depends(get_db),
    query: Annotated[str, Query(max_length=160)] = "",
    country: Annotated[str | None, Query(max_length=80)] = None,
    field: Annotated[str | None, Query(max_length=80)] = None,
    kind: Literal["pathway", "occupation"] | None = None,
    limit: Annotated[int, Query(ge=1, le=36)] = 12,
    offset: Annotated[int, Query(ge=0, le=10000)] = 0,
):
    response.headers["Cache-Control"] = "private, no-store"
    user = get_current_db_user(firebase_user, db)
    if user.role.casefold() != "student" or user.status.casefold() != "active":
        raise HTTPException(403, "Career discovery is for active student accounts.")

    profile = db.scalar(select(StudentProfile).where(StudentProfile.user_id == user.user_id))
    return analyze_marketplace(
        profile, mode="match" if view == "matches" else "browse", query=query,
        country=country, field=field, kind=kind, limit=limit, offset=offset,
    )
