export type UserRole = 'employee' | 'manager' | 'hr_admin' | 'it_admin' | 'auditor';

export interface EnvironmentInfo {
  app_env: string;
  demo_controls_enabled: boolean;
  company: string;
}

export interface Employee {
  id: string;
  employee_code: string;
  email: string;
  full_name: string;
  role: UserRole;
  status: string;
  title: string;
  department_id: string;
  manager_id: string | null;
  location: string;
  joined_at: string;
}

export interface LoginResponse {
  access_token: string;
  token_type: string;
  expires_in_minutes: number;
  user: Employee;
}

export interface PermissionGrant {
  id: string;
  operation_id: string;
  employee_id: string;
  resource_type: string;
  resource_id: string;
  permission_level: string;
  is_temporary: boolean;
  expires_at: string | null;
  status: string;
  justification: string;
  granted_by_id: string | null;
  version: number;
  created_at: string;
}

export interface LeaveBalance {
  id: string;
  employee_id: string;
  leave_type: string;
  year: number;
  entitled_days: number;
  used_days: number;
  pending_days: number;
  remaining_days: number;
  version: number;
}

export interface LeaveRequest {
  id: string;
  operation_id: string;
  employee_id: string;
  leave_type: string;
  start_date: string;
  end_date: string;
  days_requested: number;
  reason: string;
  status: string;
  reviewer_id: string | null;
  reviewed_at: string | null;
  version: number;
  created_at: string;
}

export interface Ticket {
  id: string;
  ticket_code: string;
  operation_id: string;
  requester_id: string;
  assignee_id: string | NoneOrString;
  category: string;
  priority: string;
  status: string;
  title: string;
  description: string;
  version: number;
  created_at: string;
  updated_at: string;
}

type NoneOrString = string | null;

export interface TicketHistory {
  id: string;
  ticket_id: string;
  actor_id: string;
  event_type: string;
  from_status: string | null;
  to_status: string;
  note: string;
  created_at: string;
}

export interface ApprovalRequest {
  id: string;
  operation_id: string;
  target_type: string;
  target_id: string;
  requester_id: string;
  required_role: string;
  status: string;
  approver_id: string | null;
  decision_reason: string | null;
  decided_at: string | null;
  version: number;
  created_at: string;
}

export interface FirewallBridge {
  id: string;
  operation_id: string;
  trueforge_session_id: string;
  trueforge_turn_id: string;
  trueforge_thread_id: string;
  trueforge_tool_call_id: string;
  requester_id: string;
  mcp_server: string;
  tool_name: string;
  resource_type: string;
  resource_id: string;
  params_hash: string;
  policy_code: string;
  policy_version: string;
  required_role: string;
  status: string;
  approver_id: string | null;
  decision_reason: string | null;
  expires_at: string;
  decided_at: string | null;
  consumed_at: string | null;
  version: number;
  created_at: string;
}

export interface PolicyDocument {
  id: string;
  policy_code: string;
  title: string;
  category: string;
  version: string;
  effective_date: string;
  is_active: boolean;
  summary: string;
  content: string;
}

export interface RepoWorkspace {
  id: string;
  slug: string;
  name: string;
  visibility: string;
  default_branch: string;
  description: string;
}

export interface SlackChannel {
  id: string;
  workspace_name: string;
  channel_name: string;
  is_private: boolean;
  topic: string;
}

export interface InternalDashboard {
  id: string;
  slug: string;
  name: string;
  category: string;
  sensitivity: string;
}

export interface ServiceHealth {
  id: string;
  service_name: string;
  category: string;
  status: string;
  latency_ms: number;
  uptime_pct: number;
  owner_team: string;
  checked_at: string;
  version: number;
}

export interface IncidentLog {
  id: string;
  incident_code: string;
  service_name: string;
  severity: string;
  status: string;
  summary: string;
  started_at: string;
  resolved_at: string | null;
}

export interface ShadowSimulation {
  simulation_id: string;
  plan_hash: string;
  action_type: string;
  target_resource: string;
  risk_level?: string;
  privilege_escalation_risk?: string;
  risk_score: number;
  risk_factors?: string[];
  before_access?: Record<string, unknown>;
  after_access?: Record<string, unknown>;
  affected_resources?: Array<Record<string, unknown>>;
  policy_code?: string;
  policy_version?: string;
  policy_violations: Array<{ policy_code?: string; reason: string; severity?: string }>;
  safer_alternatives: Array<Record<string, unknown>>;
  eligible_if_approved?: boolean;
  created_at?: string;
}

export interface GuardianReview {
  review_code: string;
  trueforge_session_id: string | null;
  trueforge_agent_name: string;
  simulation_id: string;
  plan_hash?: string;
  recommendation: string;
  confidence: number;
  reasons: string[];
  policy_citations: Array<{ policy_code: string; version: string; summary: string }>;
  suggested_modifications?: Array<Record<string, unknown>>;
  missing_information: string[];
  advisory_only: boolean;
  deterministic_firewall_required?: boolean;
  simulation?: ShadowSimulation;
  created_at?: string;
}

export interface ActionJournal {
  journal_code: string;
  operation_id: string;
  trueforge_session_id: string | null;
  plan_code: string | null;
  action_name: string;
  target_table: string;
  target_id: string;
  before_state: Record<string, unknown>;
  after_state: Record<string, unknown>;
  before_version: number | null;
  after_version: number | null;
  is_compensable: boolean;
  compensating_action: string | null;
  non_compensable_reason: string | null;
  status: string;
  created_at: string;
}

