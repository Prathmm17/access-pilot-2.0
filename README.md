# AccessPilot AI 2.0

**Autonomous Enterprise IT & HR Internal Helpdesk Agent**  
Built by **Team CTRL FREAKS** for **Code Relay 5.0** at **IIT Bhubaneswar** (*Problem Statement 02: Internal Helpdesk Agent*).

> [!NOTE]
> **Readiness Status (`CONDITIONAL GO`):** Core engineering, RBAC, Policy Firewall, HITL approval, Shadow Execution, AI Guardian, Time Machine rollback, Proof-of-Work, and Mission Control UI workflows are operational and verified (`45/45` pytest, `4/4` live Playwright E2E, `2/2` live Gateway HITL, `206/211` evaluation pass across `200/200` deterministic + `6/11` live `gemini-3-1-flash-lite` runs, `12/12` live adversarial probes, `7/7` frontend unit tests, `4/4` MCP typechecks). Remaining external blockers are the `5/11` free-tier per-minute burst-throttled live scenarios and the pending official Unstop Pitch Deck/Agent Card templates + recorded demo video ([FINAL_RELEASE_AUDIT.md](docs/FINAL_RELEASE_AUDIT.md)).

---

## 1. Architecture Overview

AccessPilot AI 2.0 pairs the official **TrueForge** (`@truefoundry/trueforge@0.188.0`) autonomous runtime with a deterministic **FastAPI System of Record**, **Streamable-HTTP MCP Servers**, a **Server-Side Gateway**, and an **Enterprise Mission Control React UI**:

```mermaid
flowchart LR
    UI["Enterprise Mission Control UI<br/>(React + Vite :5173)"] -->|Bearer JWT + SSE| GW["AccessPilot Gateway<br/>(Express + TrueForge SDK :8080)"]
    UI -->|Bearer JWT| API["Nexora System of Record<br/>(FastAPI + SQLite/Postgres :8000)"]
    GW -->|Server-Side Only| TF["TrueForge Runtime v0.188.0<br/>(Localhost 127.0.0.1:8790)"]
    TF -->|Sub-Agents + Context Compaction| SUB["Specialists:<br/>Identity · Guardian · Resolution · Incident"]
    TF -->|MCP Streamable HTTP + x-tfg-mcp-headers| MCP["Nexora Domain MCP Servers<br/>HR (:8793) · IT Access (:8794) · Ticketing (:8795)"]
    MCP -->|Service Token + Bridge Proof| FW["Deterministic Policy Firewall<br/>(/api/v1/firewall/*)"]
    FW --> DB[("SQLite / PostgreSQL<br/>Policies · Grants · Leaves · Journals · PoW")]
    API --> DB
```

**Core Trust Boundary Rules:**
- **Zero Production Secrets in Browser:** `frontend/` receives only `VITE_API_BASE_URL` and `VITE_GATEWAY_BASE_URL`.
- **LLM Never Enforces Auth or Approves Itself:** Backend & Gateway verify JWT identities, RBAC roles, active employee eligibility, optimistic-lock `expected_version`, and single-use HMAC-bound `FirewallApprovalBridge` tokens independently of LLM prompts.
- **Standalone TrueForge Stays Localhost-Only (`127.0.0.1:8790`):** Shared/internet deployments must use hosted authenticated TrueForge behind a private network (see [infra/DEPLOYMENT.md](infra/DEPLOYMENT.md)).

---

## 2. Key Capabilities (Demonstrated vs. Configurable Providers)

