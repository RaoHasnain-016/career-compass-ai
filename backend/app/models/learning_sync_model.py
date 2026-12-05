from sqlalchemy import Boolean, Column, DateTime, Integer, JSON, String, true

from app.database import Base


class LearningSyncSource(Base):
    """Current schedule, lease and audit totals for a known publisher connector."""

    __tablename__ = "learning_sync_sources"

    id = Column(String(32), primary_key=True)
    enabled = Column(Boolean, nullable=False, default=True, server_default=true())
    status = Column(String(24), nullable=False, default="idle", server_default="idle")
    lease_token = Column(String(36))
    lease_until = Column(DateTime(timezone=True))
    next_run_at = Column(DateTime(timezone=True))
    last_started_at = Column(DateTime(timezone=True))
    last_finished_at = Column(DateTime(timezone=True))
    last_success_at = Column(DateTime(timezone=True))
    last_failure_at = Column(DateTime(timezone=True))
    failure_count = Column(Integer, nullable=False, default=0, server_default="0")
    total_imported = Column(Integer, nullable=False, default=0, server_default="0")
    last_error = Column(String(240))
    last_counts = Column(JSON, nullable=False, default=dict, server_default="{}")
