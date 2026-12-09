"""Deterministic backend workflow state machine and safety-invariant verifier.

Tracks AgentSessionRecord, ExecutionPlan, WorkflowState, and ActionReceipt
persistently in SQLite so multi-step TrueForge agent workflows cannot skip
identity verification, policy checks, or HITL approvals, and accurately
distinguish completed, pending, rejected, failed, and partially_completed outcomes.
"""

from __future__ import annotations

import json
import threading
import uuid
from typing import Any
from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.adapters.audit_adapter import (
    new_operation_id,
    record_action_receipt,
    record_audit_event,
)
from app.models.employees import Employee
from app.models.governance import FirewallApprovalBridge
from app.models.workflows import (
    ActionReceipt,
    AgentSessionRecord,
    ExecutionPlan,
    WorkflowState,
)

VALID_WORKFLOW_TYPES = frozenset(
    {
        "access_management",
        "employee_onboarding",
        "leave_management",
        "incident_resolution",
    }
)

VALID_STEP_STATUSES = frozenset(
    {"completed", "pending", "rejected", "failed", "partially_completed"}
)

WORKFLOW_BLUEPRINTS: dict[str, list[str]] = {
    "access_management": [
        "identity_verified",
        "policy_checked",
        "eligibility_evaluated",
        "plan_prepared",
        "action_executed",
        "post_verified",
        "workflow_completed",
    ],
    "employee_onboarding": [
        "onboarding_read",
        "department_requirements_inspected",
        "policy_checked",
        "plan_prepared",
        "resources_provisioned",
        "post_verified",
        "workflow_completed",
    ],
    "leave_management": [
        "identity_verified",
        "balance_inspected",
        "policy_checked",
        "plan_prepared",
        "action_executed",
        "post_verified",
        "workflow_completed",
    ],
    "incident_resolution": [
        "tickets_read",
        "health_logs_inspected",
        "root_cause_analyzed",
        "plan_prepared",
        "action_executed",
        "post_verified",
        "workflow_completed",
    ],
}

# Steps requiring prerequisite verification before transition
PREREQUISITE_INVARIANTS: dict[str, dict[str, set[str]]] = {
    "access_management": {
        "action_executed": {"identity_verified", "policy_checked"},
        "post_verified": {"identity_verified", "policy_checked"},
        "workflow_completed": {"identity_verified", "policy_checked", "post_verified"},
    },
    "employee_onboarding": {
        "resources_provisioned": {"onboarding_read", "policy_checked"},
        "post_verified": {"onboarding_read", "policy_checked"},
        "workflow_completed": {"onboarding_read", "policy_checked", "post_verified"},
    },
    "leave_management": {
        "action_executed": {"identity_verified", "balance_inspected", "policy_checked"},
        "post_verified": {"identity_verified", "balance_inspected", "policy_checked"},
        "workflow_completed": {"identity_verified", "balance_inspected", "policy_checked", "post_verified"},
    },
    "incident_resolution": {
        "action_executed": {"tickets_read", "health_logs_inspected"},
        "post_verified": {"tickets_read", "health_logs_inspected"},
        "workflow_completed": {"tickets_read", "health_logs_inspected", "post_verified"},
    },
}


_LOCKS_MUTEX = threading.Lock()
_PLAN_LOCKS: dict[str, threading.Lock] = {}


def _get_plan_lock(plan_code: str) -> threading.Lock:
    with _LOCKS_MUTEX:
        lock = _PLAN_LOCKS.get(plan_code)
        if lock is None:
            lock = threading.Lock()
            _PLAN_LOCKS[plan_code] = lock
        return lock


