from datetime import datetime, timezone
import uuid
from sqlalchemy import Boolean, DateTime, Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column
from app.db.base import Base


def _uuid() -> str:
    return str(uuid.uuid4())


def _now() -> datetime:
    return datetime.now(timezone.utc)


class RepoWorkspace(Base):
    __tablename__ = "repo_workspaces"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    slug: Mapped[str] = mapped_column(String(120), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(120))
    visibility: Mapped[str] = mapped_column(String(32), default="private")
    default_branch: Mapped[str] = mapped_column(String(64), default="main")
    owner_department_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("departments.id")
    )
    description: Mapped[str] = mapped_column(Text)


class SlackChannel(Base):
    __tablename__ = "slack_channels"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    workspace_name: Mapped[str] = mapped_column(String(80), default="nexora-hq")
    channel_name: Mapped[str] = mapped_column(String(80), unique=True, index=True)
    is_private: Mapped[bool] = mapped_column(Boolean, default=False)
    topic: Mapped[str] = mapped_column(String(255))
    department_id: Mapped[str] = mapped_column(String(36), ForeignKey("departments.id"))


class InternalDashboard(Base):
    __tablename__ = "internal_dashboards"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    slug: Mapped[str] = mapped_column(String(120), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(140))
    category: Mapped[str] = mapped_column(String(64))
    sensitivity: Mapped[str] = mapped_column(String(32), default="restricted")
    owner_department_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("departments.id")
    )


class ServiceHealth(Base):
    __tablename__ = "service_health"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    service_name: Mapped[str] = mapped_column(String(80), unique=True, index=True)
    category: Mapped[str] = mapped_column(String(48))
    status: Mapped[str] = mapped_column(String(32), default="healthy")
    latency_ms: Mapped[int] = mapped_column(Integer, default=25)
    uptime_pct: Mapped[float] = mapped_column(Float, default=99.95)
    owner_team: Mapped[str] = mapped_column(String(80))
    checked_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    version: Mapped[int] = mapped_column(Integer, default=1)


class IncidentLog(Base):
    __tablename__ = "incident_logs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    incident_code: Mapped[str] = mapped_column(String(32), unique=True, index=True)
    service_name: Mapped[str] = mapped_column(String(80), index=True)
    severity: Mapped[str] = mapped_column(String(16))
    status: Mapped[str] = mapped_column(String(32), default="open")
    summary: Mapped[str] = mapped_column(Text)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    resolved_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
