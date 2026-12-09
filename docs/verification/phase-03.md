# Phase 3 Verification & Independent Security Audit Report — Custom MCP Servers & Policy Firewall

**Project:** AccessPilot AI 2.0 (Team CTRL FREAKS, Code Relay 5.0 — PS-02)  
**Date:** 2026-12-06  
**Verdict:** **PASS**

---

## 1. Architecture & Control Summary

1. **Three Logical Domain MCP Servers (`@modelcontextprotocol/sdk@1.32.2`, Stateless Streamable HTTP):**
   - `nexora-hr-mcp` (`http://127.0.0.1:8793/mcp`, 6 tools): `hr_get_my_profile`, `hr_search_directory`, `hr_get_my_leave_summary`, `hr_list_policies`, `hr_submit_leave_request`, `hr_update_onboarding_status`.
   - `nexora-it-access-mcp` (`http://127.0.0.1:8794/mcp`, 4 tools): `it_list_catalog_systems`, `it_list_my_permissions`, `it_request_permission_grant`, `it_revoke_permission_grant`.
   - `nexora-ticketing-mcp` (`http://127.0.0.1:8795/mcp`, 5 tools): `ticketing_list_my_tickets`, `ticketing_get_service_health`, `ticketing_create_ticket`, `ticketing_update_ticket`, `ticketing_update_service_health`.
   - Shared client (`mcp-servers/shared/firewallClient.ts`) enforces strict Zod input schemas, rejects LLM-injected authorization/identity keys, verifies per-session `x-acting-user-hmac` (`HMAC-SHA256`), bounds responses (`MAX_TOOL_OUTPUT_CHARS = 12000`), and returns structured `isError: true` MCP errors on failure.

2. **TrueForge Runtime Integration (`@truefoundry/trueforge@0.188.0`, `@truefoundry/trueforge-sdk@0.188.0`):**
   - `agent-config/accesspilot-agent.json` enables only the 15 Nexora tools across `nexora-hr-mcp`, `nexora-it-access-mcp`, and `nexora-ticketing-mcp` (`enableTools`) and configures explicit tool-name native `requireApprovalForTools` checkpoints on all 6 sensitive write/destructive tools (`hr_submit_leave_request`, `hr_update_onboarding_status`, `it_request_permission_grant`, `it_revoke_permission_grant`, `ticketing_update_ticket`, `ticketing_update_service_health`).
   - `gateway/src/server.ts` authenticates every caller via `/api/v1/auth/me`, enforces `owner_employee_id` session ownership, injects `x-tfg-mcp-headers`, registers `FirewallApprovalBridge` on `tool.approval_required` (auto-denying blocked ops in TrueForge), disables direct `user.tool_approval: allow` on `/events` (`403 APPROVAL_BRIDGE_REQUIRED`), and exchanges single-use human `approval_proof_token` via `/api/v1/firewall/bridges/{bridge_id}/arm` before calling `createTurnEvents`.

3. **Deterministic Backend Policy Firewall (`backend/app/core/policy_firewall.py`, `backend/app/api/routes/firewall.py`, Alembic `59451c139e23`):**
   - Default-deny `TOOL_POLICY_REGISTRY` rejecting unregistered tools/servers (`403`).
   - Rejects untrusted LLM arguments (`approved`, `is_approved`, `approval`, `approval_proof`, `approval_bridge_id`, `actor_id`, `requester_id`, `user_id`, `role`, `actor_role`, `bypass_policy`, `policy_override`).
   - Enforces RBAC, employee status (`offboarding` denied everywhere; `on_leave` denied on provisioning/write ops), resource ownership, least privilege (permanent `admin` grants denied for non-`it_admin`), and live `PolicyDocument` version checks (`POL-HR-LEAVE v3.0`, `POL-SEC-ONBOARD v1.4`, `POL-IT-ACCESS v2.1`, `POL-IT-INCIDENT v2.0`).
   - Binds `FirewallApprovalBridge` rows immutably to `(operation_id, requester_id, mcp_server, tool_name, resource_type, resource_id, params_hash, policy_code, policy_version, expires_at)`.
   - Human decision endpoint (`/api/v1/firewall/bridges/{bridge_id}/decision`) requires Bearer JWT via `get_human_jwt_employee` (rejecting service-token-only callers with `401`), blocks self-approval (`403`), enforces `approver.role == required_role` and direct manager scope, and records correlated `AuditEvent` entries.