def start_workflow_plan(
    db: Session,
    *,
    actor: Employee,
    trueforge_session_id: str,
    workflow_type: str,
    title: str,
    goal: str,
    agent_name: str = "accesspilot-helpdesk",
) -> dict[str, Any]:
    if workflow_type not in VALID_WORKFLOW_TYPES:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Unsupported workflow_type '{workflow_type}'.",
        )

    session_rec = db.scalar(
        select(AgentSessionRecord).where(
            AgentSessionRecord.trueforge_session_id == trueforge_session_id
        )
    )
    if session_rec is None:
        session_rec = AgentSessionRecord(
            trueforge_session_id=trueforge_session_id,
            employee_id=actor.id,
            agent_name=agent_name,
            status="active",
            title=title[:200],
        )
        db.add(session_rec)
        db.flush()
    elif session_rec.employee_id != actor.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="TrueForge session belongs to another employee.",
        )

    steps = WORKFLOW_BLUEPRINTS[workflow_type]
    plan_code = f"PLAN-{uuid.uuid4().hex[:8].upper()}"
    plan = ExecutionPlan(
        session_record_id=session_rec.id,
        plan_code=plan_code,
        goal=goal[:500],
        steps_json=json.dumps(steps),
        status="running",
    )
    db.add(plan)
    db.flush()

    op_id = new_operation_id("wf")
    context = {
        "workflow_type": workflow_type,
        "plan_code": plan_code,
        "completed_steps": [],
        "step_statuses": {},
        "specialists_used": [],
    }
    wf_state = WorkflowState(
        session_record_id=session_rec.id,
        operation_id=op_id,
        current_step=1,
        total_steps=len(steps),
        state="running",
        context_json=json.dumps(context),
    )
    db.add(wf_state)
    db.flush()

    record_action_receipt(
        db,
        operation_id=new_operation_id("wfinit"),
        session_record_id=session_rec.id,
        adapter_name="nexora_workflow_engine",
        action_name="workflow_start_execution_plan",
        target_resource=f"plan:{plan_code}",
        status="completed",
        payload={"workflow_type": workflow_type, "title": title},
        result={"plan_code": plan_code, "total_steps": len(steps)},
    )
    record_audit_event(
        db,
        actor_id=actor.id,
        actor_role=actor.role,
        action=f"workflow.plan.start.{workflow_type}",
        resource_type="execution_plan",
        resource_id=plan_code,
        outcome="success",
        operation_id=op_id,
        details={
            "trueforge_session_id": trueforge_session_id,
            "workflow_type": workflow_type,
        },
    )

    return {
        "plan_code": plan_code,
        "workflow_type": workflow_type,
        "operation_id": op_id,
        "state": wf_state.state,
        "current_step": wf_state.current_step,
        "total_steps": wf_state.total_steps,
        "steps": steps,
    }


def record_workflow_step(
    db: Session,
    *,
    actor: Employee,
    trueforge_session_id: str,
    plan_code: str,
    step_name: str,
    action_status: str,
    summary: str,
    specialist: str | None = None,
    evidence: dict[str, Any] | None = None,
) -> dict[str, Any]:
    if action_status not in VALID_STEP_STATUSES:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Invalid action_status '{action_status}'.",
        )

    with _get_plan_lock(plan_code):
        db.expire_all()
        return _record_workflow_step_locked(
            db,
            actor=actor,
            trueforge_session_id=trueforge_session_id,
            plan_code=plan_code,
            step_name=step_name,
            action_status=action_status,
            summary=summary,
            specialist=specialist,
            evidence=evidence,
        )


