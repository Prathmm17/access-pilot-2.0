from datetime import datetime, timezone
import uuid
from sqlalchemy import DateTime, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column
from app.db.base import Base


def _uuid() -> str:
    return str(uuid.uuid4())


def _now() -> datetime:
    return datetime.now(timezone.utc)


class AgentSessionRecord(Base):
    __tablename__ = "agent_sessions"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    trueforge_session_id: Mapped[str] = mapped_column(
        String(128), unique=True, index=True
    )
    employee_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("employees.id"), index=True
    )
    agent_name: Mapped[str] = mapped_column(String(80))
    status: Mapped[str] = mapped_column(String(32), default="active", index=True)
    title: Mapped[str] = mapped_column(String(200))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, onupdate=_now
    )


class ExecutionPlan(Base):
    __tablename__ = "execution_plans"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    session_record_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("agent_sessions.id"), index=True
    )
    plan_code: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    goal: Mapped[str] = mapped_column(Text)
    steps_json: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(32), default="planned")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class WorkflowState(Base):
    __tablename__ = "workflow_states"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    session_record_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("agent_sessions.id"), index=True
    )
    operation_id: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    current_step: Mapped[int] = mapped_column(Integer, default=1)
    total_steps: Mapped[int] = mapped_column(Integer, default=1)
    state: Mapped[str] = mapped_column(String(32), default="initialized")
    context_json: Mapped[str] = mapped_column(Text, default="{}")
    version: Mapped[int] = mapped_column(Integer, default=1)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_now, onupdate=_now
    )


class ActionReceipt(Base):
    __tablename__ = "action_receipts"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    operation_id: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    session_record_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("agent_sessions.id"), nullable=True, index=True
    )
    adapter_name: Mapped[str] = mapped_column(String(64))
    action_name: Mapped[str] = mapped_column(String(80))
    target_resource: Mapped[str] = mapped_column(String(160))
    status: Mapped[str] = mapped_column(String(32), default="succeeded")
    payload_json: Mapped[str] = mapped_column(Text, default="{}")
    result_json: Mapped[str] = mapped_column(Text, default="{}")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
