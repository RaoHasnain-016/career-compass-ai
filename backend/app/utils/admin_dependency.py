from fastapi import Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app.models.user_model import User
from app.utils.auth_dependency import get_current_firebase_user


def require_active_admin(firebase_user=Depends(get_current_firebase_user), db: Session = Depends(get_db)):
    uid = firebase_user.get("uid")
    if not uid:
        raise HTTPException(401, "Invalid signed-in account.")
    user = db.query(User).filter(User.firebase_uid == uid).first()
    if not user or (user.role or "").casefold() != "admin" or (user.status or "").casefold() != "active":
        raise HTTPException(403, "An active administrator account is required.")
    return user
