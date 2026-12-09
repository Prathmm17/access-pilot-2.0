"""Strict Pydantic v2 request and response schemas for Nexora Technologies."""

from datetime import date, datetime
from typing import Any, Literal
from pydantic import BaseModel, ConfigDict, Field


class StrictRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")


class OrmResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# --- Auth ---
class LoginRequest(StrictRequest):
    email: str = Field(min_length=5, max_length=180)
    password: str = Field(min_length=6, max_length=128)


class EmployeePublicOut(OrmResponse):
    id: str
    employee_code: str
    email: str
    full_name: str
    role: str
    status: str
    title: str
    department_id: str
    manager_id: str | None
    location: str
    joined_at: date


class LoginResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_in_minutes: int
    user: EmployeePublicOut


class EmployeeDetailOut(EmployeePublicOut):
    version: int
    projects: list[dict[str, Any]] = Field(default_factory=list)


class OnboardingOut(OrmResponse):
    id: str
    employee_id: str
    mentor_id: str | None
    status: str
    laptop_provisioned: bool
    accounts_provisioned: bool
    policy_acknowledged: bool
    checklist_json: str
    target_date: date
    version: int
    updated_at: datetime


class OnboardingUpdateRequest(StrictRequest):
    status: Literal["not_started", "in_progress", "completed"] | None = None
    laptop_provisioned: bool | None = None
    accounts_provisioned: bool | None = None
    policy_acknowledged: bool | None = None
    expected_version: int = Field(ge=1)


# --- Policies & Systems ---
class PolicyOut(OrmResponse):
    id: str
    policy_code: str
    title: str
    category: str
    version: str
    effective_date: date
    is_active: bool
    summary: str
    content: str


class RepoWorkspaceOut(OrmResponse):
    id: str
    slug: str
    name: str
    visibility: str
    default_branch: str
    owner_department_id: str
    description: str


class SlackChannelOut(OrmResponse):
    id: str
    workspace_name: str
    channel_name: str
    is_private: bool
    topic: str
    department_id: str


class InternalDashboardOut(OrmResponse):
    id: str
    slug: str
    name: str
    category: str
    sensitivity: str
    owner_department_id: str


# --- Permissions ---
class PermissionGrantOut(OrmResponse):
    id: str
    operation_id: str
    employee_id: str
    resource_type: str
    resource_id: str
    permission_level: str
    is_temporary: bool
    expires_at: datetime | None
    status: str
    justification: str
    granted_by_id: str | None
    version: int
    created_at: datetime


class PermissionRequestCreate(StrictRequest):
    resource_type: Literal["repo", "slack_channel", "dashboard", "role", "system"]
    resource_id: str = Field(min_length=2, max_length=120)
    permission_level: Literal["read", "write", "admin"] = "read"
    is_temporary: bool = False
    duration_hours: int | None = Field(default=None, ge=1, le=720)
    justification: str = Field(min_length=5, max_length=500)


class PermissionMutationResult(BaseModel):
    grant: PermissionGrantOut
    approval_request_id: str | None = None
    operation_id: str


# --- Leave ---
class LeaveBalanceOut(OrmResponse):
    id: str
    employee_id: str
    leave_type: str
    year: int
    entitled_days: float
    used_days: float
    pending_days: float
    remaining_days: float
    version: int


class LeaveRequestCreate(StrictRequest):
    leave_type: Literal["annual", "sick", "casual"]
    start_date: date
    end_date: date
    reason: str = Field(min_length=3, max_length=500)


class LeaveRequestOut(OrmResponse):
    id: str
    operation_id: str
    employee_id: str
    leave_type: str
    start_date: date
    end_date: date
    days_requested: float
    reason: str
    status: str
    reviewer_id: str | None
    reviewed_at: datetime | None
    version: int
    created_at: datetime


class LeaveRequestCreateResult(BaseModel):
    leave_request: LeaveRequestOut
    approval_request_id: str
    operation_id: str


# --- Tickets ---
class TicketCreate(StrictRequest):
    category: Literal[
        "access", "hardware", "vpn_network", "mfa_sso", "software", "hr_ops"
    ]
    priority: Literal["low", "medium", "high", "critical"] = "medium"
    title: str = Field(min_length=4, max_length=200)
    description: str = Field(min_length=5, max_length=2000)


class TicketUpdate(StrictRequest):
    status: Literal["open", "in_progress", "pending_approval", "resolved", "closed"] | None = None
    priority: Literal["low", "medium", "high", "critical"] | None = None
    assignee_id: str | None = None
    note: str = Field(min_length=2, max_length=500)
    expected_version: int = Field(ge=1)


class TicketOut(OrmResponse):
    id: str
    ticket_code: str
    operation_id: str
    requester_id: str
    assignee_id: str | None
    category: str
    priority: str
    status: str
    title: str
    description: str
    version: int
    created_at: datetime
    updated_at: datetime


