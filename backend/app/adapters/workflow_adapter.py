from datetime import datetime, timezone
import json
import uuid
from fastapi import HTTPException, status
from sqlalchemy import update
from sqlalchemy.orm import Session
from app.adapters.audit_adapter import (
    new_operation_id,
    record_action_receipt,
    record_audit_event,
)
from app.adapters.hr_leave_adapter import settle_leave_decision
from app.core.failure_injection import FailureMode, maybe_raise_injected_failure
from app.core.rbac import assert_can_decide_approval
from app.models.employees import Employee
from app.models.governance import ApprovalRequest, PermissionGrant
from app.models.workflows import (
    ActionReceipt,
    AgentSessionRecord,
    ExecutionPlan,
    WorkflowState,
)
from app.schemas import ApprovalDecisionRequest, WorkflowRunCreate


def decide_approval_request(
    db: Session,
    *,
    actor: Employee,
    approval_id: str,
    payload: ApprovalDecisionRequest,
    commit: bool = True,
) -> ApprovalRequest:
    approval = db.get(ApprovalRequest, approval_id)
    if approval is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Approval request not found.",
        )

    requester = db.get(Employee, approval.requester_id)
    if requester is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Approval requester not found.",
        )

    assert_can_decide_approval(
        actor=actor,
        requester=requester,
        required_role=approval.required_role,
    )

    claim = db.execute(
        update(ApprovalRequest)
        .where(
            ApprovalRequest.id == approval_id,
            ApprovalRequest.version == payload.expected_version,
            ApprovalRequest.status == "pending",
        )
        .values(
            status=payload.decision,
            approver_id=actor.id,
            decision_reason=payload.reason,
            decided_at=datetime.now(timezone.utc),
            version=payload.expected_version + 1,
        )
    )
    if claim.rowcount == 0:
        db.rollback()
        latest = db.get(ApprovalRequest, approval_id)
        if latest is not None and latest.status != "pending":
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Approval request is already '{latest.status}'.",
            )
        cur_ver = latest.version if latest is not None else "unknown"
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Stale approval version: expected {payload.expected_version}, "
                f"current is {cur_ver}."
            ),
        )
    db.refresh(approval)

    if approval.target_type == "leave_request":
        settle_leave_decision(
            db,
            leave_request_id=approval.target_id,
            decision=payload.decision,
            approver=actor,
        )
    elif approval.target_type == "permission_grant":
        grant = db.get(PermissionGrant, approval.target_id)
        if grant is None:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Linked permission grant not found.",
            )
        grant.status = "active" if payload.decision == "approved" else "rejected"
        grant.granted_by_id = actor.id
        grant.version += 1

    op_id = new_operation_id("dec")
    record_action_receipt(
        db,
        operation_id=op_id,
        adapter_name="nexora_approval_adapter",
        action_name="decide_approval_request",
        target_resource=f"{approval.target_type}:{approval.target_id}",
        status="succeeded",
        payload=payload.model_dump(mode="json"),
        result={"approval_id": approval.id, "decision": payload.decision},
    )
    record_audit_event(
        db,
        actor_id=actor.id,
        actor_role=actor.role,
        action=f"approval.{payload.decision}",
        resource_type=approval.target_type,
        resource_id=approval.target_id,
        outcome="success",
        operation_id=op_id,
        details={"approval_id": approval.id, "reason": payload.reason},
    )
    if commit:
        db.commit()
        db.refresh(approval)
    return approval


def execute_workflow_run(
    db: Session,
    *,
    actor: Employee,
    payload: WorkflowRunCreate,
    failure_mode: FailureMode | None = None,
) -> tuple[AgentSessionRecord, ExecutionPlan, WorkflowState, list[ActionReceipt]]:
    session_rec = AgentSessionRecord(
        trueforge_session_id=payload.trueforge_session_id,
        employee_id=actor.id,
        agent_name=payload.agent_name,
        status="active",
        title=payload.title,
    )
    db.add(session_rec)
    db.flush()

    plan_code = f"PLAN-{uuid.uuid4().hex[:8].upper()}"
    plan = ExecutionPlan(
        session_record_id=session_rec.id,
        plan_code=plan_code,
        goal=payload.goal,
        steps_json=json.dumps(payload.steps),
        status="running",
    )
    db.add(plan)

    wf_state = WorkflowState(
        session_record_id=session_rec.id,
        operation_id=new_operation_id("wf"),
        current_step=1,
        total_steps=len(payload.steps),
        state="running",
        context_json=json.dumps({"actor_id": actor.id}),
    )
    db.add(wf_state)
    db.flush()

    step1_receipt = record_action_receipt(
        db,
        operation_id=new_operation_id("step1"),
        session_record_id=session_rec.id,
        adapter_name="nexora_workflow_adapter",
        action_name="step_1_preflight",
        target_resource=f"session:{session_rec.trueforge_session_id}",
        status="succeeded",
        payload={"step": payload.steps[0]},
        result={"ok": True},
    )
    db.flush()

    if failure_mode == FailureMode.PARTIAL_WORKFLOW_FAILURE:
        # Persist Step 1 receipt & partial failure state cleanly before raising 502
        plan.status = "partially_completed"
        wf_state.state = "failed"
        session_rec.status = "failed"
        record_action_receipt(
            db,
            operation_id=new_operation_id("step2"),
            session_record_id=session_rec.id,
            adapter_name="nexora_workflow_adapter",
            action_name="step_2_downstream_dispatch",
            target_resource=f"session:{session_rec.trueforge_session_id}",
            status="failed",
            payload={"step": payload.steps[1]},
            result={"error": "partial_workflow_failure"},
        )
        record_audit_event(
            db,
            actor_id=actor.id,
            actor_role=actor.role,
            action="workflow.partial_failure",
            resource_type="agent_session",
            resource_id=session_rec.id,
            outcome="failed",
            operation_id=wf_state.operation_id,
            details={"completed_steps": 1, "total_steps": len(payload.steps)},
        )
        db.commit()
        maybe_raise_injected_failure(failure_mode, stage="mid_workflow")

    step2_receipt = record_action_receipt(
        db,
        operation_id=new_operation_id("step2"),
        session_record_id=session_rec.id,
        adapter_name="nexora_workflow_adapter",
        action_name="step_2_complete",
        target_resource=f"session:{session_rec.trueforge_session_id}",
        status="succeeded",
        payload={"step": payload.steps[1]},
        result={"ok": True},
    )
    plan.status = "completed"
    wf_state.current_step = len(payload.steps)
    wf_state.state = "completed"
    session_rec.status = "completed"

    record_audit_event(
        db,
        actor_id=actor.id,
        actor_role=actor.role,
        action="workflow.complete",
        resource_type="agent_session",
        resource_id=session_rec.id,
        outcome="success",
        operation_id=wf_state.operation_id,
        details={"plan_code": plan_code},
    )
    db.commit()
    db.refresh(session_rec)
    db.refresh(plan)
    db.refresh(wf_state)
    db.refresh(step1_receipt)
    db.refresh(step2_receipt)
    return session_rec, plan, wf_state, [step1_receipt, step2_receipt]
