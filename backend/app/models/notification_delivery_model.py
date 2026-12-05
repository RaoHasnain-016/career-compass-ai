from uuid import uuid4

from sqlalchemy import (
    CheckConstraint, Column, DateTime, ForeignKey, ForeignKeyConstraint, Index, Integer, JSON, String, Uuid, func, text,
)

from app.database import Base


class NotificationEvent(Base):
    __tablename__ = "notification_events"
    __table_args__ = (Index("ix_notification_events_user_occurred", "user_id", "occurred_at"),)

    user_id = Column(Uuid, ForeignKey("users.user_id", ondelete="CASCADE"), primary_key=True)
    event_key = Column(String(120), primary_key=True)
    event_type = Column(String(48), nullable=False)
    payload = Column(JSON, nullable=False)
    occurred_at = Column(DateTime(timezone=True), nullable=False)
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())


class NotificationDelivery(Base):
    __tablename__ = "notification_deliveries"
    __table_args__ = (
        ForeignKeyConstraint(("user_id", "event_key"), ("notification_events.user_id", "notification_events.event_key"),
                             ondelete="CASCADE"),
        CheckConstraint("channel IN ('in_app','email','push')", name="ck_notification_delivery_channel"),
        CheckConstraint("status IN ('queued','processing','retry_scheduled','sent','delivered','permanently_failed','cancelled')",
                        name="ck_notification_delivery_status"),
        Index("ux_notification_delivery_channel", "user_id", "event_key", "channel", unique=True),
        Index("ix_notification_delivery_ready", "status", "next_attempt_at"),
        Index("ix_notification_delivery_provider_id", "provider_id", unique=True),
        Index("ix_notification_delivery_created", "created_at", "delivery_id"),
    )

    delivery_id = Column(Uuid, primary_key=True, default=uuid4)
    user_id = Column(Uuid, nullable=False)
    event_key = Column(String(120), nullable=False)
    channel = Column(String(16), nullable=False)
    status = Column(String(24), nullable=False)
    target_hash = Column(String(64), nullable=True)
    attempt_count = Column(Integer, nullable=False, default=0, server_default="0")
    next_attempt_at = Column(DateTime(timezone=True), nullable=True)
    last_attempt_at = Column(DateTime(timezone=True), nullable=True)
    lease_token = Column(Uuid, nullable=True)
    provider_id = Column(String(160), nullable=True)
    provider_status = Column(String(80), nullable=True)
    delivered_at = Column(DateTime(timezone=True), nullable=True)
    manual_retry_at = Column(DateTime(timezone=True), nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())


class NotificationAttempt(Base):
    __tablename__ = "notification_delivery_attempts"

    delivery_id = Column(Uuid, ForeignKey("notification_deliveries.delivery_id", ondelete="CASCADE"), primary_key=True)
    number = Column(Integer, primary_key=True)
    started_at = Column(DateTime(timezone=True), nullable=False)
    finished_at = Column(DateTime(timezone=True), nullable=True)
    result = Column(String(24), nullable=True)
    provider_status = Column(String(80), nullable=True)


class NotificationPushSubscription(Base):
    __tablename__ = "notification_push_subscriptions"
    __table_args__ = (Index("ux_notification_push_endpoint", "endpoint_hash", unique=True),)

    user_id = Column(Uuid, ForeignKey("users.user_id", ondelete="CASCADE"), primary_key=True)
    endpoint_hash = Column(String(64), nullable=False)
    subscription = Column(JSON, nullable=False)
    enabled_at = Column(DateTime(timezone=True), nullable=False)


class NotificationScanCursor(Base):
    __tablename__ = "notification_scan_cursor"
    __table_args__ = (CheckConstraint("id = 1", name="ck_notification_single_scan_cursor"),)

    id = Column(Integer, primary_key=True, server_default=text("1"))
    after_user_id = Column(Uuid, nullable=True)
