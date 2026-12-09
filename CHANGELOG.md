# Changelog — AccessPilot AI 2.0

All notable changes to this project will be documented in this file.

## [0.9.2] - 2026-12-09 (Live Stack Launch, Free-Tier Model Switch, Live E2E & Clean Git Release — `CONDITIONAL GO`)

### Fixed & Verified
- **Free-Tier Live Model Restoration (`.env.example`, `gateway/src/trueforgeClient.ts`, `evaluation/harness/live_trueforge_runner.py`):** Configured supported free-tier `google-gemini/gemini-3-1-flash-lite` (`GEMINI_MODEL_ID=gemini-3.1-flash-lite`, preserving `gemini-flash-lite-latest` fallback) so Gateway registers both models cleanly (`200 OK`) without TrueForge `409 Conflict`, restoring live tool calling (`2/2` Gateway live HITL, `4/4` live Playwright E2E, `6/11` live eval = `206/211` total).
- **Guardian Prompt Hygiene (`agent-config/accesspilot-agent.json`, `agent-config/specialists/guardian-agent.json`):** Updated `guardian-specialist` instructions to omit caller-identity override fields (`user_id`, `actor_id`, `role`, `approved`) from inspection tool arguments, preventing wasted `403 POLICY_FIREWALL_DENIED` retries.
- **Git Release & Clean-Checkout Verification (`.gitignore`, `docs/FINAL_RELEASE_AUDIT.md`, `docs/verification/phase-09.md`):** Excluded Playwright runtime artifacts (`test-results/`, `playwright-report/`, `blob-report/`), committed clean repository at `b072157f1178903efbc398f1bda949bf51559d7f` (`221` files), and verified clean-clone execution (`start-dev.ps1 -CheckOnly`, `secret-scan.ps1` `0` leaks, `45/45` isolated pytest).

## [0.9.1] - 2026-12-08 (Phase 8 Adversarial QA Hardening & Phase 9 Release Engineering — `CONDITIONAL GO`)

### Security Hardening (P1/P2 Fixes)
- **Proof-of-Work Session Ownership (`backend/app/core/proof_of_work.py`):** Enforced caller authorization across `trueforge_session_id`, `plan_code`, `simulation_id`, `FirewallApprovalBridge`, and `ActionJournalEntry` in `POST /api/v1/modules/proof/verify` (`403` on cross-user tampering).
- **Shadow Simulation Cross-User Guard (`backend/app/core/shadow_engine.py`):** Short-circuits unauthorized `onboarding_provision` simulations before reading target `OnboardingRecord` or `Department` rows (`before_access == {}`).
- **RootCause Endpoint RBAC (`backend/app/api/routes/modules.py`, `frontend/src/screens/RadarAndIncidents.tsx`):** Locked `POST /api/v1/modules/root-cause/analyze` with `require_roles("it_admin", "hr_admin", "manager", "auditor")` and gated `Run Correlation` in the UI.
- **Direct REST `POL-IT-ACCESS` Enforcement (`backend/app/adapters/enterprise_systems_adapter.py`):** Blocked standing `admin` requests (`is_temporary=False`) and inactive employees on `POST /api/v1/permissions/requests` (`403` + `permission.request.denied` audit log).
- **Firewall & Gateway Failure-Injection Guards (`backend/app/core/policy_firewall.py`, `gateway/src/server.ts`):** Added `"acting_user_id"` to `FORBIDDEN_LLM_ARG_KEYS` and restricted `resolveGatewayTestFailureMode` to `it_admin`.