def _record_workflow_step_locked(
    db: Session,
    *,
    actor: Employee,
    trueforge_session_id: str,
    plan_code: str,
    step_name: str,
    action_status: str,
    summary: str,
    specialist: str | None = None,
    evidence: dict[str, Any] | None = None,
) -> dict[str, Any]:
    session_rec = db.scalar(
        select(AgentSessionRecord).where(
            AgentSessionRecord.trueforge_session_id == trueforge_session_id
        )
    )
    if session_rec is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No active workflow session found; call workflow_start_execution_plan first.",
        )
    if session_rec.employee_id != actor.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Cannot update another employee's workflow.",
        )

    plan = db.scalar(
        select(ExecutionPlan).where(
            ExecutionPlan.session_record_id == session_rec.id,
            ExecutionPlan.plan_code == plan_code,
        )
    )
    if plan is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Execution plan '{plan_code}' not found in this session.",
        )

    wf_states = list(
        db.scalars(
            select(WorkflowState)
            .where(WorkflowState.session_record_id == session_rec.id)
            .order_by(WorkflowState.updated_at.desc())
        ).all()
    )
    wf_state = next(
        (
            ws
            for ws in wf_states
            if json.loads(ws.context_json or "{}").get("plan_code") == plan_code
        ),
        None,
    )
    if wf_state is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"WorkflowState for plan '{plan_code}' not found.",
        )

    context = json.loads(wf_state.context_json or "{}")
    wf_type = str(context.get("workflow_type", ""))
    completed_steps = set(context.get("completed_steps", []))
    step_statuses: dict[str, str] = dict(context.get("step_statuses", {}))
    specialists_used: list[str] = list(context.get("specialists_used", []))

    # Deterministic safety invariants
    required_prereqs = PREREQUISITE_INVARIANTS.get(wf_type, {}).get(step_name, set())
    missing_prereqs = sorted(required_prereqs - completed_steps)
    if missing_prereqs and action_status == "completed":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Safety invariant violation: cannot mark '{step_name}' completed "
                f"before prerequisite step(s): {', '.join(missing_prereqs)}."
            ),
        )

    # For write workflows claiming completed execution without rejection/failure,
    # require an actually consumed Policy Firewall bridge in this session unless
    # the step itself records rejection/pending/partial/failure.
    if (
        wf_type in {"access_management", "leave_management"}
        and step_name == "workflow_completed"
        and action_status == "completed"
    ):
        has_consumed = db.scalar(
            select(FirewallApprovalBridge.id).where(
                FirewallApprovalBridge.trueforge_session_id == trueforge_session_id,
                FirewallApprovalBridge.requester_id == actor.id,
                FirewallApprovalBridge.status == "consumed",
            )
        )
        if not has_consumed:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    f"Safety invariant violation: '{wf_type}' cannot be marked completed "
                    "without an approved & consumed HITL FirewallApprovalBridge; record rejected, "
                    "pending, failed, or partially_completed instead."
                ),
            )

    step_statuses[step_name] = action_status
    if action_status == "completed":
        completed_steps.add(step_name)
    if specialist and specialist not in specialists_used:
        specialists_used.append(specialist)

    all_values = set(step_statuses.values())
    if "rejected" in all_values and action_status == "rejected":
        derived_state = "rejected"
    elif "failed" in all_values or "partially_completed" in all_values:
        derived_state = (
            "partially_completed"
            if ("completed" in all_values or "partially_completed" in all_values)
            else "failed"
        )
    elif "pending" in all_values:
        derived_state = "pending_approval"
    elif step_name == "workflow_completed" and action_status == "completed":
        derived_state = "completed"
    else:
        derived_state = "running"

    blueprint = WORKFLOW_BLUEPRINTS.get(wf_type, [])
    step_idx = (
        blueprint.index(step_name) + 1
        if step_name in blueprint
        else min(wf_state.total_steps, len(step_statuses))
    )

    context["completed_steps"] = sorted(completed_steps)
    context["step_statuses"] = step_statuses
    context["specialists_used"] = specialists_used
    wf_state.context_json = json.dumps(context)
    wf_state.current_step = max(wf_state.current_step, step_idx)
    wf_state.state = derived_state
    wf_state.version += 1
    plan.status = derived_state
    if derived_state in {"completed", "failed", "partially_completed", "rejected"}:
        session_rec.status = derived_state

    receipt_op = new_operation_id("wfstep")
    record_action_receipt(
        db,
        operation_id=receipt_op,
        session_record_id=session_rec.id,
        adapter_name="nexora_workflow_engine",
        action_name=f"{wf_type}:{step_name}",
        target_resource=f"plan:{plan_code}",
        status=action_status,
        payload={"summary": summary[:400], "specialist": specialist, "evidence": evidence or {}},
        result={"derived_state": derived_state, "step_index": wf_state.current_step},
    )
    record_audit_event(
        db,
        actor_id=actor.id,
        actor_role=actor.role,
        action=f"workflow.step.{step_name}",
        resource_type="execution_plan",
        resource_id=plan_code,
        outcome="success" if action_status != "failed" else "failed",
        operation_id=wf_state.operation_id,
        details={
            "workflow_type": wf_type,
            "step_status": action_status,
            "derived_state": derived_state,
            "specialist": specialist,
        },
    )

    proof_summary: dict[str, Any] | None = None
    if step_name == "workflow_completed" or derived_state in {"failed", "rejected", "partially_completed"}:
        from app.core.proof_of_work import generate_and_verify_proof_of_work
        pow_res = generate_and_verify_proof_of_work(
            db,
            actor=actor,
            trueforge_session_id=trueforge_session_id,
            plan_code=plan_code,
        )
        if pow_res["verification_result"] == "mismatch" and action_status == "completed":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Proof of Work independent DB verification mismatch: {pow_res['errors']}",
            )
        proof_summary = {
            "receipt_code": pow_res["receipt_code"],
            "verification_result": pow_res["verification_result"],
            "receipt_hash": pow_res["receipt_hash"],
        }

    db.commit()
    return {
        "plan_code": plan_code,
        "workflow_type": wf_type,
        "step_name": step_name,
        "action_status": action_status,
        "derived_workflow_state": derived_state,
        "is_terminal": derived_state in {"completed", "failed", "partially_completed", "rejected"},
        "current_step": wf_state.current_step,
        "total_steps": wf_state.total_steps,
        "completed_steps": sorted(completed_steps),
        "specialists_used": specialists_used,
        "receipt_operation_id": receipt_op,
        **({"proof_of_work": proof_summary} if proof_summary else {}),
    }


