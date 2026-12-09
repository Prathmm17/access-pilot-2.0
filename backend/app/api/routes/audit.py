from fastapi import APIRouter, Depends, Query, status
import json
from sqlalchemy import select
from sqlalchemy.orm import Session
from app.adapters.workflow_adapter import execute_workflow_run
from app.core.failure_injection import (
    FailureMode,
    maybe_raise_injected_failure,
    resolve_test_failure_mode,
)
from app.core.rbac import require_roles
from app.core.security import get_current_employee
from app.db.session import get_db
from app.models.employees import Employee
from app.models.governance import AuditEvent
from app.models.workflows import ActionReceipt, AgentSessionRecord, ExecutionPlan, WorkflowState
from app.schemas import (
    ActionReceiptOut,
    AgentSessionOut,
    AuditEventOut,
    WorkflowRunCreate,
    WorkflowRunResult,
)

router = APIRouter(prefix="/api/v1", tags=["audit-and-workflows"])


@router.get("/audit/events", response_model=list[AuditEventOut])
def list_audit_events(
    action: str | None = None,
    limit: int = Query(default=100, ge=1, le=500),
    _current_user: Employee = Depends(
        require_roles("auditor", "it_admin", "hr_admin")
    ),
    db: Session = Depends(get_db),
) -> list[AuditEventOut]:
    stmt = select(AuditEvent).order_by(AuditEvent.created_at.desc())
    if action:
        stmt = stmt.where(AuditEvent.action == action)
    return [
        AuditEventOut.model_validate(e)
        for e in db.scalars(stmt.limit(limit)).all()
    ]


@router.get("/workflows/sessions", response_model=list[AgentSessionOut])
def list_workflow_sessions(
    current_user: Employee = Depends(get_current_employee),
    db: Session = Depends(get_db),
) -> list[AgentSessionOut]:
    stmt = select(AgentSessionRecord).order_by(AgentSessionRecord.created_at.desc())
    if current_user.role not in {"auditor", "it_admin", "hr_admin"}:
        stmt = stmt.where(AgentSessionRecord.employee_id == current_user.id)
    return [AgentSessionOut.model_validate(s) for s in db.scalars(stmt).all()]


@router.get("/workflows/plans")
def list_workflow_plans(
    limit: int = Query(default=25, ge=1, le=100),
    current_user: Employee = Depends(get_current_employee),
    db: Session = Depends(get_db),
) -> list[dict[str, object]]:
    """Return persisted execution plans, workflow state steps, and receipts scoped by caller authorization."""
    stmt = select(AgentSessionRecord).order_by(AgentSessionRecord.updated_at.desc())
    if current_user.role not in {"auditor", "it_admin", "hr_admin"}:
        stmt = stmt.where(AgentSessionRecord.employee_id == current_user.id)
    sessions = list(db.scalars(stmt.limit(limit)).all())
    out: list[dict[str, object]] = []
    for sess in sessions:
        plans = list(
            db.scalars(
                select(ExecutionPlan).where(ExecutionPlan.session_record_id == sess.id)
            ).all()
        )
        states = list(
            db.scalars(
                select(WorkflowState).where(WorkflowState.session_record_id == sess.id)
            ).all()
        )
        receipts = list(
            db.scalars(
                select(ActionReceipt)
                .where(ActionReceipt.session_record_id == sess.id)
                .order_by(ActionReceipt.created_at)
            ).all()
        )
        state_by_plan_code: dict[str, WorkflowState] = {}
        fallback_state: WorkflowState | None = states[0] if states else None
        for w in states:
            w_ctx = json.loads(w.context_json or "{}")
            if isinstance(w_ctx.get("plan_code"), str):
                state_by_plan_code[w_ctx["plan_code"]] = w

        for plan in plans:
            ws = state_by_plan_code.get(plan.plan_code) or fallback_state
            ctx = json.loads(ws.context_json or "{}") if ws else {}
            out.append(
                {
                    "plan_code": plan.plan_code,
                    "title": sess.title,
                    "trueforge_session_id": sess.trueforge_session_id,
                    "agent_name": sess.agent_name,
                    "goal": plan.goal,
                    "status": plan.status,
                    "workflow_type": ctx.get("workflow_type"),
                    "workflow_state": ws.state if ws else plan.status,
                    "current_step": ws.current_step if ws else 0,
                    "total_steps": ws.total_steps if ws else 0,
                    "step_statuses": ctx.get("step_statuses", {}),
                    "specialists_used": ctx.get("specialists_used", []),
                    "receipts": [
                        {
                            "operation_id": r.operation_id,
                            "action_name": r.action_name,
                            "target_resource": r.target_resource,
                            "status": r.status,
                            "created_at": r.created_at.isoformat(),
                        }
                        for r in receipts
                    ],
                    "updated_at": sess.updated_at.isoformat(),
                }
            )
        if not plans and fallback_state is not None:
            ctx = json.loads(fallback_state.context_json or "{}")
            out.append(
                {
                    "plan_code": str(ctx.get("plan_code") or fallback_state.operation_id),
                    "title": sess.title,
                    "trueforge_session_id": sess.trueforge_session_id,
                    "agent_name": sess.agent_name,
                    "goal": str(ctx.get("goal") or sess.title),
                    "status": fallback_state.state,
                    "workflow_type": ctx.get("workflow_type"),
                    "workflow_state": fallback_state.state,
                    "current_step": fallback_state.current_step,
                    "total_steps": fallback_state.total_steps,
                    "step_statuses": ctx.get("step_statuses", {}),
                    "specialists_used": ctx.get("specialists_used", []),
                    "receipts": [
                        {
                            "operation_id": r.operation_id,
                            "action_name": r.action_name,
                            "target_resource": r.target_resource,
                            "status": r.status,
                            "created_at": r.created_at.isoformat(),
                        }
                        for r in receipts
                    ],
                    "updated_at": sess.updated_at.isoformat(),
                }
            )
    return out


@router.post(
    "/workflows/sessions",
    response_model=WorkflowRunResult,
    status_code=status.HTTP_201_CREATED,
)
def post_workflow_run(
    payload: WorkflowRunCreate,
    current_user: Employee = Depends(get_current_employee),
    failure_mode: FailureMode | None = Depends(resolve_test_failure_mode),
    db: Session = Depends(get_db),
) -> WorkflowRunResult:
    maybe_raise_injected_failure(failure_mode, stage="pre_execution")
    session_rec, plan, wf_state, receipts = execute_workflow_run(
        db,
        actor=current_user,
        payload=payload,
        failure_mode=failure_mode,
    )
    return WorkflowRunResult(
        session=AgentSessionOut.model_validate(session_rec),
        plan_code=plan.plan_code,
        workflow_state=wf_state.state,
        receipts=[ActionReceiptOut.model_validate(r) for r in receipts],
    )