export interface RollbackProposal {
  session_id: string | null;
  plan_code: string | null;
  operation_id: string | null;
  total_journal_entries: number;
  compensable_actions: Array<Record<string, unknown>>;
  non_compensable_actions: Array<Record<string, unknown>>;
  concurrent_conflicts: Array<Record<string, unknown>>;
  requires_human_approval: boolean;
}

export interface RadarJob {
  id: string;
  job_code: string;
  category: string;
  severity: string;
  dedup_fingerprint: string;
  subject_type: string;
  subject_id: string;
  title: string;
  summary: string;
  recommended_workflow: string;
  evidence: Record<string, unknown>;
  detection_count: number;
  status: string;
  queued_trueforge_session_id: string | null;
  first_detected_at: string;
  last_detected_at: string;
}

export interface RootCauseReport {
  analysis_code: string;
  policy_code?: string;
  policy_version?: string;
  auto_close_or_merge_allowed?: boolean;
  error_signatures: string[];
  open_ticket_count?: number;
  confirmed_causes: Array<Record<string, unknown>>;
  hypotheses: Array<Record<string, unknown>>;
  uncorrelated_tickets?: Array<Record<string, unknown>>;
  recommended_plan: Array<Record<string, unknown>>;
  created_at?: string;
}

export interface ProofReceipt {
  receipt_code: string;
  request_id: string | null;
  trueforge_session_id: string | null;
  policy_code: string;
  policy_version: string;
  simulation_id: string | null;
  verification_result: string;
  before_state: Record<string, unknown>;
  after_state: Record<string, unknown>;
  human_approval_evidence: Array<Record<string, unknown>>;
  operation_ids: string[];
  errors: string[];
  unresolved_actions: Array<Record<string, unknown>>;
  execution_time_ms: number;
  receipt_hash: string;
  created_at: string;
}

export interface WorkflowPlan {
  plan_code: string;
  title: string;
  trueforge_session_id: string;
  agent_name: string;
  goal: string;
  status: string;
  workflow_type: string | null;
  workflow_state: string;
  current_step: number;
  total_steps: number;
  step_statuses: Record<string, string>;
  specialists_used: string[];
  receipts: Array<{
    operation_id: string;
    action_name: string;
    target_resource: string;
    status: string;
    created_at: string;
  }>;
  updated_at: string;
}

export interface AuditEvent {
  id: string;
  correlation_id: string;
  operation_id: string | null;
  actor_id: string | null;
  actor_role: string;
  action: string;
  resource_type: string;
  resource_id: string;
  outcome: string;
  details_json: string;
  created_at: string;
}

export interface GatewayCapabilitySummary {
  trueforge_reachable: boolean;
  auth_mode: string;
  capabilities: {
    sandbox: { enabled: boolean };
    skill: { enabled: boolean; reason?: string };
    webSearch?: { enabled: boolean; reason?: string };
    auto?: { status: string };
  };
  mcp_servers: Array<{ name: string; auth_status?: string }>;
  context_engineering: {
    compaction_enabled: boolean;
    compaction_trigger_tokens: number;
    large_tool_response_enabled: boolean;
    deferred_mcp_servers: string[];
    preloaded_tools_count: number;
    total_enabled_tools_count: number;
  };
  memory_provider: {
    status: string;
    reason?: string;
  };
  sandbox_provider: {
    status: string;
    host_platform: string;
    reason?: string;
  };
  skills: {
    enabled: boolean;
    reason?: string;
  };
}

export interface GatewaySession {
  id: string;
  title?: string;
  metadata?: Record<string, unknown>;
  createdAt?: string;
  updatedAt?: string;
}

export interface GatewayStreamEvent {
  eventType: string;
  id?: string;
  data: Record<string, unknown>;
  receivedAt: string;
}

export interface EvaluationMetricsSummary {
  intent_classification_accuracy: number | null;
  workflow_completion_rate: number | null;
  policy_decision_correctness: number | null;
  authorization_enforcement_rate: number | null;
  tool_selection_correctness: number | null;
  post_action_verification_correctness: number | null;
  false_completion_claims_count: number;
  failure_recovery_success_rate: number | null;
  duplicate_side_effects_total: number;
  latency_ms_mean: number | null;
  latency_ms_p50: number | null;
  latency_ms_p95: number | null;
  active_execution_ms_mean: number | null;
  hitl_wait_ms_mean: number | null;
}

export interface CategoryBenchmark {
  category: string;
  total: number;
  passed: number;
  failed: number;
  blocked: number;
  skipped: number;
}

export interface StochasticBenchmark {
  scenario_id: string;
  repeats: number;
  passed: number;
  failed: number;
  blocked: number;
  consistency_rate: number | null;
  model_version: string | null;
}

export interface EvaluationBenchmarkReport {
  report_version: string | null;
  generated_at: string;
  dataset_counts: Record<string, number>;
  split_counts: Record<string, number>;
  execution_counts: Record<string, number>;
  model_versions_observed: string[];
  metrics_overall: EvaluationMetricsSummary;
  metrics_by_split: Record<string, EvaluationMetricsSummary>;
  category_breakdown: CategoryBenchmark[];
  stochastic_runs: StochasticBenchmark[];
  chaos_checks: Array<{ check?: string; status?: string; detail?: string } & Record<string, unknown>>;
  limitations: string[];
  results_count: number;
}

export interface LatestEvaluationResponse {
  available: boolean;
  report: EvaluationBenchmarkReport | null;
  reason: string | null;
}
