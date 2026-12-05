from datetime import datetime, timezone
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from pydantic import BaseModel, Field, StrictBool
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from app.database import get_db
from app.models import NotificationPushSubscription, StudentUpdatePreferences
from app.services.notification_delivery import (
    apply_email_receipt, delivery_attempt_history, delivery_report, email_target, insert_row, retry_delivery, student_from_token,
    target_hash, token_has_verified_email,
)
from app.services.notification_transports import load_channel_settings, validate_push_subscription, verified_email_receipt
from app.utils.admin_dependency import require_active_admin
from app.utils.auth_dependency import get_current_firebase_user


router = APIRouter(tags=["Notification delivery"])
STUDENT_CHANNEL_ROUTE = "/student-updates/notification-channels"
ADMIN_DELIVERY_ROUTE = "/admin/notification-delivery"


class ChannelChoices(BaseModel):
    email_enabled: StrictBool


class PushKeys(BaseModel):
    p256dh: str = Field(min_length=1, max_length=100)
    auth: str = Field(min_length=1, max_length=40)


class BrowserSubscription(BaseModel):
    endpoint: str = Field(min_length=1, max_length=2000)
    keys: PushKeys


def _student(db, token, response):
    response.headers["Cache-Control"] = "private, no-store"
    user = student_from_token(db, token)
    if not user:
        raise HTTPException(403, "An active student account is required.")
    return user


def _channel_preferences(db, user, token, settings):
    consent = db.get(StudentUpdatePreferences, user.user_id)
    return {
        "email_enabled": bool(consent and consent.email_enabled_at and consent.email_target_hash == email_target(user)),
        "email_available": settings.channels["email"],
        "email_verified": token_has_verified_email(token, user),
        "push_available": settings.channels["push"],
        "push_public_key": settings.push_public_key,
        "push_subscribed": db.get(NotificationPushSubscription, user.user_id) is not None,
    }


@router.get(STUDENT_CHANNEL_ROUTE)
def notification_channels(response: Response, token=Depends(get_current_firebase_user), db: Session = Depends(get_db)):
    user = _student(db, token, response)
    return _channel_preferences(db, user, token, load_channel_settings())


@router.put(STUDENT_CHANNEL_ROUTE)
def update_notification_channels(body: ChannelChoices, response: Response,
                                 token=Depends(get_current_firebase_user), db: Session = Depends(get_db)):
    user = _student(db, token, response)
    settings = load_channel_settings()
    if body.email_enabled and not settings.channels["email"]:
        raise HTTPException(409, "Email notifications are not configured.")
    if body.email_enabled and not token_has_verified_email(token, user):
        raise HTTPException(409, "Verify your sign-in email address before enabling notifications.")
    fingerprint = email_target(user) if body.email_enabled else None
    existing = db.get(StudentUpdatePreferences, user.user_id, with_for_update=True)
    if existing and body.email_enabled and existing.email_enabled_at and existing.email_target_hash == fingerprint:
        return _channel_preferences(db, user, token, settings)
    values = {"email_enabled_at": datetime.now(timezone.utc) if body.email_enabled else None,
              "email_target_hash": fingerprint}
    db.execute(insert_row(db, StudentUpdatePreferences).values(user_id=user.user_id, **values)
               .on_conflict_do_update(index_elements=["user_id"], set_=values))
    db.commit()
    return _channel_preferences(db, user, token, settings)


@router.put(STUDENT_CHANNEL_ROUTE + "/push")
def opt_in_browser_push(body: BrowserSubscription, response: Response,
                        token=Depends(get_current_firebase_user), db: Session = Depends(get_db)):
    user = _student(db, token, response)
    settings = load_channel_settings()
    if not settings.channels["push"]:
        raise HTTPException(409, "Browser push is not configured.")
    data = body.model_dump()
    try:
        endpoint = validate_push_subscription(data)
    except ValueError as error:
        raise HTTPException(422, str(error)) from error
    existing = db.get(NotificationPushSubscription, user.user_id, with_for_update=True)
    if not existing or existing.subscription != data:
        values = {"endpoint_hash": target_hash(endpoint), "subscription": data, "enabled_at": datetime.now(timezone.utc)}
        try:
            db.execute(insert_row(db, NotificationPushSubscription).values(user_id=user.user_id, **values)
                       .on_conflict_do_update(index_elements=["user_id"], set_=values))
            db.commit()
        except IntegrityError as error:
            db.rollback()
            raise HTTPException(409, "This browser subscription is already registered. Unsubscribe in the browser and retry.") from error
    return _channel_preferences(db, user, token, settings)


@router.delete(STUDENT_CHANNEL_ROUTE + "/push")
def opt_out_browser_push(response: Response, token=Depends(get_current_firebase_user), db: Session = Depends(get_db)):
    user = _student(db, token, response)
    subscription = db.get(NotificationPushSubscription, user.user_id, with_for_update=True)
    if subscription:
        db.delete(subscription)
        db.commit()
    return _channel_preferences(db, user, token, load_channel_settings())


@router.get(ADMIN_DELIVERY_ROUTE, dependencies=[Depends(require_active_admin)])
def notification_delivery_dashboard(response: Response, offset: int = Query(0, ge=0, le=10000),
                                    limit: int = Query(25, ge=1, le=100), db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "private, no-store"
    return delivery_report(db, load_channel_settings(), offset=offset, limit=limit)


@router.post(ADMIN_DELIVERY_ROUTE + "/{delivery_id}/retry", dependencies=[Depends(require_active_admin)])
def retry_notification_delivery(delivery_id: UUID, response: Response, db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "private, no-store"
    retried = retry_delivery(db, delivery_id, load_channel_settings())
    if retried is None:
        raise HTTPException(404, "Notification delivery not found.")
    if not retried:
        raise HTTPException(409, "This delivery is no longer eligible for a safe retry.")
    return {"status": "retry_scheduled"}


@router.get(ADMIN_DELIVERY_ROUTE + "/{delivery_id}/attempts", dependencies=[Depends(require_active_admin)])
def notification_attempt_history(delivery_id: UUID, response: Response, db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "private, no-store"
    history = delivery_attempt_history(db, delivery_id)
    if history is None:
        raise HTTPException(404, "Notification delivery not found.")
    return {"items": history}


@router.post("/notification-webhooks/resend", status_code=204)
async def resend_delivery_receipt(request: Request, db: Session = Depends(get_db)):
    settings = load_channel_settings()
    if not settings.email_webhook_secret:
        raise HTTPException(404, "Email delivery receipts are not configured.")
    raw = bytearray()
    async for chunk in request.stream():
        raw.extend(chunk)
        if len(raw) > 65536:
            raise HTTPException(413, "Receipt is too large.")
    try:
        receipt = verified_email_receipt(bytes(raw), request.headers, settings.email_webhook_secret, datetime.now(timezone.utc))
    except (ValueError, UnicodeError) as error:
        raise HTTPException(401, "Invalid provider delivery receipt.") from error
    if receipt and not await run_in_threadpool(apply_email_receipt, db, *receipt):
        # A receipt can arrive before a worker saves the provider's message ID.
        raise HTTPException(503, "Delivery is not recorded yet. Retry this receipt.", headers={"Retry-After": "30"})
    return Response(status_code=204)
