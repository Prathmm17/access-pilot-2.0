"""Phase 5 API routes for Shadow Execution, AI Guardian, Time Machine, Problem Radar, RootCause Intelligence & Proof of Work."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any
from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.guardian_advisor import evaluate_with_guardian
from app.core.memory_hygiene import sanitize_memory_candidate, validate_recalled_memory_context
from app.core.policy_firewall import TOOL_POLICY_REGISTRY
from app.core.problem_radar import (
    list_radar_jobs,
    mark_radar_job_dispatched,
    run_problem_radar_scan,
)
from app.core.proof_of_work import generate_and_verify_proof_of_work
from app.core.rbac import require_roles
from app.core.root_cause import analyze_root_causes
from app.core.sandbox_validator import sanitize_for_sandbox_input, validate_sandbox_output
from app.core.security import get_current_employee
from app.core.shadow_engine import simulate_action
from app.core.skill_validator import validate_all_repo_skills
from app.core.time_machine import execute_rollback, propose_rollback
from app.db.session import get_db
from app.models.employees import Employee
from app.models.intelligence import (
    ActionJournalEntry,
    ExecutionProofReceipt,
    GuardianReview,
    RootCauseAnalysis,
    ShadowSimulation,
)

router = APIRouter(prefix="/api/v1/modules", tags=["intelligence-modules"])


class ShadowSimulateRequest(BaseModel):
    action_type: str = Field(..., min_length=3, max_length=64)
    arguments: dict[str, Any] = Field(default_factory=dict)
    persist: bool = True


class GuardianReviewRequest(BaseModel):
    action_type: str = Field(..., min_length=3, max_length=64)
    arguments: dict[str, Any] = Field(default_factory=dict)
    trueforge_session_id: str | None = Field(default=None, max_length=128)
    specialist_output: dict[str, Any] | None = None


class ProposeRollbackRequest(BaseModel):
    session_id: str | None = Field(default=None, max_length=128)
    plan_code: str | None = Field(default=None, max_length=64)
    operation_id: str | None = Field(default=None, max_length=64)


class ExecuteRollbackRequest(BaseModel):
    journal_code: str = Field(..., min_length=4, max_length=64)
    reason: str = Field(..., min_length=5, max_length=500)


class RadarScanRequest(BaseModel):
    expiry_window_hours: int = Field(default=72, ge=1, le=720)
    onboarding_window_days: int = Field(default=21, ge=1, le=90)


class RadarDispatchRequest(BaseModel):
    trueforge_session_id: str = Field(..., min_length=4, max_length=128)


class RootCauseAnalyzeRequest(BaseModel):
    focus_service: str | None = Field(default=None, max_length=80)
    persist: bool = True


class ProofVerifyRequest(BaseModel):
    trueforge_session_id: str | None = Field(default=None, max_length=128)
    plan_code: str | None = Field(default=None, max_length=64)
    simulation_id: str | None = Field(default=None, max_length=64)
    execution_time_ms: float = Field(default=0.0, ge=0.0)


@router.post("/shadow/simulate")
def post_shadow_simulate(
    payload: ShadowSimulateRequest,
    current_user: Employee = Depends(get_current_employee),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    res = simulate_action(
        db,
        actor=current_user,
        action_type=payload.action_type,
        arguments=payload.arguments,
        persist=payload.persist,
    )
    if payload.persist:
        db.commit()
    return res


@router.get("/shadow/simulations")
def get_shadow_simulations(
    limit: int = Query(default=25, ge=1, le=100),
    current_user: Employee = Depends(get_current_employee),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    stmt = select(ShadowSimulation).order_by(ShadowSimulation.created_at.desc())
    if current_user.role not in {"it_admin", "hr_admin", "auditor"}:
        stmt = stmt.where(ShadowSimulation.actor_id == current_user.id)
    rows = list(db.scalars(stmt.limit(limit)).all())
    return [
        {
            "simulation_id": r.simulation_id,
            "plan_hash": r.plan_hash,
            "action_type": r.action_type,
            "target_resource": r.target_resource,
            "risk_level": r.risk_level,
            "risk_score": r.risk_score,
            "policy_violations": json.loads(r.policy_violations_json or "[]"),
            "safer_alternatives": json.loads(r.safer_alternatives_json or "[]"),
            "created_at": r.created_at.isoformat(),
        }
        for r in rows
    ]


@router.post("/guardian/review")
def post_guardian_review(
    payload: GuardianReviewRequest,
    current_user: Employee = Depends(get_current_employee),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    res = evaluate_with_guardian(
        db,
        actor=current_user,
        action_type=payload.action_type,
        arguments=payload.arguments,
        trueforge_session_id=payload.trueforge_session_id,
        specialist_output=payload.specialist_output,
        persist=True,
    )
    db.commit()
    return res


@router.get("/guardian/reviews")
def get_guardian_reviews(
    limit: int = Query(default=25, ge=1, le=100),
    current_user: Employee = Depends(get_current_employee),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    stmt = select(GuardianReview).order_by(GuardianReview.created_at.desc())
    if current_user.role not in {"it_admin", "hr_admin", "auditor"}:
        stmt = stmt.where(GuardianReview.requester_id == current_user.id)
    rows = list(db.scalars(stmt.limit(limit)).all())
    return [
        {
            "review_code": r.review_code,
            "trueforge_session_id": r.trueforge_session_id,
            "trueforge_agent_name": r.trueforge_agent_name,
            "simulation_id": r.simulation_id,
            "recommendation": r.recommendation,
            "confidence": r.confidence,
            "reasons": json.loads(r.reasons_json or "[]"),
            "policy_citations": json.loads(r.policy_citations_json or "[]"),
            "missing_information": json.loads(r.missing_information_json or "[]"),
            "advisory_only": r.advisory_only,
            "created_at": r.created_at.isoformat(),
        }
        for r in rows
    ]


@router.get("/time-machine/journals")
def get_time_machine_journals(
    session_id: str | None = None,
    plan_code: str | None = None,
    limit: int = Query(default=30, ge=1, le=100),
    current_user: Employee = Depends(get_current_employee),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    stmt = select(ActionJournalEntry).order_by(ActionJournalEntry.created_at.desc())
    if session_id:
        stmt = stmt.where(ActionJournalEntry.trueforge_session_id == session_id)
    if plan_code:
        stmt = stmt.where(ActionJournalEntry.plan_code == plan_code)
    if current_user.role not in {"it_admin", "hr_admin", "auditor"}:
        stmt = stmt.where(ActionJournalEntry.actor_id == current_user.id)
    rows = list(db.scalars(stmt.limit(limit)).all())
    return [
        {
            "journal_code": r.journal_code,
            "operation_id": r.operation_id,
            "trueforge_session_id": r.trueforge_session_id,
            "plan_code": r.plan_code,
            "action_name": r.action_name,
            "target_table": r.target_table,
            "target_id": r.target_id,
            "before_state": json.loads(r.before_state_json or "{}"),
            "after_state": json.loads(r.after_state_json or "{}"),
            "before_version": r.before_version,
            "after_version": r.after_version,
            "is_compensable": r.is_compensable,
            "compensating_action": r.compensating_action,
            "non_compensable_reason": r.non_compensable_reason,
            "status": r.status,
            "created_at": r.created_at.isoformat(),
        }
        for r in rows
    ]


@router.post("/time-machine/propose-rollback")
def post_propose_rollback(
    payload: ProposeRollbackRequest,
    current_user: Employee = Depends(get_current_employee),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    proposal = propose_rollback(
        db,
        session_id=payload.session_id,
        plan_code=payload.plan_code,
        operation_id=payload.operation_id,
    )
    if current_user.role not in {"it_admin", "hr_admin", "auditor"}:
        owned_ops = set(
            db.scalars(
                select(ActionJournalEntry.operation_id).where(ActionJournalEntry.actor_id == current_user.id)
            ).all()
        )
        for item in [*proposal["compensable_actions"], *proposal["non_compensable_actions"], *proposal["concurrent_conflicts"]]:
            if item["operation_id"] not in owned_ops:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Cannot inspect rollback plans for another employee's session.",
                )
    return proposal


@router.post("/time-machine/rollback")
def post_execute_rollback(
    payload: ExecuteRollbackRequest,
    current_user: Employee = Depends(require_roles("it_admin", "hr_admin")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return execute_rollback(
        db,
        actor=current_user,
        journal_code=payload.journal_code,
        reason=payload.reason,
        commit=True,
    )


@router.post("/radar/scan")
def post_radar_scan(
    payload: RadarScanRequest | None = None,
    current_user: Employee = Depends(require_roles("it_admin", "hr_admin", "manager", "auditor")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    req = payload or RadarScanRequest()
    return run_problem_radar_scan(
        db,
        triggered_by=current_user,
        expiry_window_hours=req.expiry_window_hours,
        onboarding_window_days=req.onboarding_window_days,
    )


@router.get("/radar/jobs")
def get_radar_jobs_route(
    category: str | None = None,
    status_filter: str | None = None,
    limit: int = Query(default=50, ge=1, le=100),
    _current_user: Employee = Depends(require_roles("it_admin", "hr_admin", "manager", "auditor")),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    return list_radar_jobs(db, category=category, status_filter=status_filter, limit=limit)


@router.post("/radar/jobs/{job_code}/dispatch")
def post_radar_dispatch(
    job_code: str,
    payload: RadarDispatchRequest,
    current_user: Employee = Depends(require_roles("it_admin", "hr_admin")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return mark_radar_job_dispatched(
        db,
        job_id_or_code=job_code,
        trueforge_session_id=payload.trueforge_session_id,
        actor=current_user,
    )


@router.post("/root-cause/analyze")
def post_root_cause_analyze(
    payload: RootCauseAnalyzeRequest | None = None,
    current_user: Employee = Depends(require_roles("it_admin", "hr_admin", "manager", "auditor")),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    req = payload or RootCauseAnalyzeRequest()
    res = analyze_root_causes(
        db,
        actor=current_user,
        focus_service=req.focus_service,
        persist=req.persist,
    )
    if req.persist:
        db.commit()
    return res


@router.get("/root-cause/reports")
def get_root_cause_reports(
    limit: int = Query(default=20, ge=1, le=100),
    current_user: Employee = Depends(get_current_employee),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    stmt = select(RootCauseAnalysis).order_by(RootCauseAnalysis.created_at.desc())
    if current_user.role not in {"it_admin", "hr_admin", "auditor"}:
        stmt = stmt.where(RootCauseAnalysis.requester_id == current_user.id)
    rows = list(db.scalars(stmt.limit(limit)).all())
    return [
        {
            "analysis_code": r.analysis_code,
            "error_signatures": json.loads(r.error_signatures_json or "[]"),
            "confirmed_causes": json.loads(r.confirmed_causes_json or "[]"),
            "hypotheses": json.loads(r.hypotheses_json or "[]"),
            "recommended_plan": json.loads(r.recommended_plan_json or "[]"),
            "created_at": r.created_at.isoformat(),
        }
        for r in rows
    ]


@router.post("/proof/verify")
def post_proof_verify(
    payload: ProofVerifyRequest,
    request: Request,
    current_user: Employee = Depends(get_current_employee),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    res = generate_and_verify_proof_of_work(
        db,
        actor=current_user,
        trueforge_session_id=payload.trueforge_session_id,
        plan_code=payload.plan_code,
        simulation_id=payload.simulation_id,
        request_id=request.headers.get("X-Correlation-ID"),
        execution_time_ms=payload.execution_time_ms,
    )
    db.commit()
    return res


@router.get("/proof/receipts")
def get_proof_receipts(
    session_id: str | None = None,
    limit: int = Query(default=25, ge=1, le=100),
    current_user: Employee = Depends(get_current_employee),
    db: Session = Depends(get_db),
) -> list[dict[str, Any]]:
    stmt = select(ExecutionProofReceipt).order_by(ExecutionProofReceipt.created_at.desc())
    if session_id:
        stmt = stmt.where(ExecutionProofReceipt.trueforge_session_id == session_id)
    if current_user.role not in {"it_admin", "hr_admin", "auditor"}:
        stmt = stmt.where(ExecutionProofReceipt.authenticated_requester_id == current_user.id)
    rows = list(db.scalars(stmt.limit(limit)).all())
    return [
        {
            "receipt_code": r.receipt_code,
            "request_id": r.request_id,
            "trueforge_session_id": r.trueforge_session_id,
            "policy_code": r.policy_code,
            "policy_version": r.policy_version,
            "simulation_id": r.simulation_id,
            "verification_result": r.verification_result,
            "before_state": json.loads(r.before_state_json or "{}"),
            "after_state": json.loads(r.after_state_json or "{}"),
            "human_approval_evidence": json.loads(r.human_approval_evidence_json or "[]"),
            "operation_ids": json.loads(r.operation_ids_json or "[]"),
            "errors": json.loads(r.errors_json or "[]"),
            "unresolved_actions": json.loads(r.unresolved_actions_json or "[]"),
            "execution_time_ms": r.execution_time_ms,
            "receipt_hash": r.receipt_hash,
            "created_at": r.created_at.isoformat(),
        }
        for r in rows
    ]


class SandboxValidateRequest(BaseModel):
    calculation_type: str = Field(..., min_length=3, max_length=64)
    raw_input: dict[str, Any] = Field(default_factory=dict)
    sandbox_output: dict[str, Any] = Field(default_factory=dict)


class MemorySanitizeRequest(BaseModel):
    memory_text: str = Field(..., min_length=1, max_length=2000)
    category: str = Field(default="verified_resolution_pattern")
    policy_code: str = Field(default="POL-IT-ACCESS")
    scope: str = Field(default="user")


class MemoryRevalidateRequest(BaseModel):
    memory_record: dict[str, Any] = Field(default_factory=dict)


@router.get("/capabilities/skills-validate")
def get_validated_repo_skills(
    current_user: Employee = Depends(get_current_employee),
) -> dict[str, Any]:
    """Validate all SKILL.md playbooks in repo `skills/` against active MCP tool contracts."""
    _ = current_user
    repo_root = Path(__file__).resolve().parents[4]
    known_tools = {tool_name for (_, tool_name) in TOOL_POLICY_REGISTRY.keys()}
    return validate_all_repo_skills(repo_root, known_tool_names=known_tools)


@router.post("/capabilities/sandbox-validate")
def post_sandbox_validate(
    payload: SandboxValidateRequest,
    current_user: Employee = Depends(get_current_employee),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Apply input minimization & deterministic backend validation around TrueForge sandbox calculations."""
    _ = current_user
    sanitized = sanitize_for_sandbox_input(payload.raw_input)
    validation = validate_sandbox_output(
        db,
        calculation_type=payload.calculation_type,
        sandbox_output=payload.sandbox_output,
    )
    return {"sanitized_input": sanitized, "output_validation": validation}


