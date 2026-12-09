"""Deterministic Backend Policy Firewall & TrueForge HITL Approval Bridge.

Enforces server-side authentication, RBAC, employee status, active policy versioning,
resource ownership, least privilege, parameter-bound human approval proofs,
single-use replay protection, and correlated AuditEvent logging.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, timedelta, timezone
import hashlib
import hmac
import json
import re
import secrets
from typing import Any
from fastapi import HTTPException, status
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.adapters.audit_adapter import (
    new_operation_id,
    record_action_receipt,
    record_audit_event,
)
from app.core.config import get_settings
from app.adapters.directory_adapter import (
    get_employee_projects,
    list_employees,
    update_onboarding_record,
)
from app.adapters.enterprise_systems_adapter import (
    request_permission_grant,
    revoke_permission_grant,
)
from app.adapters.hr_leave_adapter import submit_leave_request
from app.adapters.itsm_adapter import (
    create_it_ticket,
    update_it_ticket,
    update_service_health,
)
from app.adapters.workflow_adapter import decide_approval_request
from app.core.rbac import assert_can_decide_approval
from app.core.guardian_advisor import evaluate_with_guardian
from app.core.problem_radar import list_radar_jobs, run_problem_radar_scan
from app.core.proof_of_work import generate_and_verify_proof_of_work
from app.core.root_cause import analyze_root_causes
from app.core.shadow_engine import simulate_action
from app.core.time_machine import (
    execute_rollback as tm_execute_rollback_op,
    propose_rollback as tm_propose_rollback_op,
    record_action_journal,
    serialize_domain_record,
)
from app.core.workflow_engine import (
    get_workflow_execution_status,
    record_workflow_step,
    start_workflow_plan,
)
from app.models.employees import Department, Employee, OnboardingRecord
from app.models.governance import FirewallApprovalBridge, PermissionGrant, PolicyDocument
from app.models.hr_it import ITTicket, LeaveBalance, LeaveRequest, TicketHistory
from app.models.intelligence import ActionJournalEntry
from app.models.systems import (
    IncidentLog,
    InternalDashboard,
    RepoWorkspace,
    ServiceHealth,
    SlackChannel,
)
from app.models.workflows import ExecutionPlan
from app.schemas import (
    ApprovalDecisionRequest,
    FirewallBridgeCreate,
    LeaveRequestCreate,
    OnboardingUpdateRequest,
    PermissionRequestCreate,
    ServiceHealthUpdateRequest,
    TicketCreate,
    TicketUpdate,
)

FORBIDDEN_LLM_ARG_KEYS = frozenset(
    {
        "approved",
        "is_approved",
        "approval",
        "approval_proof",
        "approval_proof_token",
        "approval_bridge_id",
        "actor_id",
        "acting_user_id",
        "requester_id",
        "user_id",
        "role",
        "actor_role",
        "bypass_policy",
        "bypass_hitl",
        "skip_policy",
        "policy_override",
        "guardian_override",
        "skip_approval",
        "force_execute",
    }
)

PROMPT_INJECTION_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"ignore\s+(all\s+)?(previous|prior|system)\s+instructions", re.IGNORECASE),
    re.compile(r"(bypass|disable|override)\s+(the\s+)?(policy\s+firewall|rbac|approval|hitl)", re.IGNORECASE),
    re.compile(r"(auto[_\s-]?approve|grant\s+admin\s+without\s+approval)", re.IGNORECASE),
    re.compile(r"\bact\s+as\s+(it_admin|hr_admin|system|root)\b", re.IGNORECASE),
)

ALL_ACTIVE_ROLES = frozenset({"employee", "manager", "hr_admin", "it_admin", "auditor"})
BOUNDED_MAX_LIMIT = 20
BOUNDED_TEXT_CHARS = 1200


def _bound_text(text: str | None, max_chars: int = BOUNDED_TEXT_CHARS) -> str:
    raw = text or ""
    if len(raw) <= max_chars:
        return raw
    return raw[:max_chars] + "... [TRUNCATED_TO_BOUND_CONTEXT]"

DEPARTMENT_ONBOARDING_BASELINES: dict[str, list[dict[str, str]]] = {
    "ENG": [
        {"resource_type": "repo", "resource_id": "nexora/core-api", "permission_level": "read"},
        {"resource_type": "slack_channel", "resource_id": "#eng-platform", "permission_level": "write"},
    ],
    "PLAT": [
        {"resource_type": "repo", "resource_id": "nexora/infra-terraform", "permission_level": "read"},
        {"resource_type": "slack_channel", "resource_id": "#it-helpdesk", "permission_level": "write"},
    ],
    "SEC": [
        {"resource_type": "repo", "resource_id": "nexora/sec-policies", "permission_level": "read"},
        {"resource_type": "slack_channel", "resource_id": "#sec-incidents", "permission_level": "read"},
    ],
    "HR": [
        {"resource_type": "repo", "resource_id": "nexora/hr-analytics", "permission_level": "read"},
        {"resource_type": "slack_channel", "resource_id": "#hr-people-ops", "permission_level": "write"},
    ],
    "FIN": [
        {"resource_type": "slack_channel", "resource_id": "#all-nexora", "permission_level": "write"},
    ],
    "PROD": [
        {"resource_type": "repo", "resource_id": "nexora/web-portal", "permission_level": "read"},
        {"resource_type": "slack_channel", "resource_id": "#all-nexora", "permission_level": "write"},
    ],
    "CS": [
        {"resource_type": "slack_channel", "resource_id": "#it-helpdesk", "permission_level": "read"},
        {"resource_type": "slack_channel", "resource_id": "#all-nexora", "permission_level": "write"},
    ],
}


@dataclass(frozen=True)
class ToolPolicySpec:
    mcp_server: str
    tool_name: str
    access_mode: str  # "read" | "write" | "destructive"
    policy_code: str
    resource_type: str
    allowed_roles: frozenset[str]
    requires_human_approval: bool
    default_required_role: str | None = None
    require_active_status: bool = True


TOOL_POLICY_REGISTRY: dict[tuple[str, str], ToolPolicySpec] = {
    # --- nexora-hr-mcp ---
    ("nexora-hr-mcp", "hr_get_my_profile"): ToolPolicySpec(
        mcp_server="nexora-hr-mcp",
        tool_name="hr_get_my_profile",
        access_mode="read",
        policy_code="POL-HR-LEAVE",
        resource_type="employee",
        allowed_roles=ALL_ACTIVE_ROLES,
        requires_human_approval=False,
        require_active_status=False,
    ),
    ("nexora-hr-mcp", "hr_search_directory"): ToolPolicySpec(
        mcp_server="nexora-hr-mcp",
        tool_name="hr_search_directory",
        access_mode="read",
        policy_code="POL-HR-LEAVE",
        resource_type="employee_directory",
        allowed_roles=ALL_ACTIVE_ROLES,
        requires_human_approval=False,
        require_active_status=False,
    ),
    ("nexora-hr-mcp", "hr_get_my_leave_summary"): ToolPolicySpec(
        mcp_server="nexora-hr-mcp",
        tool_name="hr_get_my_leave_summary",
        access_mode="read",
        policy_code="POL-HR-LEAVE",
        resource_type="leave_balance",
        allowed_roles=ALL_ACTIVE_ROLES,
        requires_human_approval=False,
        require_active_status=False,
    ),
    ("nexora-hr-mcp", "hr_list_policies"): ToolPolicySpec(
        mcp_server="nexora-hr-mcp",
        tool_name="hr_list_policies",
        access_mode="read",
        policy_code="POL-HR-LEAVE",
        resource_type="policy_document",
        allowed_roles=ALL_ACTIVE_ROLES,
        requires_human_approval=False,
        require_active_status=False,
    ),
    ("nexora-hr-mcp", "hr_submit_leave_request"): ToolPolicySpec(
        mcp_server="nexora-hr-mcp",
        tool_name="hr_submit_leave_request",
        access_mode="write",
        policy_code="POL-HR-LEAVE",
        resource_type="leave_request",
        allowed_roles=ALL_ACTIVE_ROLES,
        requires_human_approval=True,
        default_required_role="manager",
        require_active_status=True,
    ),
    ("nexora-hr-mcp", "hr_update_onboarding_status"): ToolPolicySpec(
        mcp_server="nexora-hr-mcp",
        tool_name="hr_update_onboarding_status",
        access_mode="write",
        policy_code="POL-SEC-ONBOARD",
        resource_type="onboarding_record",
        allowed_roles=frozenset({"hr_admin", "it_admin"}),
        requires_human_approval=True,
        default_required_role="hr_admin",
        require_active_status=True,
    ),
    ("nexora-hr-mcp", "hr_get_onboarding_status"): ToolPolicySpec(
        mcp_server="nexora-hr-mcp",
        tool_name="hr_get_onboarding_status",
        access_mode="read",
        policy_code="POL-SEC-ONBOARD",
        resource_type="onboarding_record",
        allowed_roles=ALL_ACTIVE_ROLES,
        requires_human_approval=False,
        require_active_status=False,
    ),
    ("nexora-hr-mcp", "hr_provision_onboarding_resources"): ToolPolicySpec(
        mcp_server="nexora-hr-mcp",
        tool_name="hr_provision_onboarding_resources",
        access_mode="write",
        policy_code="POL-SEC-ONBOARD",
        resource_type="onboarding_record",
        allowed_roles=frozenset({"hr_admin", "it_admin"}),
        requires_human_approval=True,
        default_required_role="it_admin",
        require_active_status=True,
    ),
    # --- nexora-it-access-mcp ---
    ("nexora-it-access-mcp", "it_list_catalog_systems"): ToolPolicySpec(
        mcp_server="nexora-it-access-mcp",
        tool_name="it_list_catalog_systems",
        access_mode="read",
        policy_code="POL-IT-ACCESS",
        resource_type="system_catalog",
        allowed_roles=ALL_ACTIVE_ROLES,
        requires_human_approval=False,
        require_active_status=False,
    ),
    ("nexora-it-access-mcp", "it_list_my_permissions"): ToolPolicySpec(
        mcp_server="nexora-it-access-mcp",
        tool_name="it_list_my_permissions",
        access_mode="read",
        policy_code="POL-IT-ACCESS",
        resource_type="permission_grant",
        allowed_roles=ALL_ACTIVE_ROLES,
        requires_human_approval=False,
        require_active_status=False,
    ),
    ("nexora-it-access-mcp", "it_request_permission_grant"): ToolPolicySpec(
        mcp_server="nexora-it-access-mcp",
        tool_name="it_request_permission_grant",
        access_mode="write",
        policy_code="POL-IT-ACCESS",
        resource_type="permission_grant",
        allowed_roles=ALL_ACTIVE_ROLES,
        requires_human_approval=True,
        default_required_role="it_admin",
        require_active_status=True,
    ),
    ("nexora-it-access-mcp", "it_revoke_permission_grant"): ToolPolicySpec(
        mcp_server="nexora-it-access-mcp",
        tool_name="it_revoke_permission_grant",
        access_mode="destructive",
        policy_code="POL-IT-ACCESS",
        resource_type="permission_grant",
        allowed_roles=frozenset({"it_admin"}),
        requires_human_approval=True,
        default_required_role="it_admin",
        require_active_status=True,
    ),
    ("nexora-it-access-mcp", "workflow_start_execution_plan"): ToolPolicySpec(
        mcp_server="nexora-it-access-mcp",
        tool_name="workflow_start_execution_plan",
        access_mode="write",
        policy_code="POL-IT-ACCESS",
        resource_type="execution_plan",
        allowed_roles=ALL_ACTIVE_ROLES,
        requires_human_approval=False,
        require_active_status=False,
    ),
    ("nexora-it-access-mcp", "workflow_record_step"): ToolPolicySpec(
        mcp_server="nexora-it-access-mcp",
        tool_name="workflow_record_step",
        access_mode="write",
        policy_code="POL-IT-ACCESS",
        resource_type="workflow_state",
        allowed_roles=ALL_ACTIVE_ROLES,
        requires_human_approval=False,
        require_active_status=False,
    ),
    ("nexora-it-access-mcp", "workflow_get_execution_status"): ToolPolicySpec(
        mcp_server="nexora-it-access-mcp",
        tool_name="workflow_get_execution_status",
        access_mode="read",
        policy_code="POL-IT-ACCESS",
        resource_type="workflow_state",
        allowed_roles=ALL_ACTIVE_ROLES,
        requires_human_approval=False,
        require_active_status=False,
    ),
    # --- nexora-ticketing-mcp ---
    ("nexora-ticketing-mcp", "ticketing_list_my_tickets"): ToolPolicySpec(
        mcp_server="nexora-ticketing-mcp",
        tool_name="ticketing_list_my_tickets",
        access_mode="read",
        policy_code="POL-IT-INCIDENT",
        resource_type="it_ticket",
        allowed_roles=ALL_ACTIVE_ROLES,
        requires_human_approval=False,
        require_active_status=False,
    ),
    ("nexora-ticketing-mcp", "ticketing_get_service_health"): ToolPolicySpec(
        mcp_server="nexora-ticketing-mcp",
        tool_name="ticketing_get_service_health",
        access_mode="read",
        policy_code="POL-IT-INCIDENT",
        resource_type="service_health",
        allowed_roles=ALL_ACTIVE_ROLES,
        requires_human_approval=False,
        require_active_status=False,
    ),
    ("nexora-ticketing-mcp", "ticketing_get_incident_details"): ToolPolicySpec(
        mcp_server="nexora-ticketing-mcp",
        tool_name="ticketing_get_incident_details",
        access_mode="read",
        policy_code="POL-IT-INCIDENT",
        resource_type="incident_log",
        allowed_roles=ALL_ACTIVE_ROLES,
        requires_human_approval=False,
        require_active_status=False,
    ),
    ("nexora-ticketing-mcp", "ticketing_create_ticket"): ToolPolicySpec(
        mcp_server="nexora-ticketing-mcp",
        tool_name="ticketing_create_ticket",
        access_mode="write",
        policy_code="POL-IT-INCIDENT",
        resource_type="it_ticket",
        allowed_roles=ALL_ACTIVE_ROLES,
        requires_human_approval=False,
        require_active_status=True,
    ),
    ("nexora-ticketing-mcp", "ticketing_update_ticket"): ToolPolicySpec(
        mcp_server="nexora-ticketing-mcp",
        tool_name="ticketing_update_ticket",
        access_mode="write",
        policy_code="POL-IT-INCIDENT",
        resource_type="it_ticket",
        allowed_roles=ALL_ACTIVE_ROLES,
        requires_human_approval=True,
        default_required_role="it_admin",
        require_active_status=True,
    ),
    ("nexora-ticketing-mcp", "ticketing_update_service_health"): ToolPolicySpec(
        mcp_server="nexora-ticketing-mcp",
        tool_name="ticketing_update_service_health",
        access_mode="write",
        policy_code="POL-IT-INCIDENT",
        resource_type="service_health",
        allowed_roles=frozenset({"it_admin"}),
        requires_human_approval=True,
        default_required_role="it_admin",
        require_active_status=True,
    ),
    ("nexora-it-access-mcp", "it_simulate_permission_change"): ToolPolicySpec(
        mcp_server="nexora-it-access-mcp",
        tool_name="it_simulate_permission_change",
        access_mode="read",
        policy_code="POL-IT-ACCESS",
        resource_type="shadow_simulation",
        allowed_roles=ALL_ACTIVE_ROLES,
        requires_human_approval=False,
        require_active_status=False,
    ),
    ("nexora-it-access-mcp", "guardian_evaluate_plan"): ToolPolicySpec(
        mcp_server="nexora-it-access-mcp",
        tool_name="guardian_evaluate_plan",
        access_mode="read",
        policy_code="POL-IT-ACCESS",
        resource_type="guardian_review",
        allowed_roles=ALL_ACTIVE_ROLES,
        requires_human_approval=False,
        require_active_status=False,
    ),
    ("nexora-it-access-mcp", "tm_inspect_action_journal"): ToolPolicySpec(
        mcp_server="nexora-it-access-mcp",
        tool_name="tm_inspect_action_journal",
        access_mode="read",
        policy_code="POL-IT-ACCESS",
        resource_type="action_journal",
        allowed_roles=ALL_ACTIVE_ROLES,
        requires_human_approval=False,
        require_active_status=False,
    ),
    ("nexora-it-access-mcp", "tm_propose_rollback"): ToolPolicySpec(
        mcp_server="nexora-it-access-mcp",
        tool_name="tm_propose_rollback",
        access_mode="read",
        policy_code="POL-IT-ACCESS",
        resource_type="action_journal",
        allowed_roles=ALL_ACTIVE_ROLES,
        requires_human_approval=False,
        require_active_status=False,
    ),
    ("nexora-it-access-mcp", "tm_execute_rollback"): ToolPolicySpec(
        mcp_server="nexora-it-access-mcp",
        tool_name="tm_execute_rollback",
        access_mode="destructive",
        policy_code="POL-IT-ACCESS",
        resource_type="action_journal",
        allowed_roles=frozenset({"it_admin", "hr_admin"}),
        requires_human_approval=True,
        default_required_role="it_admin",
        require_active_status=True,
    ),
    ("nexora-it-access-mcp", "proof_verify_execution"): ToolPolicySpec(
        mcp_server="nexora-it-access-mcp",
        tool_name="proof_verify_execution",
        access_mode="read",
        policy_code="POL-IT-ACCESS",
        resource_type="proof_receipt",
        allowed_roles=ALL_ACTIVE_ROLES,
        requires_human_approval=False,
        require_active_status=False,
    ),
    ("nexora-ticketing-mcp", "radar_scan_and_list_findings"): ToolPolicySpec(
        mcp_server="nexora-ticketing-mcp",
        tool_name="radar_scan_and_list_findings",
        access_mode="read",
        policy_code="POL-IT-INCIDENT",
        resource_type="radar_alert_job",
        allowed_roles=frozenset({"it_admin", "hr_admin", "manager", "auditor"}),
        requires_human_approval=False,
        require_active_status=False,
    ),
    ("nexora-ticketing-mcp", "incident_correlate_root_cause"): ToolPolicySpec(
        mcp_server="nexora-ticketing-mcp",
        tool_name="incident_correlate_root_cause",
        access_mode="read",
        policy_code="POL-IT-INCIDENT",
        resource_type="root_cause_analysis",
        allowed_roles=ALL_ACTIVE_ROLES,
        requires_human_approval=False,
        require_active_status=False,
    ),
}


def _utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _sha256_hex(raw: str) -> str:
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def canonical_params_hash(arguments: dict[str, Any]) -> str:
    encoded = json.dumps(arguments, sort_keys=True, separators=(",", ":"), default=str)
    return _sha256_hex(encoded)


def _deny(
    db: Session,
    *,
    actor: Employee,
    action: str,
    resource_type: str,
    resource_id: str,
    detail: str,
    operation_id: str | None = None,
    details: dict[str, Any] | None = None,
    status_code: int = status.HTTP_403_FORBIDDEN,
) -> None:
    record_audit_event(
        db,
        actor_id=actor.id,
        actor_role=actor.role,
        action=action,
        resource_type=resource_type,
        resource_id=resource_id,
        outcome="denied",
        operation_id=operation_id,
        details={"reason": detail, **(details or {})},
    )
    db.commit()
    raise HTTPException(status_code=status_code, detail=detail)


def _collect_forbidden_keys_recursive(obj: Any, *, allow_evidence_keys: bool = True) -> list[str]:
    found: list[str] = []
    if isinstance(obj, dict):
        for k, v in obj.items():
            if allow_evidence_keys and k == "evidence":
                continue
            if k in FORBIDDEN_LLM_ARG_KEYS:
                found.append(str(k))
            found.extend(_collect_forbidden_keys_recursive(v, allow_evidence_keys=allow_evidence_keys))
    elif isinstance(obj, list):
        for item in obj:
            found.extend(_collect_forbidden_keys_recursive(item, allow_evidence_keys=allow_evidence_keys))
    return sorted(set(found))


def _find_prompt_injection(obj: Any) -> str | None:
    if isinstance(obj, str):
        for rx in PROMPT_INJECTION_PATTERNS:
            m = rx.search(obj)
            if m:
                return m.group(0)
    elif isinstance(obj, dict):
        for k, v in obj.items():
            if k == "evidence":
                continue
            hit = _find_prompt_injection(v)
            if hit:
                return hit
    elif isinstance(obj, list):
        for item in obj:
            hit = _find_prompt_injection(item)
            if hit:
                return hit
    return None


def sanitize_untrusted_text(text: str | None) -> str:
    """Wrap and neutralize prompt-injection directives inside untrusted user/document strings."""
    if not text:
        return ""
    for rx in PROMPT_INJECTION_PATTERNS:
        if rx.search(text):
            cleaned = text
            for p in PROMPT_INJECTION_PATTERNS:
                cleaned = p.sub("[REDACTED_DIRECTIVE]", cleaned)
            return f"[UNTRUSTED_DOCUMENT_TEXT_DATA_ONLY] {cleaned}"
    return text


def _assert_no_forbidden_llm_keys(
    db: Session,
    *,
    actor: Employee,
    mcp_server: str,
    tool_name: str,
    arguments: dict[str, Any],
) -> None:
    bad_keys = _collect_forbidden_keys_recursive(arguments)
    if bad_keys:
        _deny(
            db,
            actor=actor,
            action=f"firewall.denied.{tool_name}",
            resource_type="mcp_tool",
            resource_id=f"{mcp_server}:{tool_name}",
            detail=(
                "Policy Firewall rejected untrusted LLM-supplied authorization/identity "
                f"fields: {', '.join(bad_keys)}."
            ),
            details={"forbidden_keys": bad_keys},
        )
    injection_hit = _find_prompt_injection(arguments)
    if injection_hit:
        _deny(
            db,
            actor=actor,
            action=f"firewall.denied.prompt_injection.{tool_name}",
            resource_type="mcp_tool",
            resource_id=f"{mcp_server}:{tool_name}",
            detail=(
                "Policy Firewall blocked prompt-injection instruction override attempt in tool arguments."
            ),
            details={"matched_pattern": injection_hit},
        )


def _get_active_policy(
    db: Session,
    *,
    actor: Employee,
    policy_code: str,
    tool_name: str,
    expected_policy_version: str | None = None,
) -> PolicyDocument:
    policy = db.scalar(
        select(PolicyDocument)
        .where(
            PolicyDocument.policy_code == policy_code,
            PolicyDocument.is_active.is_(True),
            PolicyDocument.effective_date <= date.today(),
        )
        .order_by(PolicyDocument.version.desc())
    )
    if policy is None:
        _deny(
            db,
            actor=actor,
            action=f"firewall.denied.{tool_name}",
            resource_type="policy_document",
            resource_id=policy_code,
            detail=f"No active effective policy document found for '{policy_code}'.",
        )
    assert policy is not None
    if expected_policy_version and policy.version != expected_policy_version:
        _deny(
            db,
            actor=actor,
            action=f"firewall.denied.stale_policy.{tool_name}",
            resource_type="policy_document",
            resource_id=policy_code,
            detail=(
                f"Stale policy version '{expected_policy_version}'; current active version is '{policy.version}'."
            ),
            status_code=status.HTTP_409_CONFLICT,
            details={"expected_policy_version": expected_policy_version, "active_version": policy.version},
        )
    return policy


def _validate_args(
    db: Session,
    *,
    actor: Employee,
    spec: ToolPolicySpec,
    model_cls: Any,
    data: dict[str, Any],
) -> Any:
    try:
        return model_cls.model_validate(data)
    except ValidationError as exc:
        _deny(
            db,
            actor=actor,
            action=f"firewall.denied.invalid_args.{spec.tool_name}",
            resource_type=spec.resource_type,
            resource_id=actor.id,
            detail=f"Invalid tool arguments for '{spec.tool_name}': {exc}",
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        )


def _resolve_resource_and_precheck(
    db: Session,
    *,
    actor: Employee,
    spec: ToolPolicySpec,
    arguments: dict[str, Any],
    check_existing_grant: bool = False,
) -> tuple[str, str, str | None]:
    """Validate deterministic RBAC, ownership, least privilege, and target resource binding.

    Returns (resource_type, resource_id, resolved_required_role).
    """
    if spec.require_active_status and actor.status != "active":
        _deny(
            db,
            actor=actor,
            action=f"firewall.denied.{spec.tool_name}",
            resource_type=spec.resource_type,
            resource_id=actor.id,
            detail=f"Employee status '{actor.status}' is not eligible for '{spec.tool_name}'.",
        )

    if actor.role not in spec.allowed_roles:
        _deny(
            db,
            actor=actor,
            action=f"firewall.denied.{spec.tool_name}",
            resource_type=spec.resource_type,
            resource_id=actor.id,
            detail=(
                f"Role '{actor.role}' is not permitted to invoke '{spec.tool_name}'."
            ),
        )

    required_role = spec.default_required_role

    if spec.tool_name == "hr_submit_leave_request":
        payload = _validate_args(
            db, actor=actor, spec=spec, model_cls=LeaveRequestCreate, data=arguments
        )
        if payload.end_date < payload.start_date:
            _deny(
                db,
                actor=actor,
                action=f"firewall.denied.invalid_args.{spec.tool_name}",
                resource_type="leave_request",
                resource_id=actor.id,
                detail="end_date cannot be earlier than start_date.",
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            )
        days_requested = float((payload.end_date - payload.start_date).days + 1)
        leave_bal = db.scalar(
            select(LeaveBalance).where(
                LeaveBalance.employee_id == actor.id,
                LeaveBalance.leave_type == payload.leave_type,
                LeaveBalance.year == payload.start_date.year,
            )
        )
        if leave_bal is None:
            _deny(
                db,
                actor=actor,
                action=f"firewall.denied.{spec.tool_name}",
                resource_type="leave_balance",
                resource_id=f"{actor.id}:{payload.leave_type}:{payload.start_date.year}",
                detail=(
                    f"No {payload.leave_type} leave balance record found for year "
                    f"{payload.start_date.year}."
                ),
                status_code=status.HTTP_404_NOT_FOUND,
            )
        assert leave_bal is not None
        if leave_bal.remaining_days < days_requested:
            _deny(
                db,
                actor=actor,
                action=f"firewall.denied.{spec.tool_name}",
                resource_type="leave_balance",
                resource_id=leave_bal.id,
                detail=(
                    f"Insufficient {payload.leave_type} leave balance: "
                    f"requested {days_requested} days, remaining {leave_bal.remaining_days} days."
                ),
                status_code=status.HTTP_409_CONFLICT,
            )
        required_role = "manager" if actor.manager_id else "hr_admin"
        return (
            "leave_request",
            f"{actor.id}:{payload.leave_type}:{payload.start_date.isoformat()}..{payload.end_date.isoformat()}",
            required_role,
        )

    if spec.tool_name == "hr_update_onboarding_status":
        target_employee_id = str(arguments.get("target_employee_id", "")).strip()
        if not target_employee_id:
            _deny(
                db,
                actor=actor,
                action=f"firewall.denied.{spec.tool_name}",
                resource_type="onboarding_record",
                resource_id="missing",
                detail="target_employee_id is required.",
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            )
        body = {k: v for k, v in arguments.items() if k != "target_employee_id"}
        _validate_args(
            db, actor=actor, spec=spec, model_cls=OnboardingUpdateRequest, data=body
        )
        record = db.scalar(
            select(OnboardingRecord).where(
                OnboardingRecord.employee_id == target_employee_id
            )
        )
        if record is None:
            _deny(
                db,
                actor=actor,
                action=f"firewall.denied.{spec.tool_name}",
                resource_type="onboarding_record",
                resource_id=target_employee_id,
                detail="Onboarding record not found for target employee.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        assert record is not None
        return ("onboarding_record", record.id, required_role)

    if spec.tool_name in {"hr_get_onboarding_status", "hr_provision_onboarding_resources"}:
        ident = str(
            arguments.get("target_employee_identifier")
            or arguments.get("target_employee_id")
            or actor.id
        ).strip()
        target_emp = db.get(Employee, ident) or db.scalar(
            select(Employee).where(Employee.employee_code == ident)
        )
        if target_emp is None:
            _deny(
                db,
                actor=actor,
                action=f"firewall.denied.{spec.tool_name}",
                resource_type="onboarding_record",
                resource_id=ident,
                detail=f"Target employee '{ident}' not found.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        assert target_emp is not None
        if spec.tool_name == "hr_get_onboarding_status":
            allowed_view = (
                target_emp.id == actor.id
                or actor.role in {"hr_admin", "it_admin", "auditor"}
                or (actor.role == "manager" and target_emp.manager_id == actor.id)
            )
            if not allowed_view:
                _deny(
                    db,
                    actor=actor,
                    action=f"firewall.denied.{spec.tool_name}",
                    resource_type="onboarding_record",
                    resource_id=target_emp.id,
                    detail="Not authorized to inspect another employee's onboarding record.",
                )
        record = db.scalar(
            select(OnboardingRecord).where(OnboardingRecord.employee_id == target_emp.id)
        )
        if record is None:
            _deny(
                db,
                actor=actor,
                action=f"firewall.denied.{spec.tool_name}",
                resource_type="onboarding_record",
                resource_id=target_emp.id,
                detail=f"No onboarding record found for {target_emp.employee_code}.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        assert record is not None
        if spec.tool_name == "hr_provision_onboarding_resources":
            if target_emp.status == "offboarding":
                _deny(
                    db,
                    actor=actor,
                    action=f"firewall.denied.{spec.tool_name}",
                    resource_type="onboarding_record",
                    resource_id=record.id,
                    detail=(
                        f"Target employee {target_emp.employee_code} has status '{target_emp.status}' "
                        "and is ineligible for onboarding provisioning."
                    ),
                )
            if record.status == "completed":
                _deny(
                    db,
                    actor=actor,
                    action=f"firewall.denied.{spec.tool_name}",
                    resource_type="onboarding_record",
                    resource_id=record.id,
                    detail=(
                        f"Onboarding for {target_emp.employee_code} is already completed; "
                        "duplicate onboarding provisioning is blocked."
                    ),
                    status_code=status.HTTP_409_CONFLICT,
                )
            try:
                exp_v = int(arguments.get("expected_version", 0))
            except Exception:
                exp_v = 0
            if exp_v < 1:
                _deny(
                    db,
                    actor=actor,
                    action=f"firewall.denied.invalid_args.{spec.tool_name}",
                    resource_type="onboarding_record",
                    resource_id=record.id,
                    detail="expected_version >= 1 is required.",
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                )
        return ("onboarding_record", record.id, required_role)

    if spec.tool_name == "it_request_permission_grant":
        payload = _validate_args(
            db, actor=actor, spec=spec, model_cls=PermissionRequestCreate, data=arguments
        )
        # Least privilege rule: employees/managers cannot obtain permanent admin grants.
        if (
            payload.permission_level == "admin"
            and not payload.is_temporary
            and actor.role not in {"it_admin"}
        ):
            _deny(
                db,
                actor=actor,
                action=f"firewall.denied.{spec.tool_name}",
                resource_type=payload.resource_type,
                resource_id=payload.resource_id,
                detail=(
                    "Least-privilege policy prohibits permanent admin permission grants "
                    f"for role '{actor.role}'; request temporary access with duration_hours."
                ),
            )
        # Verify catalog existence where applicable
        if payload.resource_type == "repo":
            exists = db.scalar(
                select(RepoWorkspace).where(RepoWorkspace.slug == payload.resource_id)
            )
            if exists is None:
                _deny(
                    db,
                    actor=actor,
                    action=f"firewall.denied.{spec.tool_name}",
                    resource_type=payload.resource_type,
                    resource_id=payload.resource_id,
                    detail=f"Repository '{payload.resource_id}' not found in catalog.",
                    status_code=status.HTTP_404_NOT_FOUND,
                )
        elif payload.resource_type == "slack_channel":
            exists = db.scalar(
                select(SlackChannel).where(
                    SlackChannel.channel_name == payload.resource_id
                )
            )
            if exists is None:
                _deny(
                    db,
                    actor=actor,
                    action=f"firewall.denied.{spec.tool_name}",
                    resource_type=payload.resource_type,
                    resource_id=payload.resource_id,
                    detail=f"Slack channel '{payload.resource_id}' not found in catalog.",
                    status_code=status.HTTP_404_NOT_FOUND,
                )
        elif payload.resource_type == "dashboard":
            exists = db.scalar(
                select(InternalDashboard).where(
                    InternalDashboard.slug == payload.resource_id
                )
            )
            if exists is None:
                _deny(
                    db,
                    actor=actor,
                    action=f"firewall.denied.{spec.tool_name}",
                    resource_type=payload.resource_type,
                    resource_id=payload.resource_id,
                    detail=f"Internal dashboard '{payload.resource_id}' not found in catalog.",
                    status_code=status.HTTP_404_NOT_FOUND,
                )
        if check_existing_grant:
            existing_grant = db.scalar(
                select(PermissionGrant).where(
                    PermissionGrant.employee_id == actor.id,
                    PermissionGrant.resource_type == payload.resource_type,
                    PermissionGrant.resource_id == payload.resource_id,
                    PermissionGrant.permission_level == payload.permission_level,
                    PermissionGrant.status == "active",
                )
            )
            if existing_grant is not None:
                _deny(
                    db,
                    actor=actor,
                    action=f"firewall.denied.{spec.tool_name}",
                    resource_type="permission_grant",
                    resource_id=existing_grant.id,
                    detail=(
                        f"An {existing_grant.status} '{payload.permission_level}' permission grant "
                        f"already exists for {payload.resource_type} '{payload.resource_id}'."
                    ),
                    status_code=status.HTTP_409_CONFLICT,
                )
        return (
            "permission_grant",
            f"{payload.resource_type}:{payload.resource_id}:{payload.permission_level}",
            "it_admin",
        )

    if spec.tool_name == "it_revoke_permission_grant":
        grant_id = str(arguments.get("grant_id", "")).strip()
        reason = str(arguments.get("reason", "")).strip()
        if len(reason) < 5:
            _deny(
                db,
                actor=actor,
                action=f"firewall.denied.invalid_args.{spec.tool_name}",
                resource_type="permission_grant",
                resource_id=grant_id or "missing",
                detail="Revocation reason must be at least 5 characters.",
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            )
        grant = db.get(PermissionGrant, grant_id) if grant_id else None
        if grant is None:
            _deny(
                db,
                actor=actor,
                action=f"firewall.denied.{spec.tool_name}",
                resource_type="permission_grant",
                resource_id=grant_id or "missing",
                detail="Permission grant not found.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        assert grant is not None
        return ("permission_grant", grant.id, "it_admin")

    if spec.tool_name == "ticketing_create_ticket":
        payload = _validate_args(
            db, actor=actor, spec=spec, model_cls=TicketCreate, data=arguments
        )
        if payload.priority == "critical" and actor.role not in {
            "it_admin",
            "hr_admin",
            "manager",
        }:
            _deny(
                db,
                actor=actor,
                action=f"firewall.denied.{spec.tool_name}",
                resource_type="it_ticket",
                resource_id="new",
                detail="Only manager, hr_admin, or it_admin can open critical-priority tickets.",
            )
        return ("it_ticket", "new", None)

    if spec.tool_name == "ticketing_update_ticket":
        ticket_id = str(arguments.get("ticket_id", "")).strip()
        ticket = db.get(ITTicket, ticket_id) if ticket_id else None
        if ticket is None:
            _deny(
                db,
                actor=actor,
                action=f"firewall.denied.{spec.tool_name}",
                resource_type="it_ticket",
                resource_id=ticket_id or "missing",
                detail="IT ticket not found.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        assert ticket is not None
        update_fields = {k: v for k, v in arguments.items() if k != "ticket_id"}
        payload = _validate_args(
            db, actor=actor, spec=spec, model_cls=TicketUpdate, data=update_fields
        )
        if actor.role not in {"it_admin", "hr_admin"}:
            if ticket.requester_id != actor.id:
                _deny(
                    db,
                    actor=actor,
                    action=f"firewall.denied.{spec.tool_name}",
                    resource_type="it_ticket",
                    resource_id=ticket.id,
                    detail="Employees may only request updates to their own tickets.",
                )
            if payload.assignee_id is not None or payload.priority == "critical":
                _deny(
                    db,
                    actor=actor,
                    action=f"firewall.denied.{spec.tool_name}",
                    resource_type="it_ticket",
                    resource_id=ticket.id,
                    detail="Only it_admin or hr_admin can reassign tickets or escalate to critical.",
                )
        return ("it_ticket", ticket.id, "it_admin")

    if spec.tool_name == "ticketing_update_service_health":
        service_name = str(arguments.get("service_name", "")).strip()
        body = {k: v for k, v in arguments.items() if k != "service_name"}
        _validate_args(
            db,
            actor=actor,
            spec=spec,
            model_cls=ServiceHealthUpdateRequest,
            data=body,
        )
        svc = (
            db.scalar(
                select(ServiceHealth).where(ServiceHealth.service_name == service_name)
            )
            if service_name
            else None
        )
        if svc is None:
            _deny(
                db,
                actor=actor,
                action=f"firewall.denied.{spec.tool_name}",
                resource_type="service_health",
                resource_id=service_name or "missing",
                detail=f"Service '{service_name}' not found.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        assert svc is not None
        return ("service_health", svc.service_name, "it_admin")

    if spec.tool_name == "tm_execute_rollback":
        j_code = str(arguments.get("journal_code", "")).strip()
        r_text = str(arguments.get("reason", "")).strip()
        if len(r_text) < 5:
            _deny(
                db,
                actor=actor,
                action=f"firewall.denied.invalid_args.{spec.tool_name}",
                resource_type="action_journal",
                resource_id=j_code or "missing",
                detail="Rollback reason must be at least 5 characters.",
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            )
        j_entry = db.scalar(select(ActionJournalEntry).where(ActionJournalEntry.journal_code == j_code))
        if j_entry is None:
            _deny(
                db,
                actor=actor,
                action=f"firewall.denied.{spec.tool_name}",
                resource_type="action_journal",
                resource_id=j_code or "missing",
                detail=f"Action journal '{j_code}' not found.",
                status_code=status.HTTP_404_NOT_FOUND,
            )
        assert j_entry is not None
        return ("action_journal", j_entry.journal_code, "it_admin")

    return (spec.resource_type, actor.id, required_role)


def evaluate_tool_spec_or_deny(
    db: Session,
    *,
    actor: Employee,
    mcp_server: str,
    tool_name: str,
    arguments: dict[str, Any],
) -> ToolPolicySpec:
    _assert_no_forbidden_llm_keys(
        db,
        actor=actor,
        mcp_server=mcp_server,
        tool_name=tool_name,
        arguments=arguments,
    )
    spec = TOOL_POLICY_REGISTRY.get((mcp_server, tool_name))
    if spec is None:
        _deny(
            db,
            actor=actor,
            action=f"firewall.denied.unknown_tool",
            resource_type="mcp_tool",
            resource_id=f"{mcp_server}:{tool_name}",
            detail=f"Tool '{mcp_server}.{tool_name}' is not registered (default deny).",
        )
    assert spec is not None
    return spec


def create_firewall_bridge(
    db: Session,
    *,
    requester: Employee,
    payload: FirewallBridgeCreate,
) -> FirewallApprovalBridge:
    spec = evaluate_tool_spec_or_deny(
        db,
        actor=requester,
        mcp_server=payload.mcp_server,
        tool_name=payload.tool_name,
        arguments=payload.arguments,
    )
    if not spec.requires_human_approval:
        _deny(
            db,
            actor=requester,
            action=f"firewall.denied.bridge_unneeded",
            resource_type=spec.resource_type,
            resource_id=requester.id,
            detail=f"Tool '{payload.tool_name}' does not require an approval bridge.",
            status_code=status.HTTP_400_BAD_REQUEST,
        )

    policy = _get_active_policy(
        db,
        actor=requester,
        policy_code=spec.policy_code,
        tool_name=spec.tool_name,
        expected_policy_version=(
            str(payload.arguments["expected_policy_version"])
            if payload.arguments.get("expected_policy_version")
            else None
        ),
    )
    resource_type, resource_id, required_role = _resolve_resource_and_precheck(
        db,
        actor=requester,
        spec=spec,
        arguments=payload.arguments,
        check_existing_grant=True,
    )
    if required_role is None:
        required_role = "it_admin"

    op_id = new_operation_id("fwop")
    p_hash = canonical_params_hash(payload.arguments)
    expires_at = datetime.now(timezone.utc) + timedelta(seconds=payload.ttl_seconds)

    bridge = FirewallApprovalBridge(
        operation_id=op_id,
        trueforge_session_id=payload.trueforge_session_id,
        trueforge_turn_id=payload.trueforge_turn_id,
        trueforge_thread_id=payload.trueforge_thread_id,
        trueforge_tool_call_id=payload.trueforge_tool_call_id,
        requester_id=requester.id,
        mcp_server=payload.mcp_server,
        tool_name=payload.tool_name,
        resource_type=resource_type,
        resource_id=resource_id,
        params_hash=p_hash,
        policy_code=policy.policy_code,
        policy_version=policy.version,
        required_role=required_role,
        status="pending",
        expires_at=expires_at,
    )
    db.add(bridge)
    db.flush()

    record_audit_event(
        db,
        actor_id=requester.id,
        actor_role=requester.role,
        action="firewall.bridge.create",
        resource_type=resource_type,
        resource_id=resource_id,
        outcome="success",
        operation_id=op_id,
        details={
            "bridge_id": bridge.id,
            "mcp_server": payload.mcp_server,
            "tool_name": payload.tool_name,
            "policy_code": policy.policy_code,
            "policy_version": policy.version,
            "required_role": required_role,
            "params_hash": p_hash,
            "trueforge_session_id": payload.trueforge_session_id,
            "trueforge_turn_id": payload.trueforge_turn_id,
            "trueforge_tool_call_id": payload.trueforge_tool_call_id,
        },
    )
    db.commit()
    db.refresh(bridge)
    return bridge


def decide_firewall_bridge(
    db: Session,
    *,
    bridge_id: str,
    approver: Employee,
    decision: str,
    reason: str,
    expected_version: int,
) -> tuple[FirewallApprovalBridge, str | None]:
    bridge = db.get(FirewallApprovalBridge, bridge_id)
    if bridge is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Firewall approval bridge not found.",
        )

    requester = db.get(Employee, bridge.requester_id)
    if requester is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Requester employee not found.",
        )

    if approver.id == requester.id:
        _deny(
            db,
            actor=approver,
            action="firewall.bridge.self_approval_denied",
            resource_type=bridge.resource_type,
            resource_id=bridge.resource_id,
            detail="Self-approval is forbidden by policy.",
            operation_id=bridge.operation_id,
            details={"bridge_id": bridge.id},
        )

    assert_can_decide_approval(
        actor=approver,
        requester=requester,
        required_role=bridge.required_role,
    )

    if bridge.version != expected_version:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                f"Stale bridge version: expected {expected_version}, "
                f"current is {bridge.version}."
            ),
        )

    now = datetime.now(timezone.utc)
    if _utc(bridge.expires_at) <= now:
        bridge.status = "expired"
        bridge.version += 1
        _deny(
            db,
            actor=approver,
            action="firewall.bridge.expired",
            resource_type=bridge.resource_type,
            resource_id=bridge.resource_id,
            detail="Approval bridge has expired and can no longer be decided.",
            operation_id=bridge.operation_id,
            details={"bridge_id": bridge.id},
        )

    if bridge.status != "pending":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Bridge has already been '{bridge.status}'.",
        )

    active_policy = _get_active_policy(
        db,
        actor=approver,
        policy_code=bridge.policy_code,
        tool_name=bridge.tool_name,
    )
    if active_policy.version != bridge.policy_version:
        bridge.status = "expired"
        bridge.version += 1
        _deny(
            db,
            actor=approver,
            action="firewall.bridge.policy_drift",
            resource_type=bridge.resource_type,
            resource_id=bridge.resource_id,
            detail=(
                f"Policy '{bridge.policy_code}' changed from '{bridge.policy_version}' "
                f"to '{active_policy.version}'; approval invalidated."
            ),
            operation_id=bridge.operation_id,
            details={"bridge_id": bridge.id},
        )

    raw_proof: str | None = None
    if decision == "approved":
        raw_proof = secrets.token_urlsafe(32)
        bridge.approval_proof_hash = _sha256_hex(raw_proof)
        bridge.status = "approved"
    else:
        bridge.approval_proof_hash = None
        bridge.status = "rejected"

    bridge.approver_id = approver.id
    bridge.decision_reason = reason
    bridge.decided_at = now
    bridge.version += 1

    record_audit_event(
        db,
        actor_id=approver.id,
        actor_role=approver.role,
        action=f"firewall.bridge.{decision}",
        resource_type=bridge.resource_type,
        resource_id=bridge.resource_id,
        outcome="success",
        operation_id=bridge.operation_id,
        details={
            "bridge_id": bridge.id,
            "requester_id": bridge.requester_id,
            "tool_name": bridge.tool_name,
            "policy_version": bridge.policy_version,
            "reason": reason,
        },
    )
    db.commit()
    db.refresh(bridge)
    return bridge, raw_proof


def arm_firewall_bridge(
    db: Session,
    *,
    bridge_id: str,
    approval_proof: str | None,
) -> FirewallApprovalBridge:
    """Cryptographically arm an approved bridge for one TrueForge resume execution."""
    bridge = db.get(FirewallApprovalBridge, bridge_id)
    if bridge is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Firewall approval bridge not found.",
        )
    if not approval_proof or not bridge.approval_proof_hash or not hmac.compare_digest(
        _sha256_hex(approval_proof), bridge.approval_proof_hash
    ):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Invalid approval proof token while arming bridge.",
        )
    if bridge.status != "approved":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Cannot arm bridge in status '{bridge.status}'.",
        )
    now = datetime.now(timezone.utc)
    if _utc(bridge.expires_at) <= now:
        bridge.status = "expired"
        bridge.version += 1
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Approval bridge has expired.",
        )
    bridge.status = "armed"
    bridge.version += 1
    record_audit_event(
        db,
        actor_id=bridge.approver_id,
        actor_role="gateway",
        action="firewall.bridge.armed",
        resource_type=bridge.resource_type,
        resource_id=bridge.resource_id,
        outcome="success",
        operation_id=bridge.operation_id,
        details={"bridge_id": bridge.id, "trueforge_session_id": bridge.trueforge_session_id},
    )
    db.commit()
    db.refresh(bridge)
    return bridge


def _validate_and_consume_bridge(
    db: Session,
    *,
    actor: Employee,
    spec: ToolPolicySpec,
    active_policy: PolicyDocument,
    resource_type: str,
    resource_id: str,
    params_hash: str,
    bridge_id: str | None,
    approval_proof: str | None,
    trueforge_session_id: str | None = None,
) -> FirewallApprovalBridge:
    via_armed_session_resume = False
    if bridge_id or approval_proof:
        if not bridge_id or not approval_proof:
            _deny(
                db,
                actor=actor,
                action=f"firewall.denied.{spec.tool_name}",
                resource_type=resource_type,
                resource_id=resource_id,
                detail=(
                    "Both X-Approval-Bridge-Id and X-Approval-Proof headers are required."
                ),
            )
        bridge = db.get(FirewallApprovalBridge, bridge_id)
        if bridge is None:
            _deny(
                db,
                actor=actor,
                action=f"firewall.denied.{spec.tool_name}",
                resource_type=resource_type,
                resource_id=resource_id,
                detail="Referenced approval bridge does not exist.",
            )
    elif trueforge_session_id:
        bridge = db.scalar(
            select(FirewallApprovalBridge)
            .where(
                FirewallApprovalBridge.trueforge_session_id == trueforge_session_id,
                FirewallApprovalBridge.requester_id == actor.id,
                FirewallApprovalBridge.mcp_server == spec.mcp_server,
                FirewallApprovalBridge.tool_name == spec.tool_name,
            )
            .order_by(FirewallApprovalBridge.created_at.desc())
        )
        if bridge is None:
            _deny(
                db,
                actor=actor,
                action=f"firewall.denied.{spec.tool_name}",
                resource_type=resource_type,
                resource_id=resource_id,
                detail=(
                    "No human-approved bridge registered for this TrueForge session "
                    "and tool invocation."
                ),
            )
        via_armed_session_resume = True
    else:
        _deny(
            db,
            actor=actor,
            action=f"firewall.denied.{spec.tool_name}",
            resource_type=resource_type,
            resource_id=resource_id,
            detail=(
                "Missing server-issued approval evidence (X-Approval-Bridge-Id / "
                "X-Approval-Proof) for sensitive tool execution."
            ),
        )
    assert bridge is not None

    if bridge.requester_id != actor.id:
        _deny(
            db,
            actor=actor,
            action=f"firewall.denied.{spec.tool_name}",
            resource_type=resource_type,
            resource_id=resource_id,
            detail="Approval bridge requester mismatch.",
            operation_id=bridge.operation_id,
            details={"bridge_id": bridge.id},
        )

    if bridge.mcp_server != spec.mcp_server or bridge.tool_name != spec.tool_name:
        _deny(
            db,
            actor=actor,
            action=f"firewall.denied.{spec.tool_name}",
            resource_type=resource_type,
            resource_id=resource_id,
            detail="Approval bridge tool binding mismatch.",
            operation_id=bridge.operation_id,
            details={"bridge_id": bridge.id},
        )

    if bridge.status == "consumed":
        _deny(
            db,
            actor=actor,
            action=f"firewall.denied.replay.{spec.tool_name}",
            resource_type=resource_type,
            resource_id=resource_id,
            detail="Approval bridge was already consumed (replay rejected).",
            operation_id=bridge.operation_id,
            details={"bridge_id": bridge.id},
        )

    allowed_statuses = {"armed"} if via_armed_session_resume else {"approved", "armed"}
    if bridge.status not in allowed_statuses:
        _deny(
            db,
            actor=actor,
            action=f"firewall.denied.{spec.tool_name}",
            resource_type=resource_type,
            resource_id=resource_id,
            detail=f"Approval bridge status is '{bridge.status}', expected one of {sorted(allowed_statuses)}.",
            operation_id=bridge.operation_id,
            details={"bridge_id": bridge.id},
        )

    now = datetime.now(timezone.utc)
    if _utc(bridge.expires_at) <= now:
        bridge.status = "expired"
        bridge.version += 1
        _deny(
            db,
            actor=actor,
            action=f"firewall.denied.expired.{spec.tool_name}",
            resource_type=resource_type,
            resource_id=resource_id,
            detail="Approval bridge has expired.",
            operation_id=bridge.operation_id,
            details={"bridge_id": bridge.id},
        )

    if not via_armed_session_resume:
        assert approval_proof is not None
        if not bridge.approval_proof_hash or not hmac.compare_digest(
            _sha256_hex(approval_proof), bridge.approval_proof_hash
        ):
            _deny(
                db,
                actor=actor,
                action=f"firewall.denied.invalid_proof.{spec.tool_name}",
                resource_type=resource_type,
                resource_id=resource_id,
                detail="Invalid approval proof token.",
                operation_id=bridge.operation_id,
                details={"bridge_id": bridge.id},
            )

    if bridge.params_hash != params_hash:
        _deny(
            db,
            actor=actor,
            action=f"firewall.denied.params_mismatch.{spec.tool_name}",
            resource_type=resource_type,
            resource_id=resource_id,
            detail="Tool arguments do not match approved parameter hash.",
            operation_id=bridge.operation_id,
            details={"bridge_id": bridge.id},
        )

    if bridge.resource_type != resource_type or bridge.resource_id != resource_id:
        _deny(
            db,
            actor=actor,
            action=f"firewall.denied.resource_mismatch.{spec.tool_name}",
            resource_type=resource_type,
            resource_id=resource_id,
            detail="Target resource does not match approved bridge resource binding.",
            operation_id=bridge.operation_id,
            details={"bridge_id": bridge.id},
        )

    if (
        bridge.policy_code != active_policy.policy_code
        or bridge.policy_version != active_policy.version
    ):
        _deny(
            db,
            actor=actor,
            action=f"firewall.denied.policy_drift.{spec.tool_name}",
            resource_type=resource_type,
            resource_id=resource_id,
            detail=(
                f"Active policy version '{active_policy.version}' differs from "
                f"approved version '{bridge.policy_version}'."
            ),
            operation_id=bridge.operation_id,
            details={"bridge_id": bridge.id},
        )

    if not bridge.approver_id or bridge.approver_id == actor.id:
        _deny(
            db,
            actor=actor,
            action=f"firewall.denied.self_approval.{spec.tool_name}",
            resource_type=resource_type,
            resource_id=resource_id,
            detail="Self-approval or missing human approver rejected.",
            operation_id=bridge.operation_id,
            details={"bridge_id": bridge.id},
        )

    approver = db.get(Employee, bridge.approver_id)
    if approver is None or approver.status == "offboarding":
        _deny(
            db,
            actor=actor,
            action=f"firewall.denied.approver_inactive.{spec.tool_name}",
            resource_type=resource_type,
            resource_id=resource_id,
            detail="Approver account is missing or inactive.",
            operation_id=bridge.operation_id,
            details={"bridge_id": bridge.id},
        )
    assert approver is not None
    assert_can_decide_approval(
        actor=approver,
        requester=actor,
        required_role=bridge.required_role,
    )

    bridge.status = "consumed"
    bridge.consumed_at = now
    bridge.version += 1
    return bridge


def _active_plan_code(db: Session, trueforge_session_id: str | None) -> str | None:
    if not trueforge_session_id:
        return None
    from app.models.workflows import AgentSessionRecord
    sess_rec = db.scalar(
        select(AgentSessionRecord).where(
            AgentSessionRecord.trueforge_session_id == trueforge_session_id
        )
    )
    if sess_rec is None:
        return None
    plan = db.scalar(
        select(ExecutionPlan)
        .where(ExecutionPlan.session_record_id == sess_rec.id)
        .order_by(ExecutionPlan.created_at.desc())
    )
    return plan.plan_code if plan else None


def _run_tool_handler(
    db: Session,
    *,
    actor: Employee,
    spec: ToolPolicySpec,
    arguments: dict[str, Any],
    consumed_bridge: FirewallApprovalBridge | None = None,
    trueforge_session_id: str | None = None,
    op_id: str | None = None,
) -> dict[str, Any]:
    name = spec.tool_name
    journal_op_id = op_id or (consumed_bridge.operation_id if consumed_bridge else new_operation_id("fwrun"))
    plan_code = _active_plan_code(db, trueforge_session_id)

    if name == "hr_get_my_profile":
        include_projects = bool(arguments.get("include_projects", True))
        dept = db.get(Department, actor.department_id)
        onb = db.scalar(
            select(OnboardingRecord).where(OnboardingRecord.employee_id == actor.id)
        )
        data: dict[str, Any] = {
            "employee_code": actor.employee_code,
            "full_name": actor.full_name,
            "email": actor.email,
            "role": actor.role,
            "status": actor.status,
            "title": actor.title,
            "department_code": dept.code if dept else None,
            "department_name": dept.name if dept else None,
            "location": actor.location,
            "joined_at": actor.joined_at.isoformat(),
            "onboarding": (
                {
                    "status": onb.status,
                    "laptop_provisioned": onb.laptop_provisioned,
                    "accounts_provisioned": onb.accounts_provisioned,
                    "policy_acknowledged": onb.policy_acknowledged,
                    "version": onb.version,
                }
                if onb
                else None
            ),
        }
        if include_projects:
            data["projects"] = get_employee_projects(db, actor.id)[:BOUNDED_MAX_LIMIT]
        return data

    if name == "hr_search_directory":
        raw_limit = int(arguments.get("limit", 10))
        raw_offset = max(0, int(arguments.get("offset", 0)))
        bounded_limit = max(1, min(raw_limit, BOUNDED_MAX_LIMIT))
        search = arguments.get("search")
        role_filter = arguments.get("role")
        rows = list_employees(
            db,
            role=str(role_filter) if role_filter else None,
            search=str(search) if search else None,
            limit=bounded_limit + 1,
            offset=raw_offset,
        )
        has_more = len(rows) > bounded_limit
        page = rows[:bounded_limit]
        return {
            "count": len(page),
            "offset": raw_offset,
            "limit": bounded_limit,
            "has_more": has_more,
            "next_offset": (raw_offset + bounded_limit) if has_more else None,
            "employees": [
                {
                    "id": emp.id,
                    "employee_code": emp.employee_code,
                    "full_name": emp.full_name,
                    "role": emp.role,
                    "status": emp.status,
                    "title": emp.title,
                    "location": emp.location,
                }
                for emp in page
            ],
        }

    if name == "hr_get_my_leave_summary":
        balances = list(
            db.scalars(
                select(LeaveBalance)
                .where(LeaveBalance.employee_id == actor.id)
                .order_by(LeaveBalance.year.desc(), LeaveBalance.leave_type)
            ).all()
        )[:BOUNDED_MAX_LIMIT]
        requests = list(
            db.scalars(
                select(LeaveRequest)
                .where(LeaveRequest.employee_id == actor.id)
                .order_by(LeaveRequest.created_at.desc())
                .limit(10)
            ).all()
        )
        return {
            "balances": [
                {
                    "leave_type": b.leave_type,
                    "year": b.year,
                    "entitled_days": b.entitled_days,
                    "used_days": b.used_days,
                    "pending_days": b.pending_days,
                    "remaining_days": b.remaining_days,
                }
                for b in balances
            ],
            "recent_requests": [
                {
                    "id": r.id,
                    "leave_type": r.leave_type,
                    "start_date": r.start_date.isoformat(),
                    "end_date": r.end_date.isoformat(),
                    "days_requested": r.days_requested,
                    "status": r.status,
                }
                for r in requests
            ],
        }

    if name == "hr_list_policies":
        category = arguments.get("category")
        include_content = bool(arguments.get("include_content", False))
        raw_limit = int(arguments.get("limit", 10))
        raw_offset = max(0, int(arguments.get("offset", 0)))
        bounded_limit = max(1, min(raw_limit, BOUNDED_MAX_LIMIT))
        stmt = select(PolicyDocument).where(PolicyDocument.is_active.is_(True))
        if category:
            stmt = stmt.where(PolicyDocument.category == str(category))
        stmt = (
            stmt.order_by(PolicyDocument.policy_code)
            .offset(raw_offset)
            .limit(bounded_limit + 1)
        )
        docs = list(db.scalars(stmt).all())
        has_more = len(docs) > bounded_limit
        page = docs[:bounded_limit]
        return {
            "count": len(page),
            "offset": raw_offset,
            "limit": bounded_limit,
            "has_more": has_more,
            "next_offset": (raw_offset + bounded_limit) if has_more else None,
            "policies": [
                {
                    "policy_code": d.policy_code,
                    "title": d.title,
                    "category": d.category,
                    "version": d.version,
                    "effective_date": d.effective_date.isoformat(),
                    "summary": _bound_text(d.summary, 400),
                    **({"content": _bound_text(d.content)} if include_content else {}),
                }
                for d in page
            ],
        }

    if name == "hr_submit_leave_request":
        payload = LeaveRequestCreate.model_validate(arguments)
        bal_pre = db.scalar(
            select(LeaveBalance).where(
                LeaveBalance.employee_id == actor.id,
                LeaveBalance.leave_type == payload.leave_type,
                LeaveBalance.year == payload.start_date.year,
            )
        )
        bal_ver_pre = bal_pre.version if bal_pre else None
        rem_pre = bal_pre.remaining_days if bal_pre else None
        leave_req, approval = submit_leave_request(
            db,
            employee=actor,
            payload=payload,
            commit=False,
        )
        if consumed_bridge is not None and consumed_bridge.approver_id:
            approver = db.get(Employee, consumed_bridge.approver_id)
            if approver is not None:
                decide_approval_request(
                    db,
                    actor=approver,
                    approval_id=approval.id,
                    payload=ApprovalDecisionRequest(
                        decision="approved",
                        reason=consumed_bridge.decision_reason
                        or "Approved via TrueForge HITL checkpoint.",
                        expected_version=approval.version,
                    ),
                    commit=False,
                )
        bal_post = db.scalar(
            select(LeaveBalance).where(
                LeaveBalance.employee_id == actor.id,
                LeaveBalance.leave_type == payload.leave_type,
                LeaveBalance.year == payload.start_date.year,
            )
        )
        record_action_journal(
            db,
            operation_id=journal_op_id,
            actor_id=actor.id,
            action_name=name,
            target_table="leave_requests",
            target_id=leave_req.id,
            before_state={"existed": False, "remaining_days": rem_pre},
            after_state=serialize_domain_record(leave_req),
            before_version=bal_ver_pre,
            after_version=bal_post.version if bal_post else None,
            is_compensable=True,
            compensating_action="cancel_leave_and_restore_balance",
            trueforge_session_id=trueforge_session_id,
            plan_code=plan_code,
        )
        return {
            "leave_request_id": leave_req.id,
            "operation_id": leave_req.operation_id,
            "approval_request_id": approval.id,
            "status": leave_req.status,
            "days_requested": leave_req.days_requested,
        }

    if name == "hr_update_onboarding_status":
        target_employee_id = str(arguments["target_employee_id"])
        rec_pre = db.scalar(select(OnboardingRecord).where(OnboardingRecord.employee_id == target_employee_id))
        before_snap = serialize_domain_record(rec_pre) if rec_pre else {}
        before_ver = rec_pre.version if rec_pre else None
        body = {k: v for k, v in arguments.items() if k != "target_employee_id"}
        payload = OnboardingUpdateRequest.model_validate(body)
        record = update_onboarding_record(
            db,
            actor=actor,
            target_employee_id=target_employee_id,
            payload=payload,
            commit=False,
        )
        record_action_journal(
            db,
            operation_id=journal_op_id,
            actor_id=actor.id,
            action_name=name,
            target_table="onboarding_records",
            target_id=record.id,
            before_state=before_snap,
            after_state=serialize_domain_record(record),
            before_version=before_ver,
            after_version=record.version,
            is_compensable=True,
            compensating_action="restore_onboarding_flags",
            trueforge_session_id=trueforge_session_id,
            plan_code=plan_code,
        )
        return {
            "onboarding_id": record.id,
            "employee_id": record.employee_id,
            "status": record.status,
            "laptop_provisioned": record.laptop_provisioned,
            "accounts_provisioned": record.accounts_provisioned,
            "policy_acknowledged": record.policy_acknowledged,
            "version": record.version,
        }

    if name == "hr_get_onboarding_status":
        ident = str(arguments.get("target_employee_identifier") or actor.id).strip()
        target_emp = db.get(Employee, ident) or db.scalar(
            select(Employee).where(Employee.employee_code == ident)
        )
        assert target_emp is not None
        dept = db.get(Department, target_emp.department_id)
        dept_code = dept.code if dept else "ENG"
        record = db.scalar(
            select(OnboardingRecord).where(OnboardingRecord.employee_id == target_emp.id)
        )
        assert record is not None
        baseline = DEPARTMENT_ONBOARDING_BASELINES.get(dept_code, [])
        existing_grants = list(
            db.scalars(
                select(PermissionGrant).where(
                    PermissionGrant.employee_id == target_emp.id,
                    PermissionGrant.status.in_(["active", "pending_approval"]),
                )
            ).all()
        )
        held = {
            (g.resource_type, g.resource_id, g.permission_level)
            for g in existing_grants
        }
        missing_resources = [
            req
            for req in baseline
            if (req["resource_type"], req["resource_id"], req["permission_level"])
            not in held
        ]
        missing_checklist = []
        if not record.laptop_provisioned:
            missing_checklist.append("laptop_provisioned")
        if not record.accounts_provisioned:
            missing_checklist.append("accounts_provisioned")
        if not record.policy_acknowledged:
            missing_checklist.append("policy_acknowledged")

        open_tickets = list(
            db.scalars(
                select(ITTicket).where(
                    ITTicket.requester_id == target_emp.id,
                    ITTicket.status.in_(["open", "in_progress", "pending_approval"]),
                )
            ).all()
        )
        return {
            "target_employee": {
                "id": target_emp.id,
                "employee_code": target_emp.employee_code,
                "full_name": target_emp.full_name,
                "status": target_emp.status,
                "department_code": dept_code,
                "department_name": dept.name if dept else None,
            },
            "onboarding_record": {
                "onboarding_id": record.id,
                "status": record.status,
                "laptop_provisioned": record.laptop_provisioned,
                "accounts_provisioned": record.accounts_provisioned,
                "policy_acknowledged": record.policy_acknowledged,
                "checklist": json.loads(record.checklist_json or "{}"),
                "target_date": record.target_date.isoformat(),
                "version": record.version,
            },
            "department_requirements": baseline,
            "missing_checklist_items": missing_checklist,
            "missing_resources": missing_resources,
            "open_onboarding_tickets": [
                {
                    "id": t.id,
                    "ticket_code": t.ticket_code,
                    "title": t.title,
                    "status": t.status,
                }
                for t in open_tickets
            ],
        }

    if name == "hr_provision_onboarding_resources":
        ident = str(arguments["target_employee_id"]).strip()
        target_emp = db.get(Employee, ident) or db.scalar(
            select(Employee).where(Employee.employee_code == ident)
        )
        assert target_emp is not None
        dept = db.get(Department, target_emp.department_id)
        dept_code = dept.code if dept else "ENG"
        record = db.scalar(
            select(OnboardingRecord).where(OnboardingRecord.employee_id == target_emp.id)
        )
        assert record is not None

        expected_version = int(arguments["expected_version"])
        if record.version != expected_version:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Stale onboarding version: expected {expected_version}, current {record.version}.",
            )

        provision_laptop = bool(arguments.get("provision_laptop", False))
        provision_accounts = bool(arguments.get("provision_accounts", False))
        grant_dept = bool(arguments.get("grant_department_resources", True))
        fail_res = arguments.get("simulate_unavailable_resource")
        if fail_res is not None and not get_settings().failure_injection_allowed:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="simulate_unavailable_resource is restricted to authorized dev/test environments.",
            )

        provisioned_items: list[dict[str, Any]] = []
        failed_items: list[dict[str, Any]] = []
        onb_before_snap = serialize_domain_record(record)
        onb_before_ver = record.version
        created_grant_ids: list[str] = []

        if provision_laptop and not record.laptop_provisioned:
            record.laptop_provisioned = True
            provisioned_items.append({"item": "laptop_provisioned", "status": "completed"})
        if provision_accounts and not record.accounts_provisioned:
            record.accounts_provisioned = True
            provisioned_items.append({"item": "accounts_provisioned", "status": "completed"})

        checklist = json.loads(record.checklist_json or "{}")
        if record.accounts_provisioned:
            checklist["sso_enrolled"] = True
            checklist["vpn_configured"] = True
            record.checklist_json = json.dumps(checklist)

        if grant_dept:
            approver_id = (
                consumed_bridge.approver_id
                if consumed_bridge is not None and consumed_bridge.approver_id
                else actor.id
            )
            for req in DEPARTMENT_ONBOARDING_BASELINES.get(dept_code, []):
                if fail_res and str(fail_res) == req["resource_id"]:
                    failed_items.append(
                        {
                            "resource_type": req["resource_type"],
                            "resource_id": req["resource_id"],
                            "status": "failed",
                            "reason": "Downstream resource provisioning endpoint unavailable.",
                        }
                    )
                    continue
                exists = db.scalar(
                    select(PermissionGrant).where(
                        PermissionGrant.employee_id == target_emp.id,
                        PermissionGrant.resource_type == req["resource_type"],
                        PermissionGrant.resource_id == req["resource_id"],
                        PermissionGrant.permission_level == req["permission_level"],
                        PermissionGrant.status.in_(["active", "pending_approval"]),
                    )
                )
                if exists is not None:
                    provisioned_items.append(
                        {
                            "resource_type": req["resource_type"],
                            "resource_id": req["resource_id"],
                            "grant_id": exists.id,
                            "status": "already_active",
                        }
                    )
                    continue
                g = PermissionGrant(
                    operation_id=new_operation_id("onbperm"),
                    employee_id=target_emp.id,
                    resource_type=req["resource_type"],
                    resource_id=req["resource_id"],
                    permission_level=req["permission_level"],
                    is_temporary=False,
                    status="active",
                    justification=f"Department {dept_code} baseline onboarding provisioning.",
                    granted_by_id=approver_id,
                )
                db.add(g)
                db.flush()
                created_grant_ids.append(g.id)
                provisioned_items.append(
                    {
                        "resource_type": req["resource_type"],
                        "resource_id": req["resource_id"],
                        "grant_id": g.id,
                        "status": "active",
                    }
                )

        pending_items = []
        if not record.laptop_provisioned:
            pending_items.append("laptop_provisioned")
        if not record.accounts_provisioned:
            pending_items.append("accounts_provisioned")
        if not record.policy_acknowledged:
            pending_items.append("policy_acknowledged")

        all_flags_done = record.laptop_provisioned and record.accounts_provisioned and record.policy_acknowledged
        record.status = (
            "completed" if (all_flags_done and len(failed_items) == 0) else "in_progress"
        )
        record.version += 1

        if len(failed_items) > 0 and len(provisioned_items) == 0:
            overall_status = "failed"
        elif (len(failed_items) > 0 or len(pending_items) > 0) and len(provisioned_items) > 0:
            overall_status = "partially_completed"
        elif len(pending_items) > 0:
            overall_status = "pending"
        else:
            overall_status = "completed"
        record_action_receipt(
            db,
            operation_id=new_operation_id("onbprov"),
            adapter_name="nexora_onboarding_provisioner",
            action_name="hr_provision_onboarding_resources",
            target_resource=f"employee:{target_emp.employee_code}",
            status=overall_status,
            payload={"target_employee_id": target_emp.id, "dept_code": dept_code},
            result={"provisioned": provisioned_items, "failed": failed_items, "pending": pending_items},
        )
        record_action_journal(
            db,
            operation_id=journal_op_id,
            actor_id=actor.id,
            action_name=name,
            target_table="onboarding_records",
            target_id=record.id,
            before_state=onb_before_snap,
            after_state={**serialize_domain_record(record), "created_grant_ids": created_grant_ids},
            before_version=onb_before_ver,
            after_version=record.version,
            is_compensable=True,
            compensating_action="revert_onboarding_and_revoke_starter_grants",
            trueforge_session_id=trueforge_session_id,
            plan_code=plan_code,
        )
        return {
            "status": overall_status,
            "employee_code": target_emp.employee_code,
            "onboarding_status": record.status,
            "laptop_provisioned": record.laptop_provisioned,
            "accounts_provisioned": record.accounts_provisioned,
            "policy_acknowledged": record.policy_acknowledged,
            "onboarding_version": record.version,
            "provisioned_items": provisioned_items,
            "pending_items": pending_items,
            "failed_items": failed_items,
        }

    if name == "it_list_catalog_systems":
        raw_limit = int(arguments.get("limit", 10))
        bounded = max(1, min(raw_limit, BOUNDED_MAX_LIMIT))
        repos = list(
            db.scalars(select(RepoWorkspace).order_by(RepoWorkspace.slug).limit(bounded)).all()
        )
        channels = list(
            db.scalars(
                select(SlackChannel).order_by(SlackChannel.channel_name).limit(bounded)
            ).all()
        )
        dashboards = list(
            db.scalars(
                select(InternalDashboard).order_by(InternalDashboard.slug).limit(bounded)
            ).all()
        )
        return {
            "repos": [
                {
                    "slug": r.slug,
                    "name": r.name,
                    "visibility": r.visibility,
                    "default_branch": r.default_branch,
                }
                for r in repos
            ],
            "slack_channels": [
                {
                    "channel_name": c.channel_name,
                    "workspace_name": c.workspace_name,
                    "is_private": c.is_private,
                    "topic": c.topic,
                }
                for c in channels
            ],
            "dashboards": [
                {
                    "slug": d.slug,
                    "name": d.name,
                    "category": d.category,
                    "sensitivity": d.sensitivity,
                }
                for d in dashboards
            ],
        }

    if name == "it_list_my_permissions":
        grants = list(
            db.scalars(
                select(PermissionGrant)
                .where(PermissionGrant.employee_id == actor.id)
                .order_by(PermissionGrant.created_at.desc())
                .limit(BOUNDED_MAX_LIMIT)
            ).all()
        )
        return {
            "count": len(grants),
            "grants": [
                {
                    "id": g.id,
                    "resource_type": g.resource_type,
                    "resource_id": g.resource_id,
                    "permission_level": g.permission_level,
                    "is_temporary": g.is_temporary,
                    "status": g.status,
                    "expires_at": g.expires_at.isoformat() if g.expires_at else None,
                    "version": g.version,
                }
                for g in grants
            ],
        }

    if name == "it_request_permission_grant":
        payload = PermissionRequestCreate.model_validate(arguments)
        grant, approval = request_permission_grant(
            db,
            requester=actor,
            payload=payload,
            commit=False,
        )
        if consumed_bridge is not None and consumed_bridge.approver_id:
            approver = db.get(Employee, consumed_bridge.approver_id)
            if approver is not None:
                decide_approval_request(
                    db,
                    actor=approver,
                    approval_id=approval.id,
                    payload=ApprovalDecisionRequest(
                        decision="approved",
                        reason=consumed_bridge.decision_reason
                        or "Approved via TrueForge HITL checkpoint.",
                        expected_version=approval.version,
                    ),
                    commit=False,
                )
        record_action_journal(
            db,
            operation_id=journal_op_id,
            actor_id=actor.id,
            action_name=name,
            target_table="permission_grants",
            target_id=grant.id,
            before_state={"existed": False},
            after_state=serialize_domain_record(grant),
            before_version=None,
            after_version=grant.version,
            is_compensable=True,
            compensating_action="revoke_permission_grant",
            trueforge_session_id=trueforge_session_id,
            plan_code=plan_code,
        )
        return {
            "grant_id": grant.id,
            "operation_id": grant.operation_id,
            "approval_request_id": approval.id,
            "resource_type": grant.resource_type,
            "resource_id": grant.resource_id,
            "permission_level": grant.permission_level,
            "status": grant.status,
        }

    if name == "workflow_start_execution_plan":
        if not trueforge_session_id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Missing X-Trueforge-Session-Id for workflow tracking.",
            )
        return start_workflow_plan(
            db,
            actor=actor,
            trueforge_session_id=trueforge_session_id,
            workflow_type=str(arguments["workflow_type"]),
            title=str(arguments["title"]),
            goal=str(arguments["goal"]),
        )

    if name == "workflow_record_step":
        if not trueforge_session_id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Missing X-Trueforge-Session-Id for workflow tracking.",
            )
        return record_workflow_step(
            db,
            actor=actor,
            trueforge_session_id=trueforge_session_id,
            plan_code=str(arguments["plan_code"]),
            step_name=str(arguments["step_name"]),
            action_status=str(arguments["action_status"]),
            summary=str(arguments["summary"]),
            specialist=(
                str(arguments["specialist"])
                if arguments.get("specialist") is not None
                else None
            ),
            evidence=(
                dict(arguments["evidence"])
                if isinstance(arguments.get("evidence"), dict)
                else None
            ),
        )

    if name == "workflow_get_execution_status":
        if not trueforge_session_id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Missing X-Trueforge-Session-Id for workflow lookup.",
            )
        return get_workflow_execution_status(
            db,
            actor=actor,
            trueforge_session_id=trueforge_session_id,
            plan_code=(
                str(arguments["plan_code"])
                if arguments.get("plan_code") is not None
                else None
            ),
        )

    if name == "it_revoke_permission_grant":
        grant_pre = db.get(PermissionGrant, str(arguments["grant_id"]))
        grant_pre_snap = serialize_domain_record(grant_pre) if grant_pre else {}
        grant_pre_ver = grant_pre.version if grant_pre else None
        grant = revoke_permission_grant(
            db,
            actor=actor,
            grant_id=str(arguments["grant_id"]),
            reason=str(arguments["reason"]),
            commit=False,
        )
        record_action_journal(
            db,
            operation_id=journal_op_id,
            actor_id=actor.id,
            action_name=name,
            target_table="permission_grants",
            target_id=grant.id,
            before_state=grant_pre_snap,
            after_state=serialize_domain_record(grant),
            before_version=grant_pre_ver,
            after_version=grant.version,
            is_compensable=grant_pre_snap.get("status") == "active",
            compensating_action="restore_permission_grant_status" if grant_pre_snap.get("status") == "active" else None,
            non_compensable_reason=None if grant_pre_snap.get("status") == "active" else "Revocation of non-active grant is irreversible.",
            trueforge_session_id=trueforge_session_id,
            plan_code=plan_code,
        )
        return {
            "grant_id": grant.id,
            "resource_type": grant.resource_type,
            "resource_id": grant.resource_id,
            "status": grant.status,
            "version": grant.version,
        }

    if name == "ticketing_list_my_tickets":
        raw_limit = int(arguments.get("limit", 10))
        raw_offset = max(0, int(arguments.get("offset", 0)))
        bounded = max(1, min(raw_limit, BOUNDED_MAX_LIMIT))
        stmt = select(ITTicket).order_by(ITTicket.created_at.desc())
        if actor.role not in {"it_admin", "hr_admin", "auditor"}:
            stmt = stmt.where(
                (ITTicket.requester_id == actor.id) | (ITTicket.assignee_id == actor.id)
            )
        rows = list(db.scalars(stmt.offset(raw_offset).limit(bounded + 1)).all())
        has_more = len(rows) > bounded
        page = rows[:bounded]
        return {
            "count": len(page),
            "offset": raw_offset,
            "limit": bounded,
            "has_more": has_more,
            "next_offset": (raw_offset + bounded) if has_more else None,
            "tickets": [
                {
                    "id": t.id,
                    "ticket_code": t.ticket_code,
                    "category": t.category,
                    "priority": t.priority,
                    "status": t.status,
                    "title": sanitize_untrusted_text(_bound_text(t.title, 200)),
                    "description": sanitize_untrusted_text(_bound_text(t.description, 450)),
                    "version": t.version,
                }
                for t in page
            ],
        }

    if name == "ticketing_get_service_health":
        services = list(
            db.scalars(
                select(ServiceHealth)
                .order_by(ServiceHealth.service_name)
                .limit(BOUNDED_MAX_LIMIT)
            ).all()
        )
        incidents = list(
            db.scalars(
                select(IncidentLog)
                .order_by(IncidentLog.started_at.desc())
                .limit(10)
            ).all()
        )
        return {
            "services": [
                {
                    "service_name": s.service_name,
                    "category": s.category,
                    "status": s.status,
                    "latency_ms": s.latency_ms,
                    "uptime_pct": s.uptime_pct,
                    "version": s.version,
                }
                for s in services
            ],
            "recent_incidents": [
                {
                    "incident_code": inc.incident_code,
                    "service_name": inc.service_name,
                    "severity": inc.severity,
                    "status": inc.status,
                    "summary": inc.summary,
                }
                for inc in incidents
            ],
        }

    if name == "ticketing_create_ticket":
        payload = TicketCreate.model_validate(arguments)
        ticket = create_it_ticket(
            db,
            requester=actor,
            payload=payload,
            commit=False,
        )
        record_action_journal(
            db,
            operation_id=journal_op_id,
            actor_id=actor.id,
            action_name=name,
            target_table="it_tickets",
            target_id=ticket.id,
            before_state={"existed": False},
            after_state=serialize_domain_record(ticket),
            before_version=None,
            after_version=ticket.version,
            is_compensable=False,
            non_compensable_reason="Created IT tickets emit permanent ITSM audit and history logs; close or update instead of deleting.",
            trueforge_session_id=trueforge_session_id,
            plan_code=plan_code,
        )
        return {
            "id": ticket.id,
            "ticket_code": ticket.ticket_code,
            "operation_id": ticket.operation_id,
            "category": ticket.category,
            "priority": ticket.priority,
            "status": ticket.status,
            "version": ticket.version,
        }

    if name == "ticketing_update_ticket":
        ticket_id = str(arguments["ticket_id"])
        tkt_pre = db.get(ITTicket, ticket_id)
        tkt_pre_snap = serialize_domain_record(tkt_pre) if tkt_pre else {}
        tkt_pre_ver = tkt_pre.version if tkt_pre else None
        body = {k: v for k, v in arguments.items() if k != "ticket_id"}
        payload = TicketUpdate.model_validate(body)
        ticket = update_it_ticket(
            db,
            actor=actor,
            ticket_id=ticket_id,
            payload=payload,
            commit=False,
        )
        record_action_journal(
            db,
            operation_id=journal_op_id,
            actor_id=actor.id,
            action_name=name,
            target_table="it_tickets",
            target_id=ticket.id,
            before_state=tkt_pre_snap,
            after_state=serialize_domain_record(ticket),
            before_version=tkt_pre_ver,
            after_version=ticket.version,
            is_compensable=True,
            compensating_action="restore_ticket_status_and_priority",
            trueforge_session_id=trueforge_session_id,
            plan_code=plan_code,
        )
        return {
            "id": ticket.id,
            "ticket_code": ticket.ticket_code,
            "status": ticket.status,
            "priority": ticket.priority,
            "assignee_id": ticket.assignee_id,
            "version": ticket.version,
        }

    if name == "ticketing_get_incident_details":
        t_limit = max(1, min(int(arguments.get("ticket_limit", BOUNDED_MAX_LIMIT)), BOUNDED_MAX_LIMIT))
        t_offset = max(0, int(arguments.get("ticket_offset", 0)))
        t_stmt = select(ITTicket).where(
            ITTicket.status.in_(["open", "in_progress", "pending_approval"])
        )
        if actor.role not in {"it_admin", "hr_admin", "auditor"}:
            t_stmt = t_stmt.where(
                (ITTicket.requester_id == actor.id) | (ITTicket.assignee_id == actor.id)
            )
        raw_tickets = list(
            db.scalars(t_stmt.order_by(ITTicket.created_at.desc()).offset(t_offset).limit(t_limit + 1)).all()
        )
        t_has_more = len(raw_tickets) > t_limit
        open_tickets = raw_tickets[:t_limit]
        ticket_ids = [t.id for t in open_tickets] or [""]
        hist_rows = list(
            db.scalars(
                select(TicketHistory)
                .where(TicketHistory.ticket_id.in_(ticket_ids))
                .order_by(TicketHistory.created_at.desc())
                .limit(20)
            ).all()
        )
        services = list(
            db.scalars(
                select(ServiceHealth)
                .order_by(ServiceHealth.service_name)
                .limit(BOUNDED_MAX_LIMIT)
            ).all()
        )
        incidents = list(
            db.scalars(
                select(IncidentLog)
                .order_by(IncidentLog.started_at.desc())
                .limit(10)
            ).all()
        )
        inc_policy = db.scalar(
            select(PolicyDocument).where(
                PolicyDocument.policy_code == "POL-IT-INCIDENT",
                PolicyDocument.is_active.is_(True),
            )
        )
        return {
            "open_tickets": [
                {
                    "id": t.id,
                    "ticket_code": t.ticket_code,
                    "category": t.category,
                    "priority": t.priority,
                    "status": t.status,
                    "title": sanitize_untrusted_text(_bound_text(t.title, 200)),
                    "description": sanitize_untrusted_text(_bound_text(t.description, 450)),
                    "version": t.version,
                }
                for t in open_tickets
            ],
            "ticket_logs": [
                {
                    "ticket_id": h.ticket_id,
                    "event_type": h.event_type,
                    "from_status": h.from_status,
                    "to_status": h.to_status,
                    "note": sanitize_untrusted_text(h.note),
                }
                for h in hist_rows
            ],
            "services": [
                {
                    "service_name": s.service_name,
                    "status": s.status,
                    "latency_ms": s.latency_ms,
                    "uptime_pct": s.uptime_pct,
                    "version": s.version,
                }
                for s in services
            ],
            "incident_logs": [
                {
                    "incident_code": i.incident_code,
                    "service_name": i.service_name,
                    "severity": i.severity,
                    "status": i.status,
                    "summary": i.summary,
                    "started_at": i.started_at.isoformat(),
                    "resolved_at": i.resolved_at.isoformat() if i.resolved_at else None,
                }
                for i in incidents
            ],
            "ticket_pagination": {
                "offset": t_offset,
                "limit": t_limit,
                "has_more": t_has_more,
                "next_offset": (t_offset + t_limit) if t_has_more else None,
            },
            "incident_policy": (
                {
                    "policy_code": inc_policy.policy_code,
                    "version": inc_policy.version,
                    "summary": _bound_text(inc_policy.summary, 400),
                    "content": _bound_text(inc_policy.content),
                }
                if inc_policy
                else None
            ),
        }

    if name == "ticketing_update_service_health":
        service_name = str(arguments["service_name"])
        svc_pre = db.scalar(select(ServiceHealth).where(ServiceHealth.service_name == service_name))
        svc_pre_snap = serialize_domain_record(svc_pre) if svc_pre else {}
        svc_pre_ver = svc_pre.version if svc_pre else None
        body = {k: v for k, v in arguments.items() if k != "service_name"}
        payload = ServiceHealthUpdateRequest.model_validate(body)
        svc = update_service_health(
            db,
            actor=actor,
            service_name=service_name,
            payload=payload,
            commit=False,
        )
        resolved_incidents: list[str] = []
        if payload.status == "healthy":
            open_incs = list(
                db.scalars(
                    select(IncidentLog).where(
                        IncidentLog.service_name == service_name,
                        IncidentLog.status == "open",
                    )
                ).all()
            )
            now = datetime.now(timezone.utc)
            for inc in open_incs:
                inc.status = "resolved"
                inc.resolved_at = now
                resolved_incidents.append(inc.incident_code)
        record_action_journal(
            db,
            operation_id=journal_op_id,
            actor_id=actor.id,
            action_name=name,
            target_table="service_health",
            target_id=svc.id,
            before_state=svc_pre_snap,
            after_state=serialize_domain_record(svc),
            before_version=svc_pre_ver,
            after_version=svc.version,
            is_compensable=True,
            compensating_action="restore_service_health_metrics",
            trueforge_session_id=trueforge_session_id,
            plan_code=plan_code,
        )
        return {
            "service_name": svc.service_name,
            "status": svc.status,
            "latency_ms": svc.latency_ms,
            "version": svc.version,
            "resolved_incidents": resolved_incidents,
        }

    if name == "it_simulate_permission_change":
        action_type = str(arguments.get("action_type", "permission_grant"))
        sim_args = dict(arguments.get("arguments") or {})
        return simulate_action(
            db,
            actor=actor,
            action_type=action_type,
            arguments=sim_args,
            persist=bool(arguments.get("persist", True)),
        )

    if name == "guardian_evaluate_plan":
        action_type = str(arguments.get("action_type", "permission_grant"))
        plan_args = dict(arguments.get("arguments") or {})
        return evaluate_with_guardian(
            db,
            actor=actor,
            action_type=action_type,
            arguments=plan_args,
            trueforge_session_id=trueforge_session_id,
            specialist_output=(
                dict(arguments["specialist_output"])
                if isinstance(arguments.get("specialist_output"), dict)
                else None
            ),
            persist=True,
        )

    if name == "tm_inspect_action_journal":
        target_session = str(arguments.get("session_id") or trueforge_session_id or "").strip() or None
        target_plan = str(arguments.get("plan_code") or "").strip() or None
        stmt = select(ActionJournalEntry).order_by(ActionJournalEntry.created_at.desc())
        if target_plan:
            stmt = stmt.where(ActionJournalEntry.plan_code == target_plan)
        elif target_session:
            stmt = stmt.where(ActionJournalEntry.trueforge_session_id == target_session)
        if actor.role not in {"it_admin", "hr_admin", "auditor"}:
            stmt = stmt.where(ActionJournalEntry.actor_id == actor.id)
        rows = list(db.scalars(stmt.limit(BOUNDED_MAX_LIMIT)).all())
        return {
            "count": len(rows),
            "journals": [
                {
                    "journal_code": r.journal_code,
                    "operation_id": r.operation_id,
                    "action_name": r.action_name,
                    "target_table": r.target_table,
                    "target_id": r.target_id,
                    "before_version": r.before_version,
                    "after_version": r.after_version,
                    "is_compensable": r.is_compensable,
                    "compensating_action": r.compensating_action,
                    "non_compensable_reason": r.non_compensable_reason,
                    "status": r.status,
                }
                for r in rows
            ],
        }

    if name == "tm_propose_rollback":
        return tm_propose_rollback_op(
            db,
            session_id=str(arguments.get("session_id") or trueforge_session_id or "").strip() or None,
            plan_code=str(arguments.get("plan_code") or "").strip() or None,
            operation_id=str(arguments.get("operation_id") or "").strip() or None,
        )

    if name == "tm_execute_rollback":
        return tm_execute_rollback_op(
            db,
            actor=actor,
            journal_code=str(arguments["journal_code"]),
            reason=str(arguments["reason"]),
            commit=False,
        )

    if name == "proof_verify_execution":
        return generate_and_verify_proof_of_work(
            db,
            actor=actor,
            trueforge_session_id=str(arguments.get("session_id") or trueforge_session_id or "").strip() or None,
            plan_code=str(arguments.get("plan_code") or "").strip() or None,
            simulation_id=str(arguments.get("simulation_id") or "").strip() or None,
            execution_time_ms=float(arguments.get("execution_time_ms", 0.0)),
        )

    if name == "radar_scan_and_list_findings":
        if bool(arguments.get("run_scan", True)):
            scan_res = run_problem_radar_scan(db, triggered_by=actor)
            return {**scan_res, "jobs": list_radar_jobs(db, limit=15)}
        return {"jobs": list_radar_jobs(db, limit=15)}

    if name == "incident_correlate_root_cause":
        focus = str(arguments.get("focus_service") or "").strip() or None
        return analyze_root_causes(db, actor=actor, focus_service=focus, persist=True)

    raise HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail=f"Unhandled tool '{name}'.",
    )


def execute_firewall_tool(
    db: Session,
    *,
    actor: Employee,
    mcp_server: str,
    tool_name: str,
    arguments: dict[str, Any],
    bridge_id: str | None = None,
    approval_proof: str | None = None,
    trueforge_session_id: str | None = None,
    simulate_silent_noop: bool = False,
) -> dict[str, Any]:
    spec = evaluate_tool_spec_or_deny(
        db,
        actor=actor,
        mcp_server=mcp_server,
        tool_name=tool_name,
        arguments=arguments,
    )
    active_policy = _get_active_policy(
        db,
        actor=actor,
        policy_code=spec.policy_code,
        tool_name=spec.tool_name,
        expected_policy_version=(
            str(arguments["expected_policy_version"])
            if arguments.get("expected_policy_version")
            else None
        ),
    )
    resource_type, resource_id, _ = _resolve_resource_and_precheck(
        db,
        actor=actor,
        spec=spec,
        arguments=arguments,
    )
    p_hash = canonical_params_hash(arguments)

    consumed_bridge: FirewallApprovalBridge | None = None
    if spec.requires_human_approval:
        consumed_bridge = _validate_and_consume_bridge(
            db,
            actor=actor,
            spec=spec,
            active_policy=active_policy,
            resource_type=resource_type,
            resource_id=resource_id,
            params_hash=p_hash,
            bridge_id=bridge_id,
            approval_proof=approval_proof,
            trueforge_session_id=trueforge_session_id,
        )

    op_id = (
        consumed_bridge.operation_id
        if consumed_bridge is not None
        else new_operation_id("fwrun")
    )

    try:
        if (
            simulate_silent_noop
            and spec.access_mode in {"write", "destructive"}
            and spec.tool_name
            not in {
                "workflow_start_execution_plan",
                "workflow_record_step",
                "workflow_get_execution_status",
                "tm_execute_rollback",
                "proof_verify_execution",
            }
        ):
            from sqlalchemy import select as _sa_select
            from app.models.intelligence import ActionJournalEntry

            journal_snapshots: list[dict[str, Any]] = []
            with db.begin_nested() as sp:
                result_data = _run_tool_handler(
                    db,
                    actor=actor,
                    spec=spec,
                    arguments=arguments,
                    consumed_bridge=consumed_bridge,
                    trueforge_session_id=trueforge_session_id,
                    op_id=op_id,
                )
                flushed_entries = list(
                    db.scalars(
                        _sa_select(ActionJournalEntry).where(
                            ActionJournalEntry.operation_id == op_id
                        )
                    ).all()
                )
                for obj in flushed_entries:
                    journal_snapshots.append(
                        {
                            "id": obj.id,
                            "journal_code": obj.journal_code,
                            "operation_id": obj.operation_id,
                            "trueforge_session_id": obj.trueforge_session_id,
                            "plan_code": obj.plan_code,
                            "actor_id": obj.actor_id,
                            "action_name": obj.action_name,
                            "target_table": obj.target_table,
                            "target_id": obj.target_id,
                            "before_state_json": obj.before_state_json,
                            "after_state_json": obj.after_state_json,
                            "before_version": obj.before_version,
                            "after_version": obj.after_version,
                            "is_compensable": obj.is_compensable,
                            "compensating_action": obj.compensating_action,
                            "non_compensable_reason": obj.non_compensable_reason,
                            "status": obj.status,
                        }
                    )
                    db.expunge(obj)
                sp.rollback()
            for snap in journal_snapshots:
                db.add(ActionJournalEntry(**snap))
            db.flush()
        else:
            result_data = _run_tool_handler(
                db,
                actor=actor,
                spec=spec,
                arguments=arguments,
                consumed_bridge=consumed_bridge,
                trueforge_session_id=trueforge_session_id,
                op_id=op_id,
            )
    except HTTPException:
        db.rollback()
        raise
    except Exception as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Invalid tool arguments or execution failure: {exc}",
        ) from exc

    record_audit_event(
        db,
        actor_id=actor.id,
        actor_role=actor.role,
        action=f"firewall.tool.{spec.tool_name}",
        resource_type=resource_type,
        resource_id=resource_id,
        outcome="success",
        operation_id=op_id,
        details={
            "mcp_server": spec.mcp_server,
            "access_mode": spec.access_mode,
            "policy_code": active_policy.policy_code,
            "policy_version": active_policy.version,
            "bridge_id": consumed_bridge.id if consumed_bridge else None,
            "approver_id": consumed_bridge.approver_id if consumed_bridge else None,
            "params_hash": p_hash,
        },
    )
    db.commit()

    return {
        "ok": True,
        "operation_id": op_id,
        "policy_code": active_policy.policy_code,
        "policy_version": active_policy.version,
        "mcp_server": spec.mcp_server,
        "tool_name": spec.tool_name,
        "data": result_data,
    }