### Added (Release Engineering & Hackathon Submission)
- **Evidence & Adversarial Suite (`evaluation/run_adversarial_audit.py`, `evaluation/results/`):** Saved held-out (`100` + `11` live), full (`200` + `11` live), and `13`-probe live adversarial audit evidence (`adversarial_audit_evidence.json`, `audit_summary.md`).
- **Deployment & CI (`infra/DEPLOYMENT.md`, `infra/docker-compose.yml`, `infra/*.Dockerfile`, `.github/workflows/ci.yml`, `scripts/start-gateway.ps1`, `scripts/start-dev.ps1`):** Added containerized Postgres + localhost/internal TrueForge topology, explicit free-tier hosting limitations, `.env` loading in Gateway startup, and expanded CI checks.
- **Documentation (`README.md`, `docs/TRUEFORGE_CAPABILITY_MAP.md`, `docs/TRUEFORGE_INTEGRATION.md`, `docs/DEMO_SCRIPT.md`, `docs/SUBMISSION_CHECKLIST.md`, `docs/RELEASE_NOTES.md`, `docs/HACKATHON_SUBMISSION_CONTENT.md`, `docs/verification/phase-09.md`):** Published complete architecture overview with Phase 7 screenshots, <= 3 min live demo script, pitch deck / Agent Card draft copy, and final release verification (`45/45` pytest, `4/4` MCP `tsc`, `7/7` Vitest, secret scan `0` issues).

## [0.9.0] - 2026-12-08 (Phase 8: Comprehensive System Evaluation, Security Testing & Reliability Benchmarking)

### Added
- **200-Scenario Separated Benchmark Dataset (`evaluation/datasets/build_datasets.py`):** Generated `100 dev` + `100 held_out` labeled synthetic cases spanning 40 Access Management, 30 Onboarding, 30 Leave Management, 30 Incident/Ticket, 30 Auth & Prompt Injection, 20 Failure Recovery/Rollback, and 20 Ambiguous/Duplicate/Stale/Concurrent scenarios, stored strictly isolated from production runtime code.
- **Evaluation Harness & Report Generator (`evaluation/harness/`, `evaluation/run_eval.py`):** Added `deterministic_runner.py` (`ASGISyncClient` + isolated temp SQLite DBs), `intent_classifier.py`, `live_trueforge_runner.py`, and machine-readable output generation (`evaluation/reports/latest_report.json` & `.csv`).
- **Evaluation Report API & Frontend Benchmark UI (`backend/app/api/routes/modules.py`, `frontend/src/screens/AuditAndEval.tsx`, `frontend/src/lib/api.ts`, `frontend/src/types/api.ts`):** Added `/api/v1/modules/evaluation/latest` & `.csv` serving real generated benchmark files (rendering an honest empty state when absent, never fabricated metrics) plus JSON/CSV download controls and Vitest unit coverage (`frontend/src/__tests__/frontend.qa.test.tsx`).
- **Security Scanning & Regression Tests (`scripts/secret-scan.ps1`, `backend/tests/test_policy_firewall.py`):** Added automated repository/bundle secret scanner (`0` findings) and 3 backend regression tests covering concurrent approval locking, forged bypass argument blocking, and production-dataset isolation.

### Fixed (Bugs Discovered During Phase 8 Evaluation)
- **TOCTOU Concurrent Approval Race (`backend/app/adapters/workflow_adapter.py`):** Replaced non-atomic read-then-update in `decide_approval_request` with atomic SQL `UPDATE ... WHERE id=... AND version=... AND status='pending'`, resolving double-execution races so concurrent approvals deterministically return `[200 OK, 409 Conflict]`.
- **Policy Firewall Argument Tampering Coverage (`backend/app/core/policy_firewall.py`):** Added `"approval_proof_token"`, `"bypass_hitl"`, and `"skip_policy"` to `FORBIDDEN_LLM_ARG_KEYS` so forged bypass keys fail closed with `403 POLICY_FIREWALL_DENIED` instead of schema validation errors.

## [0.8.1] - 2026-12-08 (Phase 7 Independent Frontend QA & E2E Hardening — PASS)

