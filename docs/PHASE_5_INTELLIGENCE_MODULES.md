# Phase 5 — AccessPilot Advanced Intelligence & Reliability Modules

This document details the seven production intelligence, resilience, and verification modules integrated directly into the **TrueForge 0.188.0** + **FastAPI Policy Firewall** architecture in Phase 5.

---

## 1. Module Overview

| # | Module | Backend Implementation | API Endpoints (`/api/v1/modules/...` / Gateway) | TrueForge MCP Tool(s) & Agent Scope |
| :--- | :--- | :--- | :--- | :--- |
| 1 | **Shadow Execution Engine** | [shadow_engine.py](../backend/app/core/shadow_engine.py) | `POST /shadow/simulate`, `GET /shadow/simulations` | `it_simulate_permission_change` (`accesspilot-helpdesk`, `accesspilot-guardian-agent`) |
| 2 | **AI Guardian** | [guardian_advisor.py](../backend/app/core/guardian_advisor.py) | `POST /guardian/review`, `GET /guardian/reviews`, `POST /api/gateway/guardian/review` | `guardian_evaluate_plan` (`accesspilot-guardian-agent`, `accesspilot-helpdesk`) |
| 3 | **Time Machine** | [time_machine.py](../backend/app/core/time_machine.py) | `GET /time-machine/journals`, `POST /time-machine/propose-rollback`, `POST /time-machine/rollback` | `tm_inspect_action_journal`, `tm_propose_rollback`, HITL-gated `tm_execute_rollback` (`accesspilot-resolution-agent`, `accesspilot-helpdesk`) |
| 4 | **Problem Radar** | [problem_radar.py](../backend/app/core/problem_radar.py) + lifespan loop in [main.py](../backend/app/main.py) | `POST /radar/scan`, `GET /radar/jobs`, `POST /radar/jobs/{job_code}/dispatch`, `POST /api/gateway/radar/jobs/{jobCode}/dispatch` | `radar_scan_and_list_findings` (`accesspilot-incident-agent`, `accesspilot-helpdesk`) |
| 5 | **RootCause Intelligence** | [root_cause.py](../backend/app/core/root_cause.py) | `POST /root-cause/analyze`, `GET /root-cause/reports` | `incident_correlate_root_cause` (`accesspilot-incident-agent`, `accesspilot-helpdesk`) |
| 6 | **Policy Firewall Hardening** | [policy_firewall.py](../backend/app/core/policy_firewall.py) | `POST /api/v1/firewall/tools/execute`, `POST /api/v1/firewall/bridges` | Enforced deterministically on every MCP tool invocation across all 3 domain MCP servers |
| 7 | **Proof of Work** | [proof_of_work.py](../backend/app/core/proof_of_work.py) + [workflow_engine.py](../backend/app/core/workflow_engine.py) | `POST /proof/verify`, `GET /proof/receipts` | `proof_verify_execution` (`accesspilot-resolution-agent`, `accesspilot-helpdesk`) + automatic on `workflow_completed` |

---

## 2. Module Guarantees & Safety Boundaries

### 2.1 Shadow Execution Engine (`SIM-*`)
- Computes deterministic `before_access`, `after_access`, `affected_resources`, `privilege_escalation_risk` (`none`–`critical`), `risk_score` (`0..100`), `policy_violations`, `safer_alternatives`, `simulation_id`, and immutable SHA-256 `plan_hash`.
- Never modifies live domain tables (`PermissionGrant`, `LeaveRequest`, `LeaveBalance`, `OnboardingRecord`, `ServiceHealth`, `ITTicket`, `ApprovalRequest`). Concurrent identical calls are deduplicated cleanly via savepoint `IntegrityError` handling on `ShadowSimulation`.

### 2.2 AI Guardian (`GRD-*`)
- Invokes the real TrueForge `accesspilot-guardian-agent` specialist session via `/api/gateway/guardian/review` (or `guardian-specialist` inside orchestrator runs), combining Shadow Execution output, active policy citations, and missing-parameter detection into a structured recommendation (`approve` | `approve_with_modifications` | `clarify` | `deny`).
- Marked `advisory_only: true` and `deterministic_firewall_required: true`; cannot bypass Policy Firewall or HITL approvals.

### 2.3 Time Machine (`TMJ-*`)
- Automatically journals every executed write tool in `action_journal_entries` with actual DB `before_state` / `after_state`, `before_version` / `after_version`, and `is_compensable` classification.
- `propose_rollback` identifies compensable actions, detects concurrent `version` modifications (`concurrent_conflicts`), and explicitly reports non-compensable operations (`ticketing_create_ticket`).
- `tm_execute_rollback` requires `it_admin`/`hr_admin` RBAC + TrueForge HITL approval, aborts with `HTTP 409` on concurrent version drift (`rollback_blocked`), and independently re-reads the live DB to verify restored state.

### 2.4 Problem Radar (`RAD-*`)
- Runs on startup/interval via FastAPI lifespan (`ENABLE_PROBLEM_RADAR_SCHEDULER`, disabled in `test` env) and on demand via `POST /api/v1/modules/radar/scan`.
- Detects: `expiring_permission` (`<= 72h`), `inactive_employee_access` (`status != "active"` holding active grant), `upcoming_onboarding` (`<= 21d` incomplete checklist), and `repeated_it_complaints` (ticket cluster + degraded services).
- Deduplicates alerts via SHA-256 `dedup_fingerprint` and never bypasses TrueForge HITL when dispatching jobs.

### 2.5 RootCause Intelligence (`RCA-*`)
- Correlates tickets, `TicketHistory` timestamps, `ServiceHealth` telemetry, `IncidentLog`s, and extracted error signatures (`tls_handshake_pool_exhaustion`, `sso_mfa_token_latency`, `ide_license_seat_pool`, `workstation_provisioning_queue`).
- Strictly separates `confirmed_causes` (corroborated by active `IncidentLog` + non-healthy `ServiceHealth`) from ranked `hypotheses` (`auto_close_or_merge_allowed: false`).

### 2.6 Policy Firewall Hardening
- Recursive forbidden-key scanning across command inputs and nested payloads.
- Prompt-injection blocking (`HTTP 403` + `firewall.denied.prompt_injection.*` audit event) and `[UNTRUSTED_DOCUMENT_TEXT_DATA_ONLY]` / `[REDACTED_DIRECTIVE]` sanitization on untrusted ticket fields returned to agents.
- Stale-policy rejection (`expected_policy_version` mismatch or superseded `PolicyDocument` -> `HTTP 409`) and cross-user session/rollback scoping.

### 2.7 Proof of Work (`POW-*`)
- Persists tamper-evident SHA-256 `receipt_hash` bundles containing `request_id`, TrueForge session/turn/thread/tool-call references, authenticated requester, active `policy_code`/`version`, `simulation_id`, human approval evidence, `operation_ids`, `before_state`, live-verified `after_state`, `verification_result` (`verified`, `partial`, `mismatch`, `failed`, `rejected`), `errors`, `execution_time_ms`, and `unresolved_actions`.
- Always re-queries affected DB tables directly (`_verify_live_target`) and reports `"mismatch"` if DB state disagrees with reported success.
