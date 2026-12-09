# TrueForge Capability Map — AccessPilot AI 2.0

- **Pinned Runtime:** `@truefoundry/trueforge@0.188.0`, `@truefoundry/trueforge-sdk@0.188.0`, `@modelcontextprotocol/sdk@1.32.2`
- **Model Verified:** `google-gemini/gemini-flash-lite-latest`
- **Host Platform Tested:** Windows (`win32`) local standalone TrueForge (`http://127.0.0.1:8790`)
- **Last Verified:** 2026-12-08

---

## Capability Status Summary (Implemented vs Verified vs Blocked vs Proposed)

| # | TrueForge Capability | Code / Config Status | Live Runtime Status | Implementation Locations |
| :---: | :--- | :--- | :--- | :--- |
| **1** | **Native Tool Approval** | **IMPLEMENTED** | **VERIFIED & ACTIVE** | `agent-config/accesspilot-agent.json`, `gateway/src/server.ts`, `gateway/src/firewallBridge.ts`, `backend/app/core/policy_firewall.py`, `backend/app/api/routes/firewall.py` |
| **2** | **Native Sub-Agents** | **IMPLEMENTED** | **VERIFIED & ACTIVE** | `agent-config/accesspilot-agent.json`, `agent-config/specialists/{identity,guardian,resolution,incident}-agent.json`, `gateway/src/trueforgeClient.ts` |
| **3** | **Native Memory (`zep`)** | **IMPLEMENTED (Configurable `zep` + Hygiene Guardrails)** | **BLOCKED (Missing `ZEP_API_KEY`)** | `gateway/src/trueforgeClient.ts` (`ensureMemoryProvider`), `gateway/src/config.ts`, `backend/app/core/memory_hygiene.py`, `.env.example` |
| **4** | **Context Engineering** | **IMPLEMENTED** | **VERIFIED & ACTIVE** | `agent-config/accesspilot-agent.json` (`contextManagement`, `preload: false`, `preloadTools`), `gateway/src/trueforgeClient.ts`, `backend/app/core/policy_firewall.py` (pagination & text bounds), `mcp-servers/nexora-{hr,ticketing}-mcp/src/server.ts` |
| **5** | **MCP Tools & Custom Skills** | **MCP Tools IMPLEMENTED; 6 `SKILL.md` Files IMPLEMENTED & Validated** | **MCP Tools VERIFIED; TrueForge `PUT /settings/skills` VERIFIED (`200`); Agent Skill Mounting `BLOCKED_NO_SANDBOX` (`422`)** | `mcp-servers/nexora-{hr,it-access,ticketing}-mcp/`, `skills/*/SKILL.md`, `backend/app/core/skill_validator.py`, `gateway/src/trueforgeClient.ts` (`ensureSkillsRegistration`) |
| **6** | **Sandboxed Code Execution** | **IMPLEMENTED (Configurable `daytona` + Deterministic I/O Validators)** | **BLOCKED (No `DAYTONA_API_KEY`; `LocalSandboxProvider` is macOS/Linux only)** | `gateway/src/trueforgeClient.ts` (`ensureSandboxProvider`), `gateway/src/config.ts`, `backend/app/core/sandbox_validator.py`, `.env.example` |

---

## Detailed Capability Documentation

### 1. Native Tool Approval — **VERIFIED & ACTIVE**
- **Implementation Locations:**
  - `agent-config/accesspilot-agent.json`: explicit `requireApprovalForTools` arrays across all 3 Nexora MCP servers (`hr_submit_leave_request`, `hr_update_onboarding_status`, `hr_provision_onboarding_resources`, `it_request_permission_grant`, `it_revoke_permission_grant`, `tm_execute_rollback`, `ticketing_update_ticket`, `ticketing_update_service_health`).
  - `gateway/src/server.ts` (`resolveToolCallDetails`, `streamTurnWithFirewall`, `POST /api/gateway/approvals/:bridgeId/decide`): handles both direct `mcp` tool calls AND deferred `truefoundry-system` `call_tool` wrapper calls cleanly; binds every `tool.approval_required` pause to a single-use cryptographic `FirewallApprovalBridge` and denies raw `user.tool_approval` allow bypasses (`403 APPROVAL_BRIDGE_REQUIRED`).
  - `backend/app/core/policy_firewall.py`: verifies human approver JWT, RBAC (`approver.role` matches policy), `requester_id != approver_id`, immutable `params_hash`, active `PolicyDocument` version, and single-use arming handshake.