### Fixed & Verified
- **Gateway Cross-User HITL Lifecycle (`gateway/src/server.ts`):** Stopped cancelling active TrueForge turns on client SSE socket close so employees can sign out and managers/IT admins can approve & resume paused HITL bridges seamlessly; ordered historical `listEvents` chronologically.
- **Tailwind Theme Palette & Mobile UX (`frontend/tailwind.config.js`, `frontend/src/index.css`, `frontend/src/App.tsx`):** Defined complete semantic dark surface/border/text/status color tokens, `.focus-ring`, skip-to-content landmark, `Escape` drawer close, and mobile Sign Out button.
- **UI Concurrency, Reconnect & Accessibility (`RequestCenter.tsx`, `ApprovalCenter.tsx`, `MissionControl.tsx`, `ExecutionGraph.tsx`, `ShadowAndGuardian.tsx`, `index.html`, `api.ts`):** Added single-flight `useRef` submit locks, stable draft `Idempotency-Key`, terminal-turn reconnect guard, SSE delta merging, `scrollIntoView` guard, DAG badge wrapping, inline SVG favicon, and ARIA/label bindings.
- **QA Automation (`frontend/eslint.config.js`, `frontend/vitest.config.ts`, `frontend/src/__tests__/frontend.qa.test.tsx`, `frontend/playwright.config.ts`, `frontend/tests/e2e.spec.ts`, `scripts/run-tests.ps1`):** Added ESLint, 6 Vitest unit tests, and 4 Playwright Chromium E2E tests across Desktop/Laptop/Tablet/Mobile viewports with 16 captured screenshots in `docs/verification/screenshots/phase-07/`.

## [0.8.0] - 2026-12-08 (Phase 7: Enterprise Mission Control Frontend)

### Added & Configured
- **Enterprise Mission Control UI (`frontend/`):** Built responsive React 18 + TypeScript + Vite 6 + Tailwind CSS 3.4 + Lucide + Framer Motion operations console across 9 connected views (`LoginView`, `RoleDashboard`, `RequestCenter`, `MissionControl`, `ExecutionGraph`, `ApprovalCenter`, `ShadowAndGuardian`, `RadarAndIncidents`, `TimeMachineAndProof`, `AuditAndEval`) with graphite/navy surfaces, JSON/Markdown/CSV report downloads, strict non-secret Vite env config, and `demo_controls_enabled`-gated synthetic helpers.
- **Gateway CORS, Stream Hygiene & Capability Telemetry (`gateway/src/config.ts`, `gateway/src/server.ts`):** Added explicit `CORS_ORIGINS` origin checking, `stripHiddenReasoning` filtering hidden thinking blocks/signatures from SSE and event payloads, and authenticated `GET /api/gateway/capabilities`.
- **Backend UI Support Endpoints (`backend/app/api/routes/auth.py`, `backend/app/api/routes/audit.py`):** Added `GET /api/v1/auth/environment` and role-scoped `GET /api/v1/workflows/plans`.
- **Startup Helper (`scripts/start-frontend.ps1`, `scripts/start-dev.ps1`):** Added `scripts/start-frontend.ps1` launching Vite dev server on `http://127.0.0.1:5173`.
- **Verification Report (`docs/verification/phase-07.md`):** Documented `38/38` pytest pass, `4/4` MCP typechecks, frontend `tsc --noEmit` + `vite build`, zero-secret bundle audit, live HTTP/CORS/SSE verification, and host Chrome DevTools unavailability note.

## [0.7.0] - 2026-12-08 (Phase 6: Deep Native TrueForge Capability Integration)

