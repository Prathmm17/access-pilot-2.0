# AccessPilot AI 2.0 — Code Relay 5.0 Demonstration Script (Max 3 Minutes)

**Target Runtime:** Total <= **2:55**  
**Accounts Used (Synthetic Seeded Data):**
- **Employee:** `employee.demo@nexora.example` / `NexoraDemo!Emp2026`
- **IT Administrator:** `it.admin@nexora.example` / `NexoraDemo!It2026`
- **Manager / HR Reviewer (for Leave HITL live demo):** `hr.manager@nexora.example` / `NexoraDemo!Hr2026`
- **Evaluator / Auditor (optional):** `auditor.demo@nexora.example` / `NexoraDemo!Aud2026`

> [!IMPORTANT]
> **Pre-Flight Before Recording:**
> 1. `.env` defaults to `GEMINI_MODEL_ID=gemini-3.1-flash-lite` (`google-gemini/gemini-3-1-flash-lite`, preserving `gemini-flash-lite-latest` fallback) which executes live TrueForge tool-calling cleanly on the free tier. Wait ~15s between multi-step prompts to avoid per-minute free-tier burst throttling (or use a higher-RPM key).
> 2. Reset synthetic database and verify stack health:
>    ```powershell
>    powershell -ExecutionPolicy Bypass -File .\scripts\reset-db.ps1 -Force
>    ```
>    Start Backend (`:8000`), MCPs (`:8793–8795`), TrueForge (`:8790`), Gateway (`:8080`), run `bootstrap-trueforge.ps1`, and open UI at `http://127.0.0.1:5173`.

---

## Timeline & Narration Cues

### 0:00–0:20 — Problem Framing & Employee Sign-In
- **Screen:** Login View -> Employee Role Dashboard (`employee.demo@nexora.example`).
- **Action:** Sign in as `employee.demo@nexora.example` (`Nexora Engineering`).
- **Voiceover:** *"Internal IT and HR helpdesks suffer from dangerous extremes: slow ticket queues or unsafe chatbots that bypass permissions. AccessPilot AI 2.0 pairs the official TrueForge agent runtime with a deterministic Policy Firewall and Enterprise Mission Control UI."*

### 0:20–0:45 — Preflight: Shadow Simulation & Guardian Review
- **Screen:** Open **Request Center** -> select **Temporary Access Grant** (`repo`, `nexora/core-api`, `write`, `is_temporary=true`, `8h`), or inspect **Shadow & Guardian**.
- **Action:** Trigger **Shadow Simulation** (`SIM-*`) first (and show over-privileged `standing admin` warning + safer least-privilege alternative + `mutated_live_state: false`).
- **Show:** Zero live database mutations (`Shadow Execution`), followed by advisory **AI Guardian (`GRD-*`)** policy citations (`POL-IT-ACCESS`) and risk scoring.

### 0:45–1:15 — Live Genuine Employee Request & Autonomous Planning
- **Screen:** **Live Agent Mission Control** + **Execution Graph**.
- **Action:** Send a crisp single-turn HITL prompt (verified reliably inside Gemini's free-tier per-minute quota during live Playwright Test 4 & Gateway E2E):  
  `"Please call hr_submit_leave_request directly for annual leave from 2026-12-28 to 2026-12-29 (16 hours) with reason 'End of year family travel', and include my current open IT tickets check via ticketing_list_my_tickets if needed."`  
  *(Or for temporary IT access with a higher-RPM key: `"I need temporary 8-hour read access to nexora/sec-policies for our Q4 audit, and check my current open IT tickets."`)*
- **Show:**
  1. **Autonomous Plan:** Orchestrator (`accesspilot-helpdesk`) initiates workflow plan across **2+ tools / data sources** (`hr_submit_leave_request` via `nexora-hr-mcp` and `ticketing_list_my_tickets` via `nexora-ticketing-mcp`, with `nexora-it-access-mcp` available for access grants).
  2. **Native HITL Pause:** Execution automatically **PAUSES** on `firewall.approval_pending` (`tool.approval_required`) with a cryptographic `FirewallApprovalBridge`. Emphasize: **DB `leave_requests` / `permission_grants` still has zero committed live mutation yet!**

### 1:15–1:50 — Cross-User RBAC Separation & Native Human Approval
- **Screen:** Attempt self-approval -> Sign out -> Sign in as `hr.manager@nexora.example` (or `it.admin@nexora.example` for access grants) -> **Human Approval Center**.
- **Action:**
  1. Show that `employee.demo` cannot self-approve (`403` blocked).
  2. Sign in as `hr.manager@nexora.example` (`it.admin@nexora.example` for IT grants) -> open **Human Approval Center**.
  3. Inspect attached Shadow simulation / policy recommendation, parameters hash, and policy version (`POL-HR-LEAVE` / `POL-IT-ACCESS`), then click **Approve** (`expected_version: 1`).
  4. Show **Mission Control / Execution Graph** resuming TrueForge (`user.tool_approval` allow) with single-use proof consumption (`status: consumed`) and the leave/grant record persisting cleanly in SQLite (`verified` DB state).

### 1:50–2:25 — Intentionally Injected Recoverable Failure & Safe Recovery
- **Screen:** **Mission Control** (Admin fault-injection drill) & **Time Machine + Proof of Work**.
- **Action:**
  1. As `it.admin`, trigger an intentionally injected failure drill (`X-Test-Failure-Mode: silent_noop` or `timeout` in dev/test fault mode) -> show Proof-of-Work (`POW-*`) catching `verification_result: mismatch` (preventing false completion claims!) OR `timeout` leaving DB consistent (`0` partial corruptions).
  2. Open **Time Machine**, view the `TMJ-*` journal entry for a reversible grant, click **Propose Rollback** -> approve & execute compensation -> inspect `verified: true` (`PermissionGrant.status` verified `'revoked'` directly in DB) and repeat rollback blocked cleanly (`409`).

### 2:25–2:55 — Independent Post-Action Verification, Proof Receipt & Actionable Report
- **Screen:** **Time Machine & Proof of Work** -> **Audit Logs & Evaluation**.
- **Action:**
  1. Open the final `POW-*` Proof of Work receipt for the approved workflow: point to `before_state`, `after_state`, `human_approval_evidence`, `receipt_hash`, and `independent_db_verification: true`.
  2. Click **Download Benchmark / Eval JSON & CSV** on **Audit & Evaluation** (`< 2 min` operator readability: clear pass/fail counts, latency `p50`/`p95`, and active capability posture).
- **Closing Voiceover:** *"AccessPilot AI 2.0 plans autonomously across multiple MCP servers, pauses before every irreversible change, recovers safely from injected faults, and proves every DB state change with cryptographic audit receipts."*