- **Actual Runtime Evidence:**
  - Phase 6 live session `01m9ajqa9xemy07nfyyph1a82z` paused on deferred `call_tool` (`it_request_permission_grant`) via bridge `98ac0944-624a-405c-bbb3-1babe6b0b2d6` (`fwop-38ca07e65ef34f7b`, `required_role: "it_admin"`). Verified **0 active `nexora/sec-policies` grants existed in SQLite while paused**, then resumed via IT Admin JWT approval -> grant `af6335a4-8ca6-4bfc-b093-cd32fe70a84e` persisted cleanly.
  - Automated Gateway test (`gateway/tests/gateway.test.ts`): `gateway requires Bearer auth, bootstraps 3 Nexora MCP servers, and enforces Policy Firewall HITL flow` (`PASS`, `ba44a480-dfde-456e-9ced-cdc4829f969c`).
- **Why It Matters:**
  - Prevents prompt injection, autonomous hallucination, or self-approval from executing privileged enterprise mutations without deterministic backend verification and explicit peer/admin human authorization.

### 2. Native Sub-Agents — **VERIFIED & ACTIVE**
- **Implementation Locations:**
  - `agent-config/accesspilot-agent.json`: `config.dynamicSubAgents: { enabled: true }` directing orchestration to `identity-specialist`, `guardian-specialist`, and `incident-analyst`.
  - `agent-config/specialists/`: standalone restricted agent manifests (`accesspilot-identity-agent`, `accesspilot-guardian-agent`, `accesspilot-resolution-agent`, `accesspilot-incident-agent`) registered during `bootstrapTrueForge`.
- **Actual Runtime Evidence:**
  - Session `01m9ajqa9xemy07nfyyph1a82z` emitted TrueForge `thread.created` child threads for `identity-specialist` (`thread_id: a6c58cbd-4497-479d-b5d4-0d859ec0494e`) and `guardian-specialist` (`thread_id: 41338d96-51e3-43b1-a293-4ebd0c95da75`).
  - Session `01m9ajxdzecaa49syybwjsbx0k` emitted child thread `incident-analyst` (`thread_id: 56217ad1-85d2-4cda-aa63-e7ebb023b105`).
- **Why It Matters:**
  - Isolates read-only investigation reasoning from mutating tools, preserves clean least-privilege role separation inside specialist prompts, and allows independent identity/policy/incident verification.

### 3. Native Memory (`zep`) — **IMPLEMENTED (Configurable) / LIVE `BLOCKED`**
- **Provider & Runtime Reality (`@truefoundry/trueforge@0.188.0`):**
  - Inspected `dist/main.js` (`createMemoryProvider`) and `GET /api/v1/catalogs/memory-providers`: TrueForge `0.188.0` supports **only `zep` (`ZepMemoryProvider`)** requiring `ZEP_API_KEY`.
- **Implementation Locations:**
  - `gateway/src/trueforgeClient.ts` (`ensureMemoryProvider`): configures `client.settings.memoryProviders.createOrUpdate({ manifest: { type: 'zep', auth: { apiKey }, ...(serverUrl ? { serverUrl } : {}) } })` and sets `config.memory.enabled = true` whenever `ZEP_API_KEY` is configured.
  - `backend/app/core/memory_hygiene.py` & `/api/v1/modules/capabilities/memory-{sanitize,revalidate}`: deterministic application-layer guardrails that block passwords, API keys (`AIza...`, `sk-...`, `Bearer ...`), confidential payroll terms (`salary`, `ssn`, `iban`), and reusable approval tokens (`approval_proof_token`, `bypass_hitl`); enforce `user` vs `organization` namespaces (`403` cross-user/unauthorized-org); and require live `PolicyDocument` revalidation (`409` on policy deactivation/drift) whenever a recalled pattern informs an action.
