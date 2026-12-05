from uuid import uuid4

from sqlalchemy import Boolean, Column, Date, DateTime, ForeignKey, Index, JSON, String, Text, Uuid, func, text

from app.database import Base


class EducationSource(Base):
    __tablename__ = "education_sources"

    source_id = Column(String(64), primary_key=True)
    name = Column(String(160), nullable=False)
    url = Column(String(1500), nullable=False, unique=True)
    country = Column(String(80), nullable=False)
    access_method = Column(String(24), nullable=False, default="manual")
    enabled = Column(Boolean, nullable=False, default=True)
    sync_state = Column(JSON, nullable=False, default=dict, server_default=text("'{}'"))
    sync_due_at = Column(DateTime(timezone=True), nullable=True)


class EducationOpportunity(Base):
    __tablename__ = "education_opportunities"
    __table_args__ = (
        Index("ix_education_opportunities_source", "source_id"),
        Index("ix_education_opportunities_status_date", "status", "published_at"),
        Index(
            "ix_education_opportunities_published_deadline", "deadline",
            postgresql_where=text("status = 'published' AND deadline IS NOT NULL"),
            sqlite_where=text("status = 'published' AND deadline IS NOT NULL"),
        ),
    )

    opportunity_id = Column(Uuid, primary_key=True, default=uuid4)
    source_id = Column(String(64), ForeignKey("education_sources.source_id"), nullable=False)
    url = Column(String(1500), nullable=False, unique=True)
    application_url = Column(String(1500), nullable=True)
    title = Column(String(180), nullable=False)
    summary = Column(Text, nullable=False)
    category = Column(String(32), nullable=False)
    organization = Column(String(160), nullable=False, default="")
    country = Column(String(80), nullable=False, default="")
    location = Column(String(120), nullable=False, default="")
    eligibility = Column(Text, nullable=False, default="")
    academic_levels = Column(JSON, nullable=False, default=list)
    fields = Column(JSON, nullable=False, default=list)
    qualifications = Column(JSON, nullable=False, default=list)
    institution = Column(String(160), nullable=False, default="")
    tags = Column(JSON, nullable=False, default=list)
    status = Column(String(24), nullable=False, default="draft")
    verification_note = Column(Text, nullable=False, default="")
    published_at = Column(DateTime(timezone=True), nullable=True)
    discovered_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    last_verified_at = Column(DateTime(timezone=True), nullable=True)
    deadline = Column(Date, nullable=True)
    expires_at = Column(DateTime(timezone=True), nullable=True)


class SavedEducationOpportunity(Base):
    __tablename__ = "saved_education_opportunities"
    __table_args__ = (Index("ix_saved_education_opportunity", "opportunity_id"),)

    user_id = Column(Uuid, ForeignKey("users.user_id", ondelete="CASCADE"), primary_key=True)
    opportunity_id = Column(Uuid, ForeignKey("education_opportunities.opportunity_id", ondelete="CASCADE"), primary_key=True)
    saved_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())


class StudentUpdatePreferences(Base):
    __tablename__ = "student_update_preferences"

    user_id = Column(Uuid, ForeignKey("users.user_id", ondelete="CASCADE"), primary_key=True)
    disabled_categories = Column(JSON, nullable=False, default=list)
    reminder_days = Column(JSON, nullable=False, default=lambda: [7, 3, 1])
    timezone = Column(String(80), nullable=False, default="UTC")
    email_enabled_at = Column(DateTime(timezone=True), nullable=True)
    email_target_hash = Column(String(64), nullable=True)