| Capability | Status | Details |
| :--- | :--- | :--- |
| **4 End-to-End Multi-Step Helpdesk Workflows** | **Demonstrated** | Access Management (`POL-IT-ACCESS`), Employee Onboarding (`POL-SEC-ONBOARD`), Leave Management (`POL-HR-LEAVE`), IT Incident & Ticket Triage (`POL-IT-INCIDENT`). |
| **Native TrueForge Tool Approval + Policy Firewall** | **Demonstrated** | Pauses sensitive tools (`tool.approval_required`), binds parameters via SHA-256 `params_hash`, requires distinct peer/admin JWT + optimistic lock (`[200, 409]` race-safe), and blocks self/replay/tampered execution. |
| **TrueForge Sub-Agents & Context Engineering** | **Demonstrated** | Orchestrator (`accesspilot-helpdesk`) delegates to 4 specialist agents with deferred MCP discovery (`7` preloaded / `29` enabled tools), bounded cursor pagination, and automatic token compaction. |
| **Shadow Execution Engine (Module 1)** | **Demonstrated** | Pure read-only before/after impact simulation (`SIM-*`) computing escalation risk, policy violations, and safer least-privilege alternatives with zero DB mutation. |
| **AI Guardian Advisor (Module 2)** | **Demonstrated** | Specialist review grounded in Shadow simulation and active policies (`GRD-*`), strictly advisory (`advisory_only=True`). |
| **Time Machine Rollback (Module 3)** | **Demonstrated** | Captures before/after `ActionJournalEntry` (`TMJ-*`), proposes compensations, enforces HITL approval, verifies post-rollback DB state, and rejects irreversible or stale-version actions (`409`). |
| **Problem Radar & RootCause Intelligence (Modules 4–5)** | **Demonstrated** | Deduplicated anomaly detection (expiring grants, inactive users with access, onboarding gaps) and multi-source incident correlation separating confirmed causes from ranked hypotheses (`RCA-*`). |
| **Proof of Work Receipts (Module 7)** | **Demonstrated** | Generates tamper-evident `POW-*` receipts by independently re-reading live database tables (`verified`, `partial`, `no_mutations_recorded`, or `mismatch` on injected `silent_noop` faults). |
| **Native Memory (`zep`) & Sandbox (`daytona`) / Skill Mounting** | **Configurable (`BLOCKED` Offline)** | Implemented in [trueforgeClient.ts](gateway/src/trueforgeClient.ts) + [memory_hygiene.py](backend/app/core/memory_hygiene.py) + [sandbox_validator.py](backend/app/core/sandbox_validator.py); blocked locally without `ZEP_API_KEY`, `DAYTONA_API_KEY` (or Linux host), and Git remote URL ([TRUEFORGE_CAPABILITY_MAP.md](docs/TRUEFORGE_CAPABILITY_MAP.md)). |

---

## 3. Mission Control UI Screenshots (Phase 7 Playwright Capture)

| Live Agent Mission Control | HITL Approval Center | Execution DAG & Timeline |
| :---: | :---: | :---: |
| ![Mission Control](docs/verification/screenshots/phase-07/09-mission-control-live.png) | ![Approval Center](docs/verification/screenshots/phase-07/08-approval-center-it-admin.png) | ![Execution Graph](docs/verification/screenshots/phase-07/10-execution-graph.png) |
| **Shadow & Guardian Review** | **Time Machine & Proof of Work** | **Audit Logs & Phase 8 Eval** |
| ![Shadow & Guardian](docs/verification/screenshots/phase-07/11-shadow-guardian.png) | ![Time Machine & Proof](docs/verification/screenshots/phase-07/13-timemachine-proof.png) | ![Audit & Eval](docs/verification/screenshots/phase-07/14-audit-evaluation.png) |

---

## 4. Reproducible Windows Setup & Startup

### Prerequisites
- Windows PowerShell, Python `3.13+`, Node.js `>= 22.14.0`, `npm`, Git.
- Lockfiles & pinned dependencies are verified across all `7` Node workspaces (`package-lock.json`) and [backend/requirements.txt](backend/requirements.txt).

### 4.1 Installation & Database Initialization
```powershell
# 1. Create environment file from clean template (never commit .env)
Copy-Item .env.example .env
# Edit .env server-side values (set GEMINI_API_KEY or LOCAL_LLM_BASE_URL, strong JWT_SECRET_KEY & INTERNAL_SERVICE_TOKEN)

# 2. Install Python & Node workspace dependencies (run npm installs outside sandbox if needed)
python -m pip install -r backend/requirements.txt
npm.cmd --prefix infra/trueforge ci
npm.cmd --prefix gateway ci
npm.cmd --prefix frontend ci
npm.cmd --prefix mcp-servers/healthcheck-mcp ci
npm.cmd --prefix mcp-servers/nexora-hr-mcp ci
npm.cmd --prefix mcp-servers/nexora-it-access-mcp ci
npm.cmd --prefix mcp-servers/nexora-ticketing-mcp ci

# 3. Verify environment + lockfiles + reset synthetic Nexora SQLite DB (100 employees, 300 leave balances, 12 tickets)
powershell -ExecutionPolicy Bypass -File .\scripts\start-dev.ps1 -CheckOnly
powershell -ExecutionPolicy Bypass -File .\scripts\reset-db.ps1 -Force
```