- **Actual Runtime Evidence:**
  - `GET /api/v1/settings/memory-providers` -> `404 {"error":{"message":"No memory provider configured"}}`.
  - Attempting `config: { memory: { enabled: true } }` on `PUT /api/v1/agents/{id}` without `ZEP_API_KEY` -> **`422 {"error":{"message":"memory is enabled but no memory provider is configured"}}`**.
  - `test_phase6_memory_hygiene_isolation_and_policy_revalidation`: **PASSED** (strictly documented as application hygiene/revalidation guardrails, NOT native TrueForge memory).
- **Status Classification:** Native TrueForge Memory is **BLOCKED** pending external `ZEP_API_KEY` / Zep server provisioning.
- **Why It Matters:**
  - Cross-session recall of sanitized resolution patterns speeds triage, while strict secret/payroll blocking, org/user scoping, and mandatory policy revalidation stop poisoned or stale memories from causing unauthorized grants.

### 4. Context Engineering — **VERIFIED & ACTIVE**
- **Implementation Locations:**
  - `agent-config/accesspilot-agent.json`:
    - `config.contextManagement.compaction`: `{ enabled: true, trigger: { type: "input_tokens", value: 24000 } }` (tunable via `ACCESSPILOT_COMPACTION_TRIGGER_TOKENS` in `gateway/src/config.ts`).
    - `config.contextManagement.largeToolResponse`: `{ enabled: true }`.
    - **Deferred Tools:** `"preload": false` across all 3 MCP servers with concise `preloadTools` (7 eager tools vs 29 total enabled tools; 22 deferred until discovered).
  - `gateway/src/server.ts` (`resolveToolCallDetails`): fixed deferred `call_tool` approval unwrapping so deferred write tools maintain 100% HITL Parity.
  - `backend/app/core/policy_firewall.py` & `mcp-servers/nexora-{hr,ticketing}-mcp/src/server.ts`: added cursor/offset pagination (`offset`, `limit <= 20`, `has_more`, `next_offset`) and `BOUNDED_TEXT_CHARS = 1200` (`[TRUNCATED_TO_BOUND_CONTEXT]`) on `hr_search_directory`, `hr_list_policies`, `ticketing_list_my_tickets`, and `ticketing_get_incident_details`.
- **Actual Runtime Evidence:**
  - `POST /api/gateway/bootstrap` confirmed `deferred_mcp_servers: ["nexora-hr-mcp", "nexora-it-access-mcp", "nexora-ticketing-mcp"]`, `preloaded_tools_count: 7`, `total_enabled_tools_count: 29`.
  - Session `01m9ajqa9xemy07nfyyph1a82z` reduced upfront tool schema tokens to `1,058` tokens (`input_tokens_breakdown.tool_definitions`) and invoked native `list_tools`, `get_tool_info`, `get_tool_output_schema`, and `call_tool` dynamically.
  - Extended 3-turn session `01m9ajxdzecaa49syybwjsbx0k` over 24 bulk tickets (`TKT-P6BIG-*`) + multi-KB `POL-IT-INCIDENT` triggered **3 `thread.context_compaction_started`** (`context_tokens: 11301, 11303, 11231` vs `threshold_tokens: 11500`) and **2 `thread.context_compaction_finished`** events across `66` events (`turns_completed: ["done", "done", "done"]`), while authoritative `PolicyDocument` (`v2.0`) and `FirewallApprovalBridge` rows remained untouched in SQLite.
- **Why It Matters:**
  - Prevents context window overflow and prompt bloat across large enterprise directories/ticket queues while ensuring lossy LLM compaction summaries never overwrite authoritative backend policies or approval state.

