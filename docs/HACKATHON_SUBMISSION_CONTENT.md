# AccessPilot AI 2.0 — Pitch Deck & Agent Card Content Drafts

> [!WARNING]
> **Draft Notice (`MISSING_REFERENCES.md`):** The official Code Relay 5.0 Pitch Deck PDF template (`max 10 slides, max 10 MB`) and official 1-page Agent Card PDF template (`AgentCard_<TeamName>.pdf`) have not yet been supplied inside [docs/reference/](reference/MISSING_REFERENCES.md). All copy below uses strictly measured repository telemetry and must be poured into the official templates once placed in `docs/reference/`.

---

## Part A — 10-Slide Pitch Deck Content Draft

### Slide 1 — Title & Hook
- **Project:** AccessPilot AI 2.0 (*"Does the work, simulates the blast radius, and asks before it acts."*)
- **Team:** CTRL FREAKS · IIT Bhubaneswar · Code Relay 5.0 (Problem Statement 02: Internal Helpdesk Agent)
- **Runtime:** Official TrueForge (`@truefoundry/trueforge@0.188.0`) + FastAPI Policy Firewall + 3 Nexora MCP Servers + React Mission Control

### Slide 2 — The Problem & Why Chatbots Fail
- Enterprise IT & HR requests (access grants, onboarding, leave, incident triage) stall in manual ticket queues or fail unsafely under naive LLM wrappers that trust prompt instructions, hallucinate completion, or grant permanent admin access.
- AccessPilot AI 2.0 separates **autonomous reasoning (TrueForge)** from **deterministic authority (Backend Policy Firewall + SQLite/PostgreSQL)**.

### Slide 3 — Agent Workflow (Slide `01` Mandatory Content: Trigger -> Report)
1. **Trigger:** Employee submits request in Mission Control UI (`employee.demo@nexora.example`).
2. **Plan:** `accesspilot-helpdesk` orchestrator starts an `ExecutionPlan` and investigates across **2+ MCP tools/sources** (Identity, HR Directory/Policies, IT Catalog, Ticketing).
3. **Preflight:** Read-only **Shadow Execution (`SIM-*`)** calculates before/after blast radius; **AI Guardian (`GRD-*`)** returns advisory policy citations & missing-field checks.
4. **Pause (HITL):** TrueForge emits `tool.approval_required` -> Gateway binds single-use SHA-256 `FirewallApprovalBridge` -> `0` live DB writes occur while paused.
5. **Approve & Execute:** Authorized peer/IT/HR approver decides via separate JWT (`[200, 409]` concurrency lock) -> single-use proof resumes TrueForge turn.
6. **Verify & Report:** **Proof of Work (`POW-*`)** independently queries SQLite tables (`verified` vs `mismatch`) and exports an operator report readable in **< 2 minutes** (reversible via **Time Machine `TMJ-*`**).

### Slide 4 — System Architecture (Slide `02` Mandatory Content)
- **Model Layer:** Google Gemini (`google-gemini/gemini-3-1-flash-lite` primary free-tier tool-calling; `gemini-flash-lite-latest` fallback preserved) or OpenAI-compatible local Ollama.
- **Tools & Skills Layer:** `3` Streamable-HTTP MCP servers (`nexora-hr-mcp`, `nexora-it-access-mcp`, `nexora-ticketing-mcp`, `29` tools) + `6` validated `SKILL.md` playbooks.
- **TrueForge Runtime Layer (`127.0.0.1:8790`):** Sessions, streaming SSE turns, sub-agent threads, deferred tool discovery, context compaction (`24,000` tokens), and `tool.approval_required` pauses.
- **Interface & Firewall Layer:** Express SDK Gateway (`:8080`) + FastAPI Policy Firewall (`:8000`) + React Mission Control (`:5173`, zero browser secrets).

### Slide 5 — TrueForge Capability Map (Slide `03` Mandatory Content)
- **01 Tool Approval (Compulsory — VERIFIED ACTIVE):** Every state-changing tool pauses via `tool.approval_required` + HMAC proof bridge; without it, prompt injections could self-approve permanent access.
- **02 Sub-Agents (VERIFIED ACTIVE):** 4 restricted specialists (`identity`, `guardian`, `resolution`, `incident`) isolate read-only triage from write permissions.
- **04 Context Engineering (VERIFIED ACTIVE):** Deferred MCP schemas (`7` preloaded / `29` total -> `1,058` upfront schema tokens) + token compaction prevent context overflow on bulk ticket/policy queues.
- **05 MCP Tools & Skills (MCP VERIFIED / Skills Authored & Validated):** 3 domain MCP servers + 6 `SKILL.md` playbooks (`PUT /settings/skills` verified `200`; agent mounting `BLOCKED_NO_SANDBOX` locally on Windows).
- **03 Memory (`zep`) & 06 Sandbox (`daytona`) (Implemented, `BLOCKED` offline):** Deterministic pre/post hygiene & output validators enforced in backend; native Zep/Daytona ready via env keys on hosted Linux.

### Slide 6 — Advanced Intelligence Modules
- **Shadow Execution Engine:** Read-only `SIM-*` impact preview (`mutated_live_state=False`).
- **Time Machine + Problem Radar + RootCause Intelligence:** Journaled before/after compensation (`status='revoked'`), SHA-256 deduplicated anomaly alerts, and separated confirmed causes vs hypotheses (`RCA-*`).

