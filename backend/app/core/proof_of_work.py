"""Module 7 — Proof of Work: tamper-evident execution receipts with independent DB post-verification."""

from __future__ import annotations

import hashlib
import json
from typing import Any
import uuid
from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.logging import correlation_id_ctx
from app.models.employees import Employee, OnboardingRecord
from app.models.governance import FirewallApprovalBridge, PermissionGrant
from app.models.hr_it import ITTicket, LeaveBalance, LeaveRequest
from app.models.intelligence import (
    ActionJournalEntry,
    ExecutionProofReceipt,
    ShadowSimulation,
)
from app.models.systems import IncidentLog, ServiceHealth
from app.models.workflows import ActionReceipt, AgentSessionRecord, ExecutionPlan, WorkflowState


def _hash_proof(payload: dict[str, Any]) -> str:
    canonical = json.dumps(payload, sort_keys=True, separators=(",", ":"), default=str)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _verify_live_target(db: Session, entry: ActionJournalEntry) -> tuple[bool, dict[str, Any]]:
    """Independently read live affected DB table/row to prove expected outcome actually holds."""
    after_snap = json.loads(entry.after_state_json or "{}")
    table = entry.target_table
    tid = entry.target_id

    if table == "permission_grants":
        row = db.get(PermissionGrant, tid)
        if row is None:
            return False, {"missing": True}
        expected_status = after_snap.get("status")
        ok = (row.status == expected_status) if entry.status != "compensated" else (row.status != expected_status or row.status == "revoked")
        return ok, {"id": row.id, "resource_id": row.resource_id, "status": row.status, "version": row.version}

    if table == "leave_requests":
        row = db.get(LeaveRequest, tid)
        if row is None:
            return False, {"missing": True}
        bal = db.scalar(
            select(LeaveBalance).where(
                LeaveBalance.employee_id == row.employee_id,
                LeaveBalance.leave_type == row.leave_type,
                LeaveBalance.year == row.start_date.year,
            )
        )
        expected_status = after_snap.get("status")
        ok = row.status == expected_status
        return ok, {
            "id": row.id,
            "status": row.status,
            "remaining_days": bal.remaining_days if bal else None,
        }

    if table == "onboarding_records":
        row = db.get(OnboardingRecord, tid)
        if row is None:
            return False, {"missing": True}
        ok = (
            row.laptop_provisioned == bool(after_snap.get("laptop_provisioned"))
            and row.accounts_provisioned == bool(after_snap.get("accounts_provisioned"))
        )
        return ok, {
            "id": row.id,
            "status": row.status,
            "laptop_provisioned": row.laptop_provisioned,
            "accounts_provisioned": row.accounts_provisioned,
            "policy_acknowledged": row.policy_acknowledged,
        }

    if table == "service_health":
        row = db.get(ServiceHealth, tid)
        if row is None:
            return False, {"missing": True}
        ok = row.status == after_snap.get("status")
        open_inc = db.scalar(
            select(IncidentLog).where(IncidentLog.service_name == row.service_name, IncidentLog.status != "resolved")
        )
        return ok, {
            "service_name": row.service_name,
            "status": row.status,
            "latency_ms": row.latency_ms,
            "open_incident_remaining": open_inc.incident_code if open_inc else None,
        }

    if table == "it_tickets":
        row = db.get(ITTicket, tid)
        if row is None:
            return False, {"missing": True}
        ok = row.status == after_snap.get("status")
        return ok, {"ticket_code": row.ticket_code, "status": row.status, "version": row.version}

    return False, {"unsupported_table": table}