@router.post("/capabilities/memory-sanitize")
def post_memory_sanitize(
    payload: MemorySanitizeRequest,
    current_user: Employee = Depends(get_current_employee),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Enforce memory content hygiene & user/org namespace binding before external memory write."""
    return sanitize_memory_candidate(
        db,
        actor=current_user,
        memory_text=payload.memory_text,
        category=payload.category,
        policy_code=payload.policy_code,
        scope=payload.scope,
    )


@router.post("/capabilities/memory-revalidate")
def post_memory_revalidate(
    payload: MemoryRevalidateRequest,
    current_user: Employee = Depends(get_current_employee),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Enforce cross-user isolation & live policy version revalidation before acting on recalled memory."""
    return validate_recalled_memory_context(
        db,
        requester=current_user,
        memory_record=payload.memory_record,
    )


def _evaluation_reports_dir() -> Path:
    return Path(__file__).resolve().parents[4] / "evaluation" / "reports"


@router.get("/evaluation/latest")
def get_latest_evaluation_report(
    current_user: Employee = Depends(get_current_employee),
) -> dict[str, Any]:
    """Read the latest Phase 8 evaluation report if generated; never fabricate metrics."""
    _ = current_user
    report_path = _evaluation_reports_dir() / "latest_report.json"
    if not report_path.is_file():
        return {
            "available": False,
            "report": None,
            "reason": "No evaluation report generated yet. Run evaluation/run_eval.py to produce latest_report.json.",
        }
    try:
        raw = json.loads(report_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        return {
            "available": False,
            "report": None,
            "reason": f"Evaluation report could not be parsed cleanly: {exc}",
        }
    results = raw.get("results") or []
    summary = {
        "report_version": raw.get("report_version"),
        "generated_at": raw.get("generated_at"),
        "dataset_counts": raw.get("dataset_counts") or {},
        "split_counts": raw.get("split_counts") or {},
        "execution_counts": raw.get("execution_counts") or {},
        "model_versions_observed": raw.get("model_versions_observed") or [],
        "metrics_overall": raw.get("metrics_overall") or {},
        "metrics_by_split": raw.get("metrics_by_split") or {},
        "category_breakdown": raw.get("category_breakdown") or [],
        "stochastic_runs": raw.get("stochastic_runs") or [],
        "chaos_checks": raw.get("chaos_checks") or [],
        "limitations": raw.get("limitations") or [],
        "results_count": len(results),
    }
    return {"available": True, "report": summary, "reason": None}


@router.get("/evaluation/latest.csv")
def get_latest_evaluation_csv(
    current_user: Employee = Depends(get_current_employee),
) -> PlainTextResponse:
    """Serve the latest Phase 8 CSV report if present."""
    _ = current_user
    csv_path = _evaluation_reports_dir() / "latest_report.csv"
    if not csv_path.is_file():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Latest evaluation CSV report has not been generated yet.",
        )
    return PlainTextResponse(
        content=csv_path.read_text(encoding="utf-8"),
        media_type="text/csv; charset=utf-8",
    )