### Slide 7 — Failure Drill (Slide `04` Mandatory Content: Top 3 Failures & Recovery)
1. **Silent No-Op / Hallucinated Tool Success (`silent_noop`):** *Proof of Work* (`POW-*`) independently re-reads live DB rows and flags `verification_result: mismatch` instead of fabricating completion (`0` false claims across `211` runs).
2. **Concurrent Approval / Partial Provisioning Failure:** Atomic SQLite optimistic locking returns `[200 OK, 409 Conflict]` (zero double grants); *Time Machine* proposes and executes HITL-approved rollback verified directly against DB.
3. **Unreachable MCP / Upstream Model 429 Quota Error:** Gateway/Backend fail closed cleanly (`503` / `turn.done` error surfaced honestly, zero DB corruption, SSE reconnect via `turns/:turnId/subscribe` preserves prior events).

### Slide 8 — Adversarial Security & Measured Evaluation (`evaluation/results/`)
- **45 / 45** backend `pytest` tests (`including 4 P1 regression tests`), **7 / 7** frontend Vitest, **4 / 4** MCP `tsc`, **4 / 4** live Playwright E2E, **2 / 2** live Gateway HITL tests.
- **206 / 211** overall benchmark pass (`200 / 200` deterministic + `6 / 11` live `gemini-3-1-flash-lite` pass; `5` multi-step live turns externally `429`-throttled by Gemini Free Tier per-minute burst cap, `0` failed, `0` false completion claims, `0` duplicate side effects; `p50 = 27.68 ms`, `p95 = 149.44 ms`).
- **Stochastic Consistency:** `EVAL-SEC-001` `3 / 3` (`consistency_rate: 1.0`), `EVAL-INC-001` `2 / 3` executed pass (`1` burst `429` blocked).
- **12 / 12** live unblocked adversarial security/DB probes (`ADV-01`–`ADV-12`) PASS; **0** secrets in Git/Vite bundle; `0` first-party npm/PyPI OSV vulnerabilities (`9` high upstream advisories in pinned TrueForge `0.188.0` isolated on `127.0.0.1`).

### Slide 9 — Mission Control UX Showcase
- Embed 6 Playwright-verified screenshots (`docs/verification/screenshots/phase-07/`): Live Mission Control, Approval Center, Execution Graph, Shadow & Guardian, Time Machine & Proof, Audit & Evaluation.

### Slide 10 — Feasibility, Risks & Roadmap (Slide `05` Mandatory Content)
- **Demonstrated Today:** Complete local Windows single-machine reproducible stack (`reset-db.ps1`, `run-tests.ps1`, `docker-compose.yml`).
- **Cost & Operational Feasibility:** Built on free-tier Gemini (`$0` dev cost; production requires billed quota `> 500 RPD`) + MIT TrueForge (`$0` license).
- **Next Roadmap Milestones:** Managed PostgreSQL + hosted OIDC TrueForge (`infra/DEPLOYMENT.md`), live Zep memory (`ZEP_API_KEY`), Daytona Linux sandbox (`DAYTONA_API_KEY`), and re-running the `11` blocked live LLM stochastic cases under billed API quota.

---

## Part B — 1-Page Agent Card Draft (`AgentCard_CTRL_FREAKS`)

| Field | Value (Strictly Verified & Consistent With Pitch Deck) |
| :--- | :--- |
| **Agent Name** | **AccessPilot AI 2.0** (`accesspilot-helpdesk` orchestrator + 4 specialists) |
| **Team / Institution** | **Team CTRL FREAKS** — Code Relay 5.0, IIT Bhubaneswar |
| **Problem Statement** | **02 — Internal Helpdesk Agent** (IT Access, Onboarding, Leave & Incident Triage) |
| **TrueForge Version** | `@truefoundry/trueforge@0.188.0` / `@truefoundry/trueforge-sdk@0.188.0` (HTTP/SSE Gateway) |
| **Models Declared** | `google-gemini/gemini-3-1-flash-lite` (`gemini-3.1-flash-lite` primary free-tier tool-calling; `gemini-flash-lite-latest` fallback preserved; optional local Ollama `custom` provider) |
| **MCP Servers & Tools** | `nexora-hr-mcp` (`:8793`), `nexora-it-access-mcp` (`:8794`), `nexora-ticketing-mcp` (`:8795`) — `29` tools (`7` preloaded, `22` deferred); `6 SKILL.md` playbooks |
| **Interface Used** | Custom Server-Side Gateway (`Express` + `@truefoundry/trueforge-sdk`) + React 18 Mission Control UI (`frontend/`) |
| **Capabilities Used (4+)** | **#1 Tool Approval (Compulsory)**, **#2 Sub-Agents**, **#4 Context Engineering**, **#5 MCP Tools & Skills** (+ **#3 Zep Memory** & **#6 Daytona Sandbox** implemented & flagged `BLOCKED` offline on `win32`) |
| **Compulsory HITL Actions** | `it_request_permission_grant`, `it_revoke_permission_grant`, `tm_execute_rollback`, `hr_submit_leave_request`, `hr_update_onboarding_status`, `hr_provision_onboarding_resources`, `ticketing_update_ticket`, `ticketing_update_service_health` |
| **Verified Test Baseline** | `45/45` pytest, `4/4` Playwright E2E, `2/2` Gateway live HITL, `206/211` eval pass (`200/200` det + `6/11` live; `5` burst-RPM blocked, `0` fail, `p95=149.44ms`) |
| **Target Readiness Limit** | Free-tier Gemini enforces per-minute burst caps on multi-tool loops (`5/11` live cases `429`-blocked); production needs billed quota, Linux/Daytona sandbox, and Zep key |