### 4.2 Running the Complete Stack Locally
Open PowerShell terminals from the repository root (or launch each as a background job):
```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\start-backend.ps1      # FastAPI on http://127.0.0.1:8000
powershell -ExecutionPolicy Bypass -File .\scripts\start-mcp-servers.ps1  # HR (:8793), IT Access (:8794), Ticketing (:8795)
powershell -ExecutionPolicy Bypass -File .\scripts\start-trueforge.ps1    # TrueForge v0.188.0 on http://127.0.0.1:8790
powershell -ExecutionPolicy Bypass -File .\scripts\start-gateway.ps1      # Gateway SDK bridge on http://127.0.0.1:8080
powershell -ExecutionPolicy Bypass -File .\scripts\bootstrap-trueforge.ps1 # Registers MCPs, model provider, orchestrator + 4 specialists
powershell -ExecutionPolicy Bypass -File .\scripts\start-frontend.ps1     # Mission Control UI on http://127.0.0.1:5173
```

See [docs/TRUEFORGE_INTEGRATION.md](docs/TRUEFORGE_INTEGRATION.md) and [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md) for custom `SKILL.md` registration, model/memory/sandbox provider setup, synthetic demo accounts, and the 3-minute live demo walkthrough.

---

## 5. Verification, Security & Measured Phase 8 Results

```powershell
# Run full automated regression suite (Backend pytest + 4 MCP typechecks + Gateway + Frontend lint/Vitest/build)
powershell -ExecutionPolicy Bypass -File .\scripts\run-tests.ps1

# Run repository, git-tracked, frontend dist bundle & dataset-isolation secret scanner
powershell -ExecutionPolicy Bypass -File .\scripts\secret-scan.ps1

# Run separated 200-case evaluation suite (deterministic, live, or full)
python -u -m evaluation.run_eval --mode full
```

**Latest Verified Numbers ([phase-08.md](docs/verification/phase-08.md) & [audit_summary.md](evaluation/results/audit_summary.md)):**
- **Backend Tests:** `45 / 45 PASS` (`pytest`, zero skipped)
- **MCP TypeScript Checks:** `4 / 4 PASS`
- **Frontend:** ESLint `PASS`, Vitest `7 / 7 PASS`, `tsc --noEmit && vite build` `PASS` (`419.42 kB`)
- **200-Case Separated Evaluation (`100 dev` + `100 held_out`):** `200 / 200` deterministic cases `PASS` (`p50 = 23.38 ms`, `p95 = 97.62 ms`, `0` false completion claims, `0` duplicate side effects); `11 / 11` live TrueForge LLM cases externally `BLOCKED` by Google Gemini Free-Tier `500` RPD `429` quota.
- **Live Stack Adversarial Audit (`ADV-01`–`ADV-13`):** `12 / 12` unblocked security/DB/session probes `PASS`, `1` live LLM probe `BLOCKED` (`429`).
- **Dependency & Secret Audits:** `0` vulnerabilities across all `6` first-party Node workspaces (`npm audit`) and `12` pinned Python packages (`osv.dev`); `9 high` transitive upstream advisories inside pinned `@truefoundry/trueforge@0.188.0` mitigated by `127.0.0.1` loopback binding; `0` leaked secrets.

---

## 6. Key Project & Submission Documents

- **Demo Walkthrough (<= 3 min):** [docs/DEMO_SCRIPT.md](docs/DEMO_SCRIPT.md)
- **Hackathon Pitch Deck & Agent Card Drafts:** [docs/HACKATHON_SUBMISSION_CONTENT.md](docs/HACKATHON_SUBMISSION_CONTENT.md)
- **Submission Checklist:** [docs/SUBMISSION_CHECKLIST.md](docs/SUBMISSION_CHECKLIST.md)
- **Release Notes:** [docs/RELEASE_NOTES.md](docs/RELEASE_NOTES.md)
- **Deployment & Hosting Limitations:** [infra/DEPLOYMENT.md](infra/DEPLOYMENT.md)
- **TrueForge Setup & Capability Map:** [docs/TRUEFORGE_INTEGRATION.md](docs/TRUEFORGE_INTEGRATION.md) · [docs/TRUEFORGE_CAPABILITY_MAP.md](docs/TRUEFORGE_CAPABILITY_MAP.md)
- **Governance & Specs:** [PROJECT_SPEC.md](PROJECT_SPEC.md) · [ARCHITECTURE.md](ARCHITECTURE.md) · [SECURITY.md](SECURITY.md) · [TEST_PLAN.md](TEST_PLAN.md) · [PROJECT_STATUS.md](PROJECT_STATUS.md) · [CHANGELOG.md](CHANGELOG.md)