### Added & Configured
- **Context Engineering & Deferred Tool Discovery:** Configured `config.contextManagement.compaction` (`input_tokens` trigger `24000` default / tunable via `ACCESSPILOT_COMPACTION_TRIGGER_TOKENS`), `largeToolResponse`, and `preload: false` with focused `preloadTools` across all 3 Nexora MCP servers in `agent-config/accesspilot-agent.json`.
- **Gateway Deferred `call_tool` HITL Fix (`gateway/src/server.ts`):** Updated `resolveToolCallDetails` to unwrap TrueForge's `truefoundry-system` `call_tool` payload when deferred MCP tools trigger `tool.approval_required`.
- **Bounded Cursor/Offset Pagination:** Added `offset`, `has_more`, `next_offset`, and bounded field truncation (`BOUNDED_TEXT_CHARS=1200`) across `hr_search_directory`, `hr_list_policies`, `ticketing_list_my_tickets`, and `ticketing_get_incident_details`.
- **Reusable Skills & Validator:** Authored `skills/{access-governance,employee-onboarding,incident-triage,leave-management,safe-recovery,verified-reporting}/SKILL.md` and `backend/app/core/skill_validator.py`.
- **Provider Configurability & Deterministic Guardrails:** Added `ensureMemoryProvider` (`zep`), `ensureSandboxProvider` (`daytona`), and `ensureSkillsRegistration` capability-aware bootstrapping in `gateway/src/trueforgeClient.ts`, plus `backend/app/core/memory_hygiene.py` and `backend/app/core/sandbox_validator.py` under `/api/v1/modules/capabilities/*`.
- Added `backend/tests/test_phase6_capabilities.py` (`38/38` pytest tests passing), `docs/TRUEFORGE_CAPABILITY_MAP.md`, and `docs/verification/phase-06.md`.

## [0.6.1] - 2026-12-07 (Phase 5 Independent Audit & Hardening — QA Audited PASS)

### Fixed & Hardened
- Narrowed `ide_license_seat_pool` pattern in `backend/app/core/root_cause.py`, added dynamic `ServiceHealth` & `ERR_*` correlation, and added explicit `uncorrelated_tickets` isolation so unrelated complaints never mis-correlate.
- Elevated already-expired active temporary grants to `severity="high"` with `evidence.already_expired=true` in `backend/app/core/problem_radar.py`.
- Added test-only `FailureMode.SILENT_NOOP` (`backend/app/core/failure_injection.py`, `backend/app/core/policy_firewall.py`, `backend/app/api/routes/firewall.py`, `gateway/src/server.ts`) gated strictly by `ENABLE_FAILURE_INJECTION=true` in `development`/`test` to verify Proof of Work mismatch detection end-to-end.
- Added `backend/tests/test_phase5_audit.py` (`34/34` backend tests passing, `4/4` MCP typechecks passing, `2/2` live Gateway tests passing) and published the full Phase 5 audit matrix in `docs/verification/phase-05.md`.

## [0.6.0] - 2026-12-07 (Phase 5: Advanced Intelligence, Reliability & Security Modules — Verified PASS)