def generate_and_verify_proof_of_work(
    db: Session,
    *,
    actor: Employee,
    trueforge_session_id: str | None = None,
    plan_code: str | None = None,
    simulation_id: str | None = None,
    request_id: str | None = None,
    execution_time_ms: float = 0.0,
    policy_code: str = "POL-IT-ACCESS",
    policy_version: str = "v2.1",
) -> dict[str, Any]:
    """Assemble and independently verify a complete Proof of Work receipt from live DB records."""
    req_id = request_id or correlation_id_ctx.get() or f"req-{uuid.uuid4().hex[:12]}"

    sess_rec = (
        db.scalar(
            select(AgentSessionRecord).where(
                AgentSessionRecord.trueforge_session_id == trueforge_session_id
            )
        )
        if trueforge_session_id
        else None
    )

    journals: list[ActionJournalEntry] = []
    if plan_code:
        journals = list(
            db.scalars(
                select(ActionJournalEntry)
                .where(ActionJournalEntry.plan_code == plan_code)
                .order_by(ActionJournalEntry.created_at)
            ).all()
        )
    if not journals and trueforge_session_id:
        journals = list(
            db.scalars(
                select(ActionJournalEntry)
                .where(ActionJournalEntry.trueforge_session_id == trueforge_session_id)
                .order_by(ActionJournalEntry.created_at)
            ).all()
        )

    bridges = (
        list(
            db.scalars(
                select(FirewallApprovalBridge)
                .where(FirewallApprovalBridge.trueforge_session_id == trueforge_session_id)
                .order_by(FirewallApprovalBridge.created_at)
            ).all()
        )
        if trueforge_session_id
        else []
    )

    sim_row = (
        db.scalar(select(ShadowSimulation).where(ShadowSimulation.simulation_id == simulation_id))
        if simulation_id
        else db.scalar(
            select(ShadowSimulation)
            .where(ShadowSimulation.actor_id == actor.id)
            .order_by(ShadowSimulation.created_at.desc())
        )
    )

    plan = (
        db.scalar(select(ExecutionPlan).where(ExecutionPlan.plan_code == plan_code))
        if plan_code
        else None
    )

    if actor.role not in {"it_admin", "hr_admin", "auditor"}:
        if sess_rec is not None and sess_rec.employee_id != actor.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Insufficient permissions to verify another employee's session.",
            )
        if plan is not None:
            plan_sess = db.get(AgentSessionRecord, plan.session_record_id)
            if plan_sess is not None and plan_sess.employee_id != actor.id:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Insufficient permissions to verify another employee's execution plan.",
                )
        if sim_row is not None and sim_row.actor_id != actor.id:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Insufficient permissions to verify another employee's simulation.",
            )
        for b in bridges:
            if actor.id not in {b.requester_id, b.approver_id}:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Insufficient permissions to verify another employee's approval bridge.",
                )
        for j in journals:
            if j.actor_id != actor.id:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Insufficient permissions to verify another employee's action journal.",
                )

    before_states: dict[str, Any] = {}
    after_states: dict[str, Any] = {}
    verified_checks: list[dict[str, Any]] = []
    errors: list[str] = []
    unresolved_actions: list[str] = []
    op_ids: list[str] = []

    for j in journals:
        key = f"{j.target_table}:{j.target_id}"
        op_ids.append(j.operation_id)
        before_states[key] = json.loads(j.before_state_json or "{}")
        live_ok, live_state = _verify_live_target(db, j)
        after_states[key] = live_state
        verified_checks.append(
            {
                "journal_code": j.journal_code,
                "action": j.action_name,
                "live_verified": live_ok,
                "live_state": live_state,
            }
        )
        if not live_ok:
            errors.append(f"Independent verification mismatch on {key} for journal {j.journal_code}.")
        if j.target_table == "onboarding_records" and live_state.get("policy_acknowledged") is False:
            unresolved_actions.append(f"Onboarding policy_acknowledged pending for {tid if (tid := j.target_id) else key}")

    if sess_rec is not None:
        wf_state = db.scalar(
            select(WorkflowState)
            .where(WorkflowState.session_record_id == sess_rec.id)
            .order_by(WorkflowState.updated_at.desc())
        )
        if wf_state:
            ctx = json.loads(wf_state.context_json or "{}")
            for st_name, st_val in (ctx.get("step_statuses") or {}).items():
                if st_val in {"pending", "failed", "partially_completed", "rejected"}:
                    unresolved_actions.append(f"{st_name}:{st_val}")

        receipts = list(
            db.scalars(
                select(ActionReceipt).where(ActionReceipt.session_record_id == sess_rec.id)
            ).all()
        )
        for r in receipts:
            if r.operation_id not in op_ids:
                op_ids.append(r.operation_id)

    event_refs = [
        {
            "trueforge_session_id": b.trueforge_session_id,
            "turn_id": b.trueforge_turn_id,
            "thread_id": b.trueforge_thread_id,
            "tool_call_id": b.trueforge_tool_call_id,
            "tool_name": b.tool_name,
        }
        for b in bridges
    ]
    approval_evidence = [
        {
            "bridge_id": b.id,
            "operation_id": b.operation_id,
            "status": b.status,
            "approver_id": b.approver_id,
            "decision_reason": b.decision_reason,
            "decided_at": b.decided_at.isoformat() if b.decided_at else None,
            "consumed_at": b.consumed_at.isoformat() if b.consumed_at else None,
            "params_hash": b.params_hash,
        }
        for b in bridges
    ]
    if bridges:
        policy_code = bridges[-1].policy_code
        policy_version = bridges[-1].policy_version

    if errors:
        verification_result = "mismatch"
    elif not journals and not bridges:
        verification_result = "no_mutations_recorded"
    elif unresolved_actions or (plan and plan.status in {"partially_completed", "pending_approval"}):
        verification_result = "partial"
    elif plan and plan.status in {"failed", "rejected"}:
        verification_result = plan.status
    else:
        verification_result = "verified"

    sim_summary = (
        {
            "simulation_id": sim_row.simulation_id,
            "plan_hash": sim_row.plan_hash,
            "risk_level": sim_row.risk_level,
            "risk_score": sim_row.risk_score,
        }
        if sim_row
        else None
    )

    receipt_code = f"POW-{uuid.uuid4().hex[:8].upper()}"
    proof_core = {
        "receipt_code": receipt_code,
        "request_id": req_id,
        "trueforge_session_id": trueforge_session_id,
        "event_refs": event_refs,
        "authenticated_requester_id": actor.id,
        "policy_code": policy_code,
        "policy_version": policy_version,
        "simulation": sim_summary,
        "human_approval_evidence": approval_evidence,
        "operation_ids": op_ids,
        "before_state": before_states,
        "after_state": after_states,
        "verification_result": verification_result,
        "errors": errors,
        "execution_time_ms": execution_time_ms,
        "unresolved_actions": unresolved_actions,
    }
    receipt_hash = _hash_proof(proof_core)

    db.add(
        ExecutionProofReceipt(
            receipt_code=receipt_code,
            request_id=req_id,
            trueforge_session_id=trueforge_session_id,
            trueforge_event_refs_json=json.dumps(event_refs, default=str),
            authenticated_requester_id=actor.id,
            policy_code=policy_code,
            policy_version=policy_version,
            simulation_id=sim_row.simulation_id if sim_row else None,
            human_approval_evidence_json=json.dumps(approval_evidence, default=str),
            operation_ids_json=json.dumps(op_ids, default=str),
            before_state_json=json.dumps(before_states, default=str),
            after_state_json=json.dumps(after_states, default=str),
            verification_result=verification_result,
            errors_json=json.dumps(errors, default=str),
            execution_time_ms=execution_time_ms,
            unresolved_actions_json=json.dumps(unresolved_actions, default=str),
            receipt_hash=receipt_hash,
        )
    )
    db.flush()

    return {
        **proof_core,
        "receipt_hash": receipt_hash,
        "verified_checks": verified_checks,
        "independent_db_verification": True,
    }