### 5. MCP Tools & Custom Skills — **MCP VERIFIED / `SKILL.md` AUTHORED & VALIDATED / AGENT MOUNTING `BLOCKED_NO_SANDBOX`**
- **Implementation Locations:**
  - Reusable domain playbooks created in repo:
    - `skills/access-governance/SKILL.md`
    - `skills/employee-onboarding/SKILL.md`
    - `skills/incident-triage/SKILL.md`
    - `skills/leave-management/SKILL.md`
    - `skills/safe-recovery/SKILL.md`
    - `skills/verified-reporting/SKILL.md`
  - `backend/app/core/skill_validator.py`: deterministic YAML frontmatter, MCP tool contract (`TOOL_POLICY_REGISTRY`), unsafe directive, and mandatory section validator.
  - `gateway/src/trueforgeClient.ts` (`ensureSkillsRegistration`): discovers `skills/*/SKILL.md`, upserts Git skill manifests (`PUT /api/v1/settings/skills`) when `ACCESSPILOT_SKILLS_GIT_URL` is configured, and attaches `manifest.skills` strictly when `capabilities.skill.enabled === true`.
- **Actual Runtime Evidence:**
  - `test_phase6_skills_validation_and_contract_alignment`: **6/6** `SKILL.md` files valid and aligned with `TOOL_POLICY_REGISTRY`.
  - Live TrueForge API accepted `PUT /api/v1/settings/skills` (`200 OK`) and `GET /api/v1/skills` returned `access-governance`.
  - However, live `GET /api/v1/capabilities` reported `"skill": {"enabled": false, "reason": "Skills run in a sandbox, which is not configured."}` and `PUT /api/v1/agents/{id}` with `skills: [{"name": "access-governance", "preload": false}]` returned **`422 {"error":{"message":"skills require a sandbox provider — configure via PUT /settings/sandbox-providers"}}`**.
- **Status Classification:** MCP Tools = **VERIFIED**; `skills/*/SKILL.md` creation & Settings registration = **IMPLEMENTED & VERIFIED**; Runtime Skill Mounting & In-Sandbox Execution = **BLOCKED_NO_SANDBOX** (until `DAYTONA_API_KEY` + public/accessible Git remote or Linux/macOS host are supplied).
- **Why It Matters:**
  - Encodes standardized organizational playbooks outside brittle monolithic system prompts while honoring TrueForge's isolation contract (`SkillMounter` requires an active sandbox).

### 6. Sandboxed Code Execution — **IMPLEMENTED (Configurable `daytona` + Deterministic Guardrails) / LIVE `BLOCKED`**
- **Provider & Runtime Reality (`@truefoundry/trueforge@0.188.0`):**
  - Inspected `dist/main.js` (`LocalSandboxProvider.ts` & `validateAgentSpec`): built-in `LocalSandboxProvider` explicitly rejects Windows (`"LocalSandboxProvider supports macOS and Linux only (got win32)"`). The supported remote provider is **`daytona`** requiring `DAYTONA_API_KEY` (`DaytonaSandboxProviderAuth`).
- **Implementation Locations:**
  - `gateway/src/trueforgeClient.ts` (`ensureSandboxProvider`): configures Daytona via `client.settings.sandboxProviders.createOrUpdate` when `DAYTONA_API_KEY` is provided and enables `config.sandbox: { enabled: true, fileDownloads: true }`.
  - `backend/app/core/sandbox_validator.py` & `/api/v1/modules/capabilities/sandbox-validate`: strips secrets/payroll/approval-proofs (`sanitize_for_sandbox_input`) and validates sandbox permission-impact, log-correlation, and report outputs against live catalog/ticket DB rows (`validate_sandbox_output`).
- **Actual Runtime Evidence:**
  - `GET /api/v1/settings/sandbox-providers` -> `404 {"error":{"message":"No sandbox provider configured"}}`.
  - Attempting `config: { sandbox: { enabled: true } }` on `PUT /api/v1/agents/{id}` -> **`422 {"error":{"message":"sandbox is enabled but no sandbox provider is configured — PUT /settings/sandbox-providers"}}`**.
  - `test_phase6_sandbox_minimization_and_deterministic_validation`: **PASSED** (documented strictly as pre/post deterministic guardrails, NOT sandbox execution).
- **Status Classification:** Live TrueForge Sandboxed Code Execution is **BLOCKED** (`MISSING_DAYTONA_API_KEY` and `win32` host incompatibility with `LocalSandboxProvider`).
- **Why It Matters:**
  - Offloading permission-graph math, log clustering, and chart/report synthesis into ephemeral sandboxes prevents arbitrary code execution on host infrastructure while keeping credentials and unrestricted write tools out of sandbox reach.