class TicketHistoryOut(OrmResponse):
    id: str
    ticket_id: str
    actor_id: str
    event_type: str
    from_status: str | None
    to_status: str
    note: str
    created_at: datetime


# --- Approvals ---
class ApprovalOut(OrmResponse):
    id: str
    operation_id: str
    target_type: str
    target_id: str
    requester_id: str
    required_role: str
    status: str
    approver_id: str | None
    decision_reason: str | None
    decided_at: datetime | None
    version: int
    created_at: datetime


class ApprovalDecisionRequest(StrictRequest):
    decision: Literal["approved", "rejected"]
    reason: str = Field(min_length=3, max_length=500)
    expected_version: int = Field(ge=1)


# --- Service Health & Incidents ---
class ServiceHealthOut(OrmResponse):
    id: str
    service_name: str
    category: str
    status: str
    latency_ms: int
    uptime_pct: float
    owner_team: str
    checked_at: datetime
    version: int


class ServiceHealthUpdateRequest(StrictRequest):
    status: Literal["healthy", "degraded", "outage"]
    latency_ms: int = Field(ge=1, le=60000)
    expected_version: int = Field(ge=1)


class IncidentOut(OrmResponse):
    id: str
    incident_code: str
    service_name: str
    severity: str
    status: str
    summary: str
    started_at: datetime
    resolved_at: datetime | None


# --- Workflows & Audit ---
class WorkflowRunCreate(StrictRequest):
    trueforge_session_id: str = Field(min_length=3, max_length=128)
    agent_name: str = Field(min_length=2, max_length=80)
    title: str = Field(min_length=3, max_length=200)
    goal: str = Field(min_length=5, max_length=500)
    steps: list[str] = Field(min_length=2, max_length=12)


class AgentSessionOut(OrmResponse):
    id: str
    trueforge_session_id: str
    employee_id: str
    agent_name: str
    status: str
    title: str
    created_at: datetime
    updated_at: datetime


class ActionReceiptOut(OrmResponse):
    id: str
    operation_id: str
    session_record_id: str | None
    adapter_name: str
    action_name: str
    target_resource: str
    status: str
    payload_json: str
    result_json: str
    created_at: datetime


class WorkflowRunResult(BaseModel):
    session: AgentSessionOut
    plan_code: str
    workflow_state: str
    receipts: list[ActionReceiptOut]


class AuditEventOut(OrmResponse):
    id: str
    correlation_id: str
    operation_id: str | None
    actor_id: str | None
    actor_role: str
    action: str
    resource_type: str
    resource_id: str
    outcome: str
    details_json: str
    created_at: datetime


# --- Phase 3 Policy Firewall ---
class FirewallBridgeCreate(StrictRequest):
    trueforge_session_id: str = Field(min_length=3, max_length=128)
    trueforge_turn_id: str = Field(min_length=3, max_length=128)
    trueforge_thread_id: str = Field(min_length=3, max_length=128)
    trueforge_tool_call_id: str = Field(min_length=3, max_length=128)
    mcp_server: Literal[
        "nexora-hr-mcp",
        "nexora-it-access-mcp",
        "nexora-ticketing-mcp",
    ]
    tool_name: str = Field(min_length=3, max_length=80)
    arguments: dict[str, Any] = Field(default_factory=dict)
    ttl_seconds: int = Field(default=600, ge=60, le=3600)


class FirewallBridgeOut(OrmResponse):
    id: str
    operation_id: str
    trueforge_session_id: str
    trueforge_turn_id: str
    trueforge_thread_id: str
    trueforge_tool_call_id: str
    requester_id: str
    mcp_server: str
    tool_name: str
    resource_type: str
    resource_id: str
    params_hash: str
    policy_code: str
    policy_version: str
    required_role: str
    status: str
    approver_id: str | None
    decision_reason: str | None
    expires_at: datetime
    decided_at: datetime | None
    consumed_at: datetime | None
    version: int
    created_at: datetime


class FirewallBridgeDecisionRequest(StrictRequest):
    decision: Literal["approved", "rejected"]
    reason: str = Field(min_length=3, max_length=500)
    expected_version: int = Field(ge=1)


class FirewallBridgeDecisionResult(BaseModel):
    bridge: FirewallBridgeOut
    approval_proof_token: str | None = None


class FirewallToolExecuteRequest(StrictRequest):
    mcp_server: Literal[
        "nexora-hr-mcp",
        "nexora-it-access-mcp",
        "nexora-ticketing-mcp",
    ]
    tool_name: str = Field(min_length=3, max_length=80)
    arguments: dict[str, Any] = Field(default_factory=dict)


class FirewallToolExecuteResponse(BaseModel):
    ok: bool = True
    operation_id: str
    policy_code: str
    policy_version: str
    mcp_server: str
    tool_name: str
    data: dict[str, Any]