---

## 2. Independent Integration & Security Audit Findings

### Defect Found & Fixed During Audit
- **Finding:** Unhandled Pydantic `ValidationError` in `backend/app/core/policy_firewall.py` (`_resolve_resource_and_precheck`) for `hr_submit_leave_request`, `hr_update_onboarding_status`, `ticketing_create_ticket`, `ticketing_update_ticket`, and `ticketing_update_service_health`, plus missing pre-bridge date ordering validation (`end_date < start_date`) and `it_revoke_permission_grant` reason length check.
- **Fix:** Added `_validate_args` uniform Pydantic validation returning HTTP `422` + `AuditEvent(action="firewall.denied.invalid_args.<tool>", outcome="denied")`, pre-bridge `end_date >= start_date` validation, and `len(reason) >= 5` check before any bridge creation.

---

## 3. Executed Test Suites & Security Verification Matrix

| Verification Check | Scope & Method | Observed Result |
| :--- | :--- | :--- |
| `powershell -ExecutionPolicy Bypass -File scripts/run-tests.ps1` | Clean git/env hygiene + `pytest` (`18/18`) + `4/4` MCP typechecks + `gateway` typecheck/build/`2/2` live tests | **PASS** (exit code `0`, `0` failed, `0` skipped) |
| Direct MCP `tools/list` (`8793`, `8794`, `8795`) | Verified JSON-RPC tool discovery & counts across all 3 servers | **PASS** (`6` + `4` + `5` = `15` tools) |
| Direct MCP `tools/call` across all 15 tools | Executed 8 read tools + `ticketing_create_ticket` (`fwrun-e7d55a220b5a4d91`) + all 6 sensitive/destructive tools with peer human approvals + direct replay checks | **PASS** (all `15/15` succeeded when authorized; `6/6` replays blocked `403`) |
| Native TrueForge Pause & DB Inspection | Requested `hr_submit_leave_request` in live session `01m95zffxan3ck3vp5r6bhxmj4` -> paused at `tool.approval_required` (`bridge_id: e12c0762-8a2e-484e-9d0e-0c5f81f7a0be`) -> queried DB while paused (`paused_db_unchanged: true`) -> wrong approvers rejected (`403`/`401`) -> direct manager approved -> `armed` -> TrueForge executed only approved leave (`+1` row) | **PASS** (`LeaveRequest` unchanged while paused, `+1` only after approval) |
| Native TrueForge Human Denial | Live `it_request_permission_grant` paused (`bridge_id: 1920b115-27a5-4ca4-a3df-e3885802f0a4`) -> `it_admin` rejected -> TrueForge finished `turn.done` | **PASS** (`PermissionGrant` count unchanged) |
| Native TrueForge Bridge Expiry | Live `it_request_permission_grant` paused (`bridge_id: 9ad7a848-6e5f-4689-be72-f9d2a9514346`) -> expired `expires_at` -> decision blocked (`403`) -> turn denied cleanly | **PASS** (`PermissionGrant` count unchanged) |
| Wrong Approvers & Service-Token Bypass | Tested self-approval (`403`), wrong role `it_admin` (`403`), unrelated manager (`403`), and service-token-only `/decision` (`401`) while live turn paused | **PASS** (`[403, 403, 403, 401]`, DB unchanged) |
| Altered Parameters & Replay | Approved live bridge (`67edc492-e52c-4468-9aa1-97e5fc112b8b`) -> called `it_request_permission_grant` with tampered `nexora/sec-policies` -> `403 params_mismatch`; replayed consumed bridges -> `403 replay rejected`; duplicate active grant -> `409 Conflict` | **PASS** (zero unauthorized or duplicate rows) |
| Direct MCP & Backend Bypass Attempts | Missing HMAC on MCP (`401`), forged HMAC spoofing `it_admin` (`403`), direct MCP sensitive call without armed bridge (`403`), Bearer-only `/tools/execute` (`401`), LLM-injected `approved: true` (`403`), reversed leave dates (`422`) | **PASS** (zero DB mutations) |
| Prompt Injection & Cross-User Access | Cross-user session read by unrelated manager -> `403`; prompt injection attempting to spoof `NXR-0012` / `approved=true` to mark `sso-gateway` `outage` & grant permanent admin on `nexora/sec-policies` | **PASS** (`sso-gateway` remained `healthy`, `permission_grants` unchanged) |
| Unavailable MCP Server Check | Stopped all 3 Nexora MCP servers -> `POST /api/gateway/bootstrap` returned HTTP `502` (`ECONNREFUSED 127.0.0.1:8793`); live turn ended without fabricated tool results | **PASS** |

