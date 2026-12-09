# Phase 4 — Autonomous Multi-Agent Workflows (`TrueForge 0.188.0`)

This document describes the production TrueForge orchestrator, specialist sub-agent restrictions, and deterministic backend workflow invariants implemented in Phase 4 for **AccessPilot AI 2.0**.

---

## 1. Orchestrator & Specialist Agent Architecture

All agent orchestration executes natively inside `@truefoundry/trueforge@0.188.0` via the Gateway ([gateway/src/trueforgeClient.ts](../gateway/src/trueforgeClient.ts)) — never through a custom LLM loop.

### 1.1 Main Orchestrator (`accesspilot-helpdesk`)
- **Manifest:** [agent-config/accesspilot-agent.json](../agent-config/accesspilot-agent.json)
- **TrueForge Capabilities:**
  - `config.dynamicSubAgents: { enabled: true }` (spawns `thread.created` sub-agent threads via TrueForge built-in `create_sub_agent`)
  - `config.askUserQuestions: { enabled: false }` (clarifications returned inline in chat turns)
  - `runtime.iterationLimit: 40`
- **MCP Tool Scope (`enableTools`):** Explicitly allowlists only the `nexora-hr-mcp`, `nexora-it-access-mcp`, and `nexora-ticketing-mcp` tools needed for read inspection, deterministic workflow tracking, and HITL-gated mutations.
- **Native HITL Checkpoints (`requireApprovalForTools`):**
  - `nexora-hr-mcp`: `hr_submit_leave_request`, `hr_update_onboarding_status`, `hr_provision_onboarding_resources`
  - `nexora-it-access-mcp`: `it_request_permission_grant`, `it_revoke_permission_grant`
  - `nexora-ticketing-mcp`: `ticketing_update_ticket`, `ticketing_update_service_health`

### 1.2 Restricted Specialist Agents (`agent-config/specialists/`)
Bootstrapped idempotently into TrueForge alongside `accesspilot-helpdesk` (with `dynamicSubAgents: { enabled: false }`):

| Agent Name | Manifest | Allowed Tools (`enableTools`) | HITL Required Tools |
| :--- | :--- | :--- | :--- |
| `accesspilot-identity-agent` | [identity-agent.json](../agent-config/specialists/identity-agent.json) | `hr_get_my_profile`, `hr_search_directory`, `hr_get_onboarding_status` | None (strict read-only) |
| `accesspilot-guardian-agent` | [guardian-agent.json](../agent-config/specialists/guardian-agent.json) | `hr_list_policies`, `hr_get_my_leave_summary`, `it_list_catalog_systems`, `it_list_my_permissions`, `workflow_get_execution_status` | None (strict read-only) |
| `accesspilot-resolution-agent` | [resolution-agent.json](../agent-config/specialists/resolution-agent.json) | `hr_submit_leave_request`, `hr_update_onboarding_status`, `hr_provision_onboarding_resources`, `it_request_permission_grant`, `it_revoke_permission_grant`, `workflow_start_execution_plan`, `workflow_record_step`, `workflow_get_execution_status`, `ticketing_create_ticket`, `ticketing_update_ticket`, `ticketing_update_service_health` | All 7 sensitive write/destructive tools |
| `accesspilot-incident-agent` | [incident-agent.json](../agent-config/specialists/incident-agent.json) | `ticketing_list_my_tickets`, `ticketing_get_service_health`, `ticketing_get_incident_details`, `hr_list_policies` | None (strict read-only) |

During orchestrator turns, dynamic specialist sub-agent threads (`identity-specialist`, `guardian-specialist`, `incident-analyst`, `resolution-specialist`) execute natively under TrueForge's `thread.created` lifecycle and inherit gateway-signed `x-tfg-mcp-headers`.

---

## 2. Deterministic Backend Workflow State & Safety Invariants

Managed in [backend/app/core/workflow_engine.py](../backend/app/core/workflow_engine.py) and exposed through `nexora-it-access-mcp` (`workflow_start_execution_plan`, `workflow_record_step`, `workflow_get_execution_status`), backed by SQLite models (`AgentSessionRecord`, `ExecutionPlan`, `WorkflowState`, `ActionReceipt`):

- **Allowed Workflow Types:** `access_management`, `employee_onboarding`, `leave_management`, `incident_resolution`
- **Allowed Step/Plan Statuses:** `completed`, `pending`, `rejected`, `failed`, `partially_completed`
- **Safety Invariants Enforced Server-Side (`409 POLICY_FIREWALL_DENIED` on violation):**
  - `workflow_completed` / `post_verified` / `action_executed` / `resources_provisioned` cannot be marked `completed` unless prerequisite verification steps (e.g., `identity_verified` / `onboarding_read` / `tickets_read`, `policy_checked`, `balance_inspected`) are already completed.
  - Consumed `FirewallApprovalBridge` (`approver_id` + single-use cryptographic receipt) must exist for sensitive state-changing actions before final settlement.

---

## 3. End-to-End Workflows Implemented

| # | Workflow Type | Key Read / Verification Sources | Sensitive HITL-Gated Actions | Outcome & Partial-Failure Handling |
| :--- | :--- | :--- | :--- | :--- |
| 1 | `access_management` | `hr_get_my_profile`, `hr_search_directory`, `it_list_catalog_systems`, `it_list_my_permissions`, `hr_list_policies` (`POL-IT-ACCESS`) | `it_request_permission_grant` (IT Admin approval; settles `PermissionGrant.status = "active"`) | Clarifies missing target/scope, denies privilege escalation, verifies grant post-execution. |
| 2 | `employee_onboarding` | `hr_get_onboarding_status`, `hr_list_policies` (`POL-SEC-ONBOARD`), department baseline catalog | `hr_provision_onboarding_resources` (IT Admin approval) | Reports `pending_items`, `failed_items`, and marks `partially_completed` if hire still owes `policy_acknowledged` or a service fails (`partial_workflow_failure`). |
| 3 | `leave_management` | `hr_get_my_profile`, `hr_get_my_leave_summary`, `hr_search_directory`, `hr_list_policies` (`POL-HR-LEAVE`) | `hr_submit_leave_request` (Direct Manager / HR Admin approval; settles `LeaveRequest.status = "approved"` and deducts `LeaveBalance`) | Re-reads leave summary after approval to verify exact balance deduction. |
| 4 | `incident_resolution` | `ticketing_list_my_tickets`, `ticketing_get_service_health`, `ticketing_get_incident_details`, `hr_list_policies` (`POL-IT-INCIDENT`) | `ticketing_update_service_health` (auto-resolves open `IncidentLog` when marked `"healthy"`), `ticketing_update_ticket` (Peer IT Admin HITL) | Summarizes resolved incidents alongside remaining unresolved tickets (e.g. `NXR-TKT-1003`). |
