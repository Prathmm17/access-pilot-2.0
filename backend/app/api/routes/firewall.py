"""Backend API routes for Policy Firewall tool execution and HITL approval bridges."""

from fastapi import APIRouter, Depends, Header
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.failure_injection import (
    FailureMode,
    maybe_raise_injected_failure,
    resolve_test_failure_mode,
)
from app.core.policy_firewall import (
    arm_firewall_bridge,
    create_firewall_bridge,
    decide_firewall_bridge,
    execute_firewall_tool,
)
from app.core.security import (
    get_current_employee,
    get_human_jwt_employee,
    get_service_acting_employee,
    verify_internal_service_token,
)
from app.db.session import get_db
from app.models.employees import Employee
from app.models.governance import FirewallApprovalBridge
from app.schemas import (
    FirewallBridgeCreate,
    FirewallBridgeDecisionRequest,
    FirewallBridgeDecisionResult,
    FirewallBridgeOut,
    FirewallToolExecuteRequest,
    FirewallToolExecuteResponse,
)

router = APIRouter(prefix="/api/v1/firewall", tags=["policy-firewall"])


@router.post("/bridges", response_model=FirewallBridgeOut)
def create_approval_bridge(
    payload: FirewallBridgeCreate,
    requester: Employee = Depends(get_service_acting_employee),
    db: Session = Depends(get_db),
) -> FirewallBridgeOut:
    """Register a pending HITL approval bridge bound to a TrueForge tool call."""
    bridge = create_firewall_bridge(
        db,
        requester=requester,
        payload=payload,
    )
    return FirewallBridgeOut.model_validate(bridge)


@router.get("/bridges", response_model=list[FirewallBridgeOut])
def list_approval_bridges(
    status_filter: str | None = None,
    session_id: str | None = None,
    current_user: Employee = Depends(get_current_employee),
    db: Session = Depends(get_db),
) -> list[FirewallBridgeOut]:
    """List approval bridges scoped to requester, eligible approver role, or auditor."""
    stmt = select(FirewallApprovalBridge).order_by(
        FirewallApprovalBridge.created_at.desc()
    )
    if current_user.role == "employee":
        stmt = stmt.where(FirewallApprovalBridge.requester_id == current_user.id)
    elif current_user.role == "manager":
        subordinate_ids = list(
            db.scalars(
                select(Employee.id).where(Employee.manager_id == current_user.id)
            ).all()
        )
        stmt = stmt.where(
            (FirewallApprovalBridge.requester_id == current_user.id)
            | (
                (FirewallApprovalBridge.required_role == "manager")
                & (FirewallApprovalBridge.requester_id.in_(subordinate_ids or [""]))
            )
        )
    elif current_user.role in {"hr_admin", "it_admin"}:
        stmt = stmt.where(
            (FirewallApprovalBridge.requester_id == current_user.id)
            | (FirewallApprovalBridge.required_role == current_user.role)
        )
    # auditor sees all bridges

    if status_filter:
        stmt = stmt.where(FirewallApprovalBridge.status == status_filter)
    if session_id:
        stmt = stmt.where(FirewallApprovalBridge.trueforge_session_id == session_id)

    rows = db.scalars(stmt.limit(100)).all()
    return [FirewallBridgeOut.model_validate(r) for r in rows]


@router.post("/bridges/{bridge_id}/decision", response_model=FirewallBridgeDecisionResult)
def decide_approval_bridge(
    bridge_id: str,
    payload: FirewallBridgeDecisionRequest,
    approver: Employee = Depends(get_human_jwt_employee),
    db: Session = Depends(get_db),
) -> FirewallBridgeDecisionResult:
    """Human approver decides a pending Policy Firewall bridge using Bearer JWT only."""
    bridge, raw_proof = decide_firewall_bridge(
        db,
        bridge_id=bridge_id,
        approver=approver,
        decision=payload.decision,
        reason=payload.reason,
        expected_version=payload.expected_version,
    )
    return FirewallBridgeDecisionResult(
        bridge=FirewallBridgeOut.model_validate(bridge),
        approval_proof_token=raw_proof,
    )


@router.post("/bridges/{bridge_id}/arm", response_model=FirewallBridgeOut)
def arm_approval_bridge(
    bridge_id: str,
    _: None = Depends(verify_internal_service_token),
    x_approval_proof: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> FirewallBridgeOut:
    """Gateway-only proof exchange arming an approved bridge before TrueForge turn resume."""
    bridge = arm_firewall_bridge(
        db,
        bridge_id=bridge_id,
        approval_proof=x_approval_proof,
    )
    return FirewallBridgeOut.model_validate(bridge)


@router.post("/tools/execute", response_model=FirewallToolExecuteResponse)
def execute_protected_tool(
    payload: FirewallToolExecuteRequest,
    acting_user: Employee = Depends(get_service_acting_employee),
    x_approval_bridge_id: str | None = Header(default=None),
    x_approval_proof: str | None = Header(default=None),
    x_trueforge_session_id: str | None = Header(default=None),
    failure_mode: FailureMode | None = Depends(resolve_test_failure_mode),
    db: Session = Depends(get_db),
) -> FirewallToolExecuteResponse:
    """Execute an MCP tool through the deterministic Policy Firewall."""
    if (
        failure_mode is not None
        and failure_mode != FailureMode.SILENT_NOOP
        and payload.tool_name
        not in {
            "workflow_start_execution_plan",
            "workflow_record_step",
            "workflow_get_execution_status",
        }
    ):
        maybe_raise_injected_failure(failure_mode, stage="pre_execution")
    result = execute_firewall_tool(
        db,
        actor=acting_user,
        mcp_server=payload.mcp_server,
        tool_name=payload.tool_name,
        arguments=payload.arguments,
        bridge_id=x_approval_bridge_id,
        approval_proof=x_approval_proof,
        trueforge_session_id=x_trueforge_session_id,
        simulate_silent_noop=(failure_mode == FailureMode.SILENT_NOOP),
    )
    return FirewallToolExecuteResponse(**result)