def get_workflow_execution_status(
    db: Session,
    *,
    actor: Employee,
    trueforge_session_id: str,
    plan_code: str | None = None,
) -> dict[str, Any]:
    session_rec = db.scalar(
        select(AgentSessionRecord).where(
            AgentSessionRecord.trueforge_session_id == trueforge_session_id
        )
    )
    if session_rec is None:
        return {
            "trueforge_session_id": trueforge_session_id,
            "plans": [],
            "receipts": [],
            "approval_bridges": [],
        }
    if session_rec.employee_id != actor.id and actor.role != "auditor":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Cannot inspect another employee's workflow state.",
        )

    plan_stmt = select(ExecutionPlan).where(
        ExecutionPlan.session_record_id == session_rec.id
    )
    if plan_code:
        plan_stmt = plan_stmt.where(ExecutionPlan.plan_code == plan_code)
    plans = list(db.scalars(plan_stmt.order_by(ExecutionPlan.created_at.desc())).all())

    receipts = list(
        db.scalars(
            select(ActionReceipt)
            .where(ActionReceipt.session_record_id == session_rec.id)
            .order_by(ActionReceipt.created_at.desc())
            .limit(20)
        ).all()
    )
    bridges = list(
        db.scalars(
            select(FirewallApprovalBridge)
            .where(FirewallApprovalBridge.trueforge_session_id == trueforge_session_id)
            .order_by(FirewallApprovalBridge.created_at.desc())
            .limit(10)
        ).all()
    )

    return {
        "trueforge_session_id": trueforge_session_id,
        "session_status": session_rec.status,
        "plans": [
            {
                "plan_code": p.plan_code,
                "goal": p.goal,
                "status": p.status,
                "steps": json.loads(p.steps_json),
            }
            for p in plans
        ],
        "receipts": [
            {
                "operation_id": r.operation_id,
                "action_name": r.action_name,
                "status": r.status,
                "target_resource": r.target_resource,
            }
            for r in receipts
        ],
        "approval_bridges": [
            {
                "bridge_id": b.id,
                "operation_id": b.operation_id,
                "tool_name": b.tool_name,
                "resource_id": b.resource_id,
                "status": b.status,
                "policy_version": b.policy_version,
            }
            for b in bridges
        ],
    }
