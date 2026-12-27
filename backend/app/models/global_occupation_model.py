from sqlalchemy import Boolean, Column, DateTime, Index, JSON, String, Text, func

from app.database import Base


class GlobalOccupation(Base):
    """Imported occupational taxonomy record; not an education eligibility rule."""

    __tablename__ = "global_occupations"
    __table_args__ = (
        Index("ix_global_occupations_active_title", "active", "title"),
        Index("ix_global_occupations_isco_code", "isco_code"),
    )

    occupation_id = Column(String(80), primary_key=True)
    source_uri = Column(String(1000), nullable=False, unique=True)
    title = Column(String(300), nullable=False)
    description = Column(Text, nullable=False, default="")
    field = Column(String(160), nullable=False, default="Occupation")
    isco_code = Column(String(32), nullable=True)
    skills = Column(JSON, nullable=False, default=list)
    aliases = Column(JSON, nullable=False, default=list)
    source_id = Column(String(40), nullable=False, default="esco")
    source_version = Column(String(80), nullable=False, default="live-api")
    active = Column(Boolean, nullable=False, default=True)
    imported_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())
    updated_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now(), onupdate=func.now())