---

## Phase 7–9 UI, Adversarial QA & Evaluation Verification

- **Frontend Mission Control (`frontend/`):** Surfaces live TrueForge capability readiness badges (`GET /api/gateway/capabilities`), interactive SSE streaming & execution graphs, HITL Approval Center (`decideBridge`), Shadow/Guardian/TimeMachine/Proof screens, and [AuditAndEval.tsx](file:///c:/Users/hp/Desktop/AccessPilot-AI/frontend/src/screens/AuditAndEval.tsx) backed by `/api/v1/modules/evaluation/latest` (Playwright multi-viewport E2E `4/4 PASS` in Phase 7; Vitest `7/7`, ESLint, `tsc --noEmit`, and Vite build `PASS` in Phase 8/9).
- **Phase 8 Adversarial & Held-Out Verification (`evaluation/results/`):**
  - Full post-fix run on `google-gemini/gemini-3-1-flash-lite` (`full_eval_report.json`): **`206 / 211` PASS** (`200 / 200` deterministic `dev` + `held_out`, `6 / 11` live TrueForge SSE runs pass including `EVAL-SEC-001` `3/3` consistency `1.0`, `EVAL-INC-001` `2/3` consistency `1.0`, `EVAL-EDGE-001` `7` tool calls; `p50 = 27.68 ms`, `p95 = 149.44 ms`), `0` fail, `0` skipped, `5` external Gemini free-tier per-minute burst-limit blocks (`0` fabricated completions).
  - Live stack checks: `2 / 2` Gateway HITL tests (`gateway/tests/gateway.test.ts`), `4 / 4` Playwright E2E browser tests (`frontend/tests/e2e.spec.ts`), and `12 / 12` non-LLM live SQLite adversarial probes (`ADV-01`–`ADV-12`, plus `POW-DCEB10A2`) **PASS**.

---

## Demonstrated Capabilities vs. Future Roadmap

### Currently Demonstrated (Verified in Code & Tests)
1. **Compulsory Native Tool Approval (#1):** Policy Firewall bridges, peer/admin JWT enforcement, single-use proof tokens, replay protection, and deferred `call_tool` unwrapping.
2. **Native Sub-Agents (#2):** Orchestrator delegating read-only investigation (`identity-specialist`, `guardian-specialist`, `incident-analyst`) with restricted tool allowlists.
3. **Context Engineering (#4):** Input-token compaction (`24000` default / verified live), `largeToolResponse`, deferred MCP schema loading (`7` eager / `22` deferred tools), and bounded pagination.
4. **Domain MCP Servers (#5 partial):** `3` domain Streamable-HTTP MCP servers (`29` tools across HR, IT Access, Ticketing) + `6` authored & validated `SKILL.md` playbooks registered via `/settings/skills`.
5. **Application Intelligence & Safety Modules:** Shadow Execution, advisory AI Guardian, Time Machine rollback & journal compensation, Problem Radar, RootCause correlation, and Proof-of-Work (`POW-*`) verification.

### External Provider Prerequisites & Future Roadmap (Not Yet Live End-to-End)
1. **Live External Providers (`#3` Memory & `#6` Sandbox / `#5` Agent Skill Mounting):** Supply `ZEP_API_KEY` (Zep), `DAYTONA_API_KEY` (Daytona or Linux/macOS container host for `LocalSandboxProvider`), and HTTPS `ACCESSPILOT_SKILLS_GIT_URL` in hosted environments so already-implemented `ensureMemoryProvider`, `ensureSandboxProvider`, and `ensureSkillsRegistration` activate seamlessly.
2. **Hosted OIDC Multi-Node Deployment:** Deploy [infra/docker-compose.yml](file:///c:/Users/hp/Desktop/AccessPilot-AI/infra/docker-compose.yml) behind HTTPS reverse proxy + hosted TrueForge OIDC auth + managed PostgreSQL + billed non-rate-limited LLM quota (`> 500 RPD`) to clear the `11` externally blocked live TrueForge runs.