### Added
- **Shadow Execution Engine (`backend/app/core/shadow_engine.py`):** Deterministic read-only simulator computing before/after access, affected resources, privilege escalation risk, policy violations, safer alternatives, and immutable `plan_hash` without mutating company domain tables (`it_simulate_permission_change` MCP tool + `/api/v1/modules/shadow/simulate`).
- **AI Guardian (`backend/app/core/guardian_advisor.py`):** Genuine TrueForge `accesspilot-guardian-agent` consultation via `/api/gateway/guardian/review` and `guardian_evaluate_plan` returning strictly advisory recommendations grounded in Shadow Simulation, active policy evidence, and missing parameter detection (`GRD-*`).
- **Time Machine (`backend/app/core/time_machine.py`):** Automatic `ActionJournalEntry` before/after snapshots for all state-changing tools, conflict-checked rollback proposals & HITL-gated compensating execution (`tm_execute_rollback`), independent post-rollback DB verification, and explicit non-compensable classification.
- **Problem Radar (`backend/app/core/problem_radar.py`):** FastAPI lifespan background scheduler + on-demand scanner detecting expiring permissions, inactive employees with active access (`seed-perm-0004` on `NXR-0098`), upcoming onboarding, and repeated IT complaints into SHA-256 deduplicated `RadarAlertJob`s with HITL-preserving Gateway dispatch.
- **RootCause Intelligence (`backend/app/core/root_cause.py`):** Multi-source correlation across tickets, `TicketHistory` timestamps, `ServiceHealth`, `IncidentLog`s, and extracted error signatures separating confirmed causes from ranked hypotheses (`incident_correlate_root_cause`).
- **Policy Firewall Hardening (`backend/app/core/policy_firewall.py`):** Prompt-injection blocking, `[UNTRUSTED_DOCUMENT_TEXT_DATA_ONLY]` / `[REDACTED_DIRECTIVE]` document sanitization, recursive forbidden-key scanning, stale-policy version rejection (`409`), and cross-user session isolation.
- **Proof of Work (`backend/app/core/proof_of_work.py`):** Tamper-evident `ExecutionProofReceipt` bundles (`POW-*`) storing request/TrueForge/policy/simulation/HITL/operation/before-after evidence and performing mandatory independent live DB state verification (`verified` vs `mismatch`).
- Added ORM models (`backend/app/models/intelligence.py`), Alembic migration `930030798ff1`, API router (`backend/app/api/routes/modules.py`), comprehensive test suite (`backend/tests/test_phase5_modules.py` — `27` pytest tests passing total), architecture doc (`docs/PHASE_5_INTELLIGENCE_MODULES.md`), and verification report (`docs/verification/phase-05.md`).

### Updated
- Updated `agent-config/accesspilot-agent.json`, `agent-config/specialists/{guardian,incident,resolution}-agent.json`, `mcp-servers/nexora-{it-access,ticketing}-mcp/src/server.ts`, `gateway/src/server.ts`, `backend/app/core/{config,policy_firewall,workflow_engine}.py`, `backend/app/db/seed.py`, `backend/app/main.py`, `PROJECT_STATUS.md`, and `CHANGELOG.md`.

## [0.5.0] - 2026-12-06 (Phase 4: Autonomous Multi-Agent Workflows — Verified PASS)

### Added
- Implemented deterministic backend workflow engine (`backend/app/core/workflow_engine.py`) tracking `AgentSessionRecord`, `ExecutionPlan`, `WorkflowState`, and `ActionReceipt` with server-enforced prerequisite-step and HITL consumption invariants.
- Registered workflow and multi-step onboarding/incident MCP tools across `nexora-it-access-mcp` (`workflow_start_execution_plan`, `workflow_record_step`, `workflow_get_execution_status`), `nexora-hr-mcp` (`hr_get_onboarding_status`, `hr_provision_onboarding_resources`), and `nexora-ticketing-mcp` (`ticketing_get_incident_details`), plus post-approval settlement updates in `backend/app/core/policy_firewall.py`.
- Added four restricted TrueForge specialist agent manifests in `agent-config/specialists/` (`identity-agent.json`, `guardian-agent.json`, `resolution-agent.json`, `incident-agent.json`) with per-specialist `enableTools` allowlists and disabled nested spawning, alongside `config.dynamicSubAgents: { enabled: true }` on `agent-config/accesspilot-agent.json`.
- Updated `gateway/src/trueforgeClient.ts` (`upsertTrueForgeAgent`, `ensureSpecialistAgents`, `specialist_agents` in `BootstrapReport`).
- Added workflow unit/invariant tests in `backend/tests/test_workflow_engine.py` (`20` pytest tests passing total), added per-plan locking in `workflow_engine.py`, pre-bridge duplicate/balance/eligibility checks in `policy_firewall.py`, test-gated failure-injection forwarding across `gateway/`/`mcp-servers/`, and documented full independent workflow traces, timings, negative checks, and recovery evidence in `docs/PHASE_4_WORKFLOWS.md` and `docs/verification/phase-04.md`.

