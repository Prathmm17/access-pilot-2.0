"""Phase 5 database models: Shadow Execution, AI Guardian, Time Machine, Problem Radar, RootCause Intelligence, Proof of Work."""

from datetime import datetime, timezone
import uuid
from sqlalchemy import Boolean, DateTime, Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column
from app.db.base import Base


def _uuid() -> str:
    return str(uuid.uuid4())


def _now() -> datetime:
    return datetime.now(timezone.utc)


class ShadowSimulation(Base):
    __tablename__ = "shadow_simulations"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    simulation_id: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    plan_hash: Mapped[str] = mapped_column(String(64), index=True)
    actor_id: Mapped[str] = mapped_column(String(36), ForeignKey("employees.id"), index=True)
    action_type: Mapped[str] = mapped_column(String(64), index=True)
    target_resource: Mapped[str] = mapped_column(String(160))
    risk_level: Mapped[str] = mapped_column(String(24), index=True)
    risk_score: Mapped[int] = mapped_column(Integer, default=0)
    before_state_json: Mapped[str] = mapped_column(Text, default="{}")
    after_state_json: Mapped[str] = mapped_column(Text, default="{}")
    affected_resources_json: Mapped[str] = mapped_column(Text, default="[]")
    policy_violations_json: Mapped[str] = mapped_column(Text, default="[]")
    safer_alternatives_json: Mapped[str] = mapped_column(Text, default="[]")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class GuardianReview(Base):
    __tablename__ = "guardian_reviews"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    review_code: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    trueforge_session_id: Mapped[str | None] = mapped_column(String(128), nullable=True, index=True)
    trueforge_agent_name: Mapped[str] = mapped_column(String(80), default="accesspilot-guardian-agent")
    simulation_id: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    requester_id: Mapped[str] = mapped_column(String(36), ForeignKey("employees.id"), index=True)
    recommendation: Mapped[str] = mapped_column(String(40), index=True)
    confidence: Mapped[float] = mapped_column(Float, default=0.85)
    reasons_json: Mapped[str] = mapped_column(Text, default="[]")
    policy_citations_json: Mapped[str] = mapped_column(Text, default="[]")
    suggested_modifications_json: Mapped[str] = mapped_column(Text, default="[]")
    missing_information_json: Mapped[str] = mapped_column(Text, default="[]")
    advisory_only: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class ActionJournalEntry(Base):
    __tablename__ = "action_journal_entries"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    journal_code: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    operation_id: Mapped[str] = mapped_column(String(64), index=True)
    trueforge_session_id: Mapped[str | None] = mapped_column(String(128), nullable=True, index=True)
    plan_code: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    actor_id: Mapped[str] = mapped_column(String(36), ForeignKey("employees.id"), index=True)
    action_name: Mapped[str] = mapped_column(String(80), index=True)
    target_table: Mapped[str] = mapped_column(String(64), index=True)
    target_id: Mapped[str] = mapped_column(String(64), index=True)
    before_state_json: Mapped[str] = mapped_column(Text, default="{}")
    after_state_json: Mapped[str] = mapped_column(Text, default="{}")
    before_version: Mapped[int | None] = mapped_column(Integer, nullable=True)
    after_version: Mapped[int | None] = mapped_column(Integer, nullable=True)
    is_compensable: Mapped[bool] = mapped_column(Boolean, default=True)
    compensating_action: Mapped[str | None] = mapped_column(String(120), nullable=True)
    non_compensable_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(32), default="applied", index=True)
    compensated_operation_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    compensated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class RadarAlertJob(Base):
    __tablename__ = "radar_alert_jobs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    job_code: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    category: Mapped[str] = mapped_column(String(64), index=True)
    severity: Mapped[str] = mapped_column(String(24), index=True)
    dedup_fingerprint: Mapped[str] = mapped_column(String(64), index=True)
    subject_type: Mapped[str] = mapped_column(String(48))
    subject_id: Mapped[str] = mapped_column(String(120))
    title: Mapped[str] = mapped_column(String(200))
    summary: Mapped[str] = mapped_column(Text)
    recommended_workflow: Mapped[str] = mapped_column(String(64))
    evidence_json: Mapped[str] = mapped_column(Text, default="{}")
    detection_count: Mapped[int] = mapped_column(Integer, default=1)
    status: Mapped[str] = mapped_column(String(32), default="open", index=True)
    queued_trueforge_session_id: Mapped[str | None] = mapped_column(String(128), nullable=True)
    first_detected_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
    last_detected_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class RootCauseAnalysis(Base):
    __tablename__ = "root_cause_analyses"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    analysis_code: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    requester_id: Mapped[str] = mapped_column(String(36), ForeignKey("employees.id"), index=True)
    correlated_services_json: Mapped[str] = mapped_column(Text, default="[]")
    correlated_ticket_ids_json: Mapped[str] = mapped_column(Text, default="[]")
    error_signatures_json: Mapped[str] = mapped_column(Text, default="[]")
    confirmed_causes_json: Mapped[str] = mapped_column(Text, default="[]")
    hypotheses_json: Mapped[str] = mapped_column(Text, default="[]")
    recommended_plan_json: Mapped[str] = mapped_column(Text, default="[]")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)


class ExecutionProofReceipt(Base):
    __tablename__ = "execution_proof_receipts"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    receipt_code: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    request_id: Mapped[str] = mapped_column(String(64), index=True)
    trueforge_session_id: Mapped[str | None] = mapped_column(String(128), nullable=True, index=True)
    trueforge_event_refs_json: Mapped[str] = mapped_column(Text, default="[]")
    authenticated_requester_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("employees.id"), index=True
    )
    policy_code: Mapped[str] = mapped_column(String(64))
    policy_version: Mapped[str] = mapped_column(String(24))
    simulation_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    human_approval_evidence_json: Mapped[str] = mapped_column(Text, default="{}")
    operation_ids_json: Mapped[str] = mapped_column(Text, default="[]")
    before_state_json: Mapped[str] = mapped_column(Text, default="{}")
    after_state_json: Mapped[str] = mapped_column(Text, default="{}")
    verification_result: Mapped[str] = mapped_column(String(32), index=True)
    errors_json: Mapped[str] = mapped_column(Text, default="[]")
    execution_time_ms: Mapped[float] = mapped_column(Float, default=0.0)
    unresolved_actions_json: Mapped[str] = mapped_column(Text, default="[]")
    receipt_hash: Mapped[str] = mapped_column(String(64), index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_now)
