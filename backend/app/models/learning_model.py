from sqlalchemy import Boolean, CheckConstraint, Column, DateTime, ForeignKey, Index, Integer, JSON, String, Text, false, func
from sqlalchemy.dialects.postgresql import UUID

from app.database import Base


class LearningCourse(Base):
    __tablename__ = "learning_courses"
    __table_args__ = (
        CheckConstraint("publication_status IN ('draft', 'published', 'archived')", name="ck_learning_course_publication"),
        Index("ix_learning_courses_publication", "publication_status", "published_at"),
        Index("ix_learning_courses_verification", "provenance", "last_verified_at"),
    )

    id = Column(String(120), primary_key=True)
    source_url = Column(Text, nullable=False, unique=True)
    provenance = Column(String(20), nullable=False)
    content = Column(JSON, nullable=False)
    publication_status = Column(String(20), nullable=False, default="draft", server_default="draft")
    verification_status = Column(String(20), nullable=False, default="unverified", server_default="unverified")
    last_verified_at = Column(DateTime(timezone=True))
    published_at = Column(DateTime(timezone=True))
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())


class LearningState(Base):
    __tablename__ = "learning_student_state"
    __table_args__ = (Index("ix_learning_student_state_course", "course_id"),)

    user_id = Column(UUID(as_uuid=True), ForeignKey("users.user_id", ondelete="CASCADE"), primary_key=True)
    course_id = Column(String(120), ForeignKey("learning_courses.id", ondelete="CASCADE"), primary_key=True)
    saved = Column(Boolean, nullable=False, default=False, server_default=false())
    dismissed = Column(Boolean, nullable=False, default=False, server_default=false())
    completed_lesson_ids = Column(JSON, nullable=False, default=list, server_default="[]")
    activity_days = Column(JSON, nullable=False, default=list, server_default="[]")
    last_lesson_id = Column(String(120))
    last_accessed_at = Column(DateTime(timezone=True))
    completed_at = Column(DateTime(timezone=True))
    first_completed_at = Column(DateTime(timezone=True))
    first_check_passed_at = Column(DateTime(timezone=True))
    studio = Column(JSON, nullable=False, default=dict, server_default="{}")


class LearningPlan(Base):
    __tablename__ = "learning_student_plans"
    __table_args__ = (
        CheckConstraint("weekly_minutes BETWEEN 15 AND 2400", name="ck_learning_plan_minutes"),
        CheckConstraint("weekly_target BETWEEN 1 AND 12", name="ck_learning_plan_target"),
    )

    user_id = Column(UUID(as_uuid=True), ForeignKey("users.user_id", ondelete="CASCADE"), primary_key=True)
    goal_id = Column(String(120))
    weekly_minutes = Column(Integer, nullable=False)
    weekly_target = Column(Integer, nullable=False)
    weeks = Column(JSON, nullable=False)
    updated_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