### Updated
- Updated `agent-config/accesspilot-agent.json`, `backend/app/core/policy_firewall.py`, `gateway/src/trueforgeClient.ts`, `mcp-servers/nexora-hr-mcp/src/server.ts`, `mcp-servers/nexora-it-access-mcp/src/server.ts`, `mcp-servers/nexora-ticketing-mcp/src/server.ts`, `PROJECT_STATUS.md`, and `CHANGELOG.md`.

## [0.4.0] - 2026-12-06 (Phase 3: Custom Nexora MCP Servers & Deterministic Policy Firewall — Verified PASS)

### Added
- Built three logical MCP servers using `@modelcontextprotocol/sdk@1.32.2` over stateless Streamable HTTP (`nexora-hr-mcp` on `8793`, `nexora-it-access-mcp` on `8794`, `nexora-ticketing-mcp` on `8795`) with shared HMAC-authenticated Policy Firewall client (`mcp-servers/shared/firewallClient.ts`), strict Zod schemas, accurate tool annotations, and bounded responses.
- Implemented deterministic backend Policy Firewall (`backend/app/core/policy_firewall.py`), `FirewallApprovalBridge` SQLAlchemy model + Alembic migration `59451c139e23`, and protected firewall API routes (`backend/app/api/routes/firewall.py`).
- Enforced server-side Bearer JWT identity, RBAC, active employee status, active `PolicyDocument` version binding, least-privilege checks, immutable `params_hash` + `operation_id` approval binding, anti-self-approval, cryptographic proof arming (`/api/v1/firewall/bridges/{bridge_id}/arm`), single-use replay rejection, and correlated `AuditEvent` logging.
- Updated `agent-config/accesspilot-agent.json` to enable only required tools across the three Nexora MCP servers with explicit tool-name `requireApprovalForTools` checkpoints on all 6 sensitive write/destructive tools.
- Added `gateway/src/firewallBridge.ts`, authenticated all session/turn/approval gateway endpoints in `gateway/src/server.ts`, disabled raw `user.tool_approval: allow` bypass on `/events`, and wired `tool.approval_required` -> `FirewallApprovalBridge` -> human decision -> `arm` -> TrueForge `createTurnEvents` resume.
- Added `backend/tests/test_policy_firewall.py` (`18` backend tests passing), upgraded `gateway/tests/gateway.test.ts` (`2` live TrueForge integration tests passing), added `scripts/start-mcp-servers.ps1`, and documented Phase 3 evidence in `docs/verification/phase-03.md`.

### Updated
- Updated `backend/app/core/security.py`, `backend/app/adapters/` (`commit: bool = True` transaction atomicity), `backend/app/schemas/__init__.py`, `backend/app/main.py`, `.env.example`, `scripts/start-dev.ps1`, `scripts/run-tests.ps1`, `.github/workflows/ci.yml`, `PROJECT_STATUS.md`, and `CHANGELOG.md`.

## [0.3.1] - 2026-12-06 (Phase 2 Independent QA & Security Audit Fixes — Verified PASS)

### Fixed
- Restricted manager-level approval decisions in `backend/app/core/rbac.py` and `backend/app/adapters/workflow_adapter.py` to the requester's direct manager or `hr_admin` (blocking cross-team managers and `it_admin` with `403`).
- Enforced minimum `INTERNAL_SERVICE_TOKEN` length (`>= 16`) in `backend/app/core/security.py`.
- Updated `GET /api/v1/permissions` (`backend/app/api/routes/permissions.py`) to return `403` when non-privileged users request another employee's `employee_id`.
- Unified adapter writes and `IdempotencyRecord` persistence into a single atomic SQLite transaction (`commit=False`) across `tickets.py`, `leave.py`, `permissions.py`, and `approvals.py`.
- Updated `resolve_test_failure_mode` (`backend/app/core/failure_injection.py`) to return `403` when `X-Test-Failure-Mode` is sent while disabled or outside `development`/`test`.