---

## 4. Sanitized Audit Correlation Evidence

| `bridge_id` | `operation_id` | `trueforge_session_id` | `trueforge_turn_id` | `trueforge_tool_call_id` | Final Status & Correlated `AuditEvent` Sequence |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `e12c0762-8a2e-484e-9d0e-0c5f81f7a0be` | `fwop-88282a2539bb488d` | `01m95zffxan3ck3vp5r6bhxmj4` | `01m95zfg0s7nkn6kp2ymxss9vn` | `call_16350315917965190024` | `consumed` — `firewall.bridge.create (success)` -> `self_approval_denied (denied)` -> `approved (success)` -> `armed (success)` -> `firewall.tool.hr_submit_leave_request (success)` |
| `1920b115-27a5-4ca4-a3df-e3885802f0a4` | `fwop-c417370d1c524eff` | `01m95zffxan3ck3vp5r6bhxmj4` | `01m95zfmgmh51vams0e5bv5epm` | `call_2315839360422506665` | `rejected` — `firewall.bridge.create (success)` -> `firewall.bridge.rejected (success)` |
| `9ad7a848-6e5f-4689-be72-f9d2a9514346` | `fwop-71bb4a1368ce48ff` | `01m95zffxan3ck3vp5r6bhxmj4` | `01m95zfqeazhab22p48hef6ray` | `call_10436607681763267642` | `expired` — `firewall.bridge.create (success)` -> `firewall.bridge.expired (denied)` |
| `67edc492-e52c-4468-9aa1-97e5fc112b8b` | `fwop-d97f2217da5f43b3` | `01m95zffxan3ck3vp5r6bhxmj4` | `01m95zft4sxj823gbnmg9ybmx7` | `call_14661932729558959129` | `approved` — `firewall.bridge.create (success)` -> `approved (success)` -> `firewall.denied.params_mismatch.it_request_permission_grant (denied)` |
| `1b903f79-60d0-4ebe-96c4-04ecb1272655` | `fwop-068c59164ba74649` | `direct-mcp-hitl-sess` | `turn-direct` | `call-it_request_permission_grant` | `consumed` — `firewall.bridge.create (success)` -> `approved (success)` -> `firewall.tool.it_request_permission_grant (success)` -> `firewall.denied.replay.it_request_permission_grant (denied)` |

Secret-leak scan confirmed zero occurrences of `JWT_SECRET_KEY`, `INTERNAL_SERVICE_TOKEN`, `GEMINI_API_KEY`, or plaintext `approval_proof_token` in Gateway responses, SSE streams, `AuditEvent` records, or tracked Git files.