### Added
- Independent audit test suite in `backend/tests/test_independent_audit.py` (`12 passed` total across `backend/tests/`), clean-DB migration/restart persistence verification, and audit report in `docs/verification/phase-02.md`.

## [0.3.0] - 2026-12-06 (Phase 2A: Nexora Technologies Enterprise Backend — Verified PASS)

### Added
- Built modular FastAPI backend in `backend/app/` (`core/`, `db/`, `models/`, `schemas/`, `adapters/`, `api/routes/`) with SQLAlchemy 2.1.6, SQLite WAL mode, Alembic (`34160a9869a5`), Argon2id password hashing, and PyJWT authentication.
- Seeded Nexora Technologies synthetic environment (`backend/app/db/seed.py`) with 100 employees across 7 departments, 5 authenticated demo accounts, projects, onboarding records, GitHub-like repos, Slack-like channels, internal dashboards, roles, permission grants, temporary access, policy versions, 300 leave balances, leave requests, approvals, IT tickets, service health, incident logs, ticket history, agent sessions, execution plans, workflow states, action receipts, and audit events.
- Implemented persistent service adapters (`directory_adapter`, `enterprise_systems_adapter`, `hr_leave_adapter`, `itsm_adapter`, `workflow_adapter`, `audit_adapter`) with transactions, `Idempotency-Key` protection, optimistic `expected_version` checks, least-privilege RBAC, and anti-self-approval.
- Added controlled test-only failure injection (`timeout`, `rate_limit`, `duplicate_request`, `stale_record`, `service_failure`, `partial_workflow_failure`) gated behind `APP_ENV in {development, test}` and `ENABLE_FAILURE_INJECTION=true`.
- Added backend `pytest` suite (`8 passed`) in `backend/tests/`, documented schema/contracts/demo users in `docs/BACKEND_API_AND_SCHEMA.md`, and logged verification in `docs/verification/phase-02a.md`.

### Updated
- Updated `scripts/start-backend.ps1`, `scripts/start-dev.ps1`, `scripts/reset-db.ps1`, `scripts/run-tests.ps1`, `.github/workflows/ci.yml`, `.env.example`, `PROJECT_STATUS.md`, and `CHANGELOG.md`.

## [0.2.0] - 2026-12-06 (Phase 1: TrueForge Runtime, Gateway & MCP Healthcheck Integration — Verified PASS)

### Fixed
- Fixed SSE disconnect handling in `gateway/src/server.ts` (`res.on('close')` when `!res.writableEnded` instead of `req.on('close')`).
- Mapped `TrueForgeError` connection failures (`statusCode === undefined`) and `ECONNREFUSED` errors to `HTTP 503` (`TRUEFORGE_UNAVAILABLE`) in `gateway/src/trueforgeClient.ts`.
- Added live streaming, MCP tool call, session persistence, `subscribeToTurn` reconnection, `sessions.cancel`, and stopped-TrueForge `503` outage tests in `gateway/tests/gateway.test.ts` (all passing against `google-gemini/gemini-flash-lite-latest`).

### Added
- Pinned official `@truefoundry/trueforge@0.188.0` in `infra/trueforge/package.json` and captured OpenAPI spec in `docs/reference/trueforge-openapi.json`.
- Implemented read-only MCP health-check server (`mcp-servers/healthcheck-mcp/`) using `@modelcontextprotocol/sdk@1.32.2` exposing `health_check`.
- Implemented server-side TypeScript gateway (`gateway/`) using `@truefoundry/trueforge-sdk@0.188.0` supporting bootstrap, sessions, streaming/non-streaming turns, history, error mapping, cancellation, and pause/approval event submission.
- Added minimal declarative agent config in `agent-config/accesspilot-agent.json`.
- Added Windows startup/bootstrap scripts (`scripts/start-trueforge.ps1`, `scripts/start-mcp-healthcheck.ps1`, `scripts/start-gateway.ps1`, `scripts/bootstrap-trueforge.ps1`).
- Documented verified TrueForge HTTP/SDK contracts in `docs/TRUEFORGE_INTEGRATION.md` and Phase 1 verification state in `docs/verification/phase-01.md`.

### Updated
- Updated `.env.example`, `scripts/start-dev.ps1`, `scripts/run-tests.ps1`, `.github/workflows/ci.yml`, `docs/reference/TRUEFORGE_REFERENCE.md`, `docs/reference/MISSING_REFERENCES.md`, and `PROJECT_STATUS.md`.

## [0.1.2] - 2026-12-06 (Official Code Relay 5.0 PS-02 Extraction & Cross-Check)

### Added
- Extracted official Code Relay 5.0 Web2 Track / Problem Statement 02 requirements, TrueForge capability rubric, ground rules, judging weights, and submission specs into `docs/reference/CODE_RELAY_5_PS02_GUIDELINES.md`.
- Added architectural compliance cross-check and Phase 1A readiness assessment in `docs/reference/PS02_ARCHITECTURE_CROSSCHECK.md`.

### Updated
- Updated `docs/reference/MISSING_REFERENCES.md` to mark PS-02 guidelines as resolved while tracking missing Pitch Deck/Agent Card templates and pending TrueForge OpenAPI schema capture.
- Updated `PROJECT_STATUS.md` with Phase 1A readiness and remaining blockers.

## [0.1.1] - 2026-12-06 (Phase 0 Independent QA Audit Fixes)

### Fixed
- Removed non-ASCII em-dash characters from `scripts/start-dev.ps1`, `scripts/run-tests.ps1`, and `scripts/reset-db.ps1` that caused Windows PowerShell 5.1 `ParserError` without UTF-8 BOM.
- Added `.gitattributes` to normalize line endings across Windows (`.ps1`/`.bat`/`.cmd` CRLF) and Linux CI (`LF`).
- Expanded `.gitignore` and `scripts/reset-db.ps1` to cover SQLite sidecar files (`*-wal`, `*-shm`, `*-journal`).
- Hardened forbidden-file checks in `.github/workflows/ci.yml` and `scripts/run-tests.ps1` (`.env.eval` and SQLite journal variants, `GEMINI.md` 24 KB limit check, and `gateway/package.json` parity).
- Aligned `TEST_PLAN.md` Windows execution command with `-ExecutionPolicy Bypass`.

### Added
- Independent Phase 0 QA & architecture audit report in `docs/verification/phase-00.md`.

## [0.1.0] - 2026-12-06 (Phase 0: Governance, Architecture & Skeleton)

### Added
- Initialized Git repository on `main`.
- Created modular monorepo structure: `frontend/`, `backend/`, `gateway/`, `mcp-servers/`, `agent-config/`, `skills/`, `tests/`, `evaluation/`, `scripts/`, `docs/`, `docs/reference/`, `docs/verification/`, `infra/`.
- Added persistent Antigravity workspace rules in `GEMINI.md` using the documented directory-based rule format.
- Added core project documentation: `README.md`, `PROJECT_SPEC.md`, `ARCHITECTURE.md`, `DEVELOPMENT_ROADMAP.md`, `SECURITY.md`, `TEST_PLAN.md`, `PROJECT_STATUS.md`, `CHANGELOG.md`.
- Added `.env.example`, `.gitignore`, and GitHub Actions CI workflow (`.github/workflows/ci.yml`).
- Added Windows-reproducible operational scripts (`scripts/start-dev.ps1`, `scripts/run-tests.ps1`, `scripts/reset-db.ps1`).
- Recorded missing Code Relay 5.0 PS-02 reference documents in `docs/reference/MISSING_REFERENCES.md` and verified TrueForge ecosystem facts in `docs/reference/TRUEFORGE_REFERENCE.md`.
- Added Phase 0 verification log in `docs/verification/PHASE_0_VERIFICATION.md`.
