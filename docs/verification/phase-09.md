# Phase 9 Verification Report — Release Engineering, Clean Checkout & Submission Readiness

**Phase:** 9 (Release Engineering, Reproducible Deployment & Code Relay 5.0 Prep)  
**Verified Date:** 2026-12-09  
**Base Code Commit:** `b072157f1178903efbc398f1bda949bf51559d7f`  
**Verdict:** **`CONDITIONAL GO`** (see [FINAL_RELEASE_AUDIT.md](../FINAL_RELEASE_AUDIT.md) for blocker status & manual submission items)

---

## 1. Reproducible Windows Setup & Clean-Checkout Verification

1. **Isolated Clean Clone (`%TEMP%\ap_clean_verify` of commit `b072157f1178903efbc398f1bda949bf51559d7f`):**
   - `powershell -ExecutionPolicy Bypass -File .\scripts\start-dev.ps1 -CheckOnly` -> **PASS** (`All 7 npm lockfiles and backend/requirements.txt present`; clean clone properly lacks `.env` until user creates from `.env.example`).
   - `powershell -ExecutionPolicy Bypass -File .\scripts\secret-scan.ps1` -> **PASS** (`Zero leaked secrets, tracked .env/SQLite DBs, or frontend leaks detected` across `239` git-tracked + `209` source files + `18` frontend artifacts).
   - `python -m pytest backend/tests -q` -> **PASS** (`45 passed, 3 warnings in 36.11s` using isolated temp SQLite via Alembic/seed fixture).
2. **Full Workspace Suite (`scripts/run-tests.ps1`):**
   - Backend `pytest`: `45 passed` (`36.96s`)
   - All `4` MCP servers (`healthcheck-mcp`, `nexora-hr-mcp`, `nexora-it-access-mcp`, `nexora-ticketing-mcp`): `tsc --noEmit` exit `0`
   - Gateway (`@truefoundry/trueforge-sdk@0.188.0`): `tsc --noEmit`, `tsc`, `tsx --test tests/*.test.ts` -> **`2 passed, 0 failed`** (`21.60s`, live HITL pause/approve/resume verified on `google-gemini/gemini-3-1-flash-lite`)
   - Frontend (`vite@^6.0.6`): `eslint .` PASS, `vitest run` (`7 passed`, `2.50s`), `tsc --noEmit && vite build` (`dist/assets/index-DFZCKO5F.js 419.42 kB`)
3. **Live Browser E2E (`npm.cmd --prefix frontend run test:e2e`):**
   - **`4 passed, 0 failed` (`45.5s`)** against live `:5173`, `:8080`, `:8790`, `:8000` (includes Test 4 live TrueForge HITL flow persisted cleanly to SQLite).
4. **Full Benchmark (`evaluation/results/full_eval_report.json`):**
   - **`206 PASS / 0 FAIL / 5 BLOCKED / 0 SKIPPED`** out of `211` (`200/200` deterministic + `6/11` live `gemini-3-1-flash-lite`; `5/11` throttled by free-tier per-minute burst limit; `p50=27.68 ms`, `p95=149.44 ms`).

---

## 2. TrueForge Capability Readiness Matrix

- **Verified Active Core Capabilities (4):**
  1. `#1 Native Tool Approval (HITL)` — Cryptographic `FirewallApprovalBridge` + Gateway `/api/gateway/approvals/:id/decide` + TrueForge `user.tool_approval` (`2/2` Gateway & Test 4 Playwright E2E pass).
  2. `#2 Native Sub-Agents` — Orchestrator `accesspilot-helpdesk` (`01m95xcfzkwwmtd36d0rm2387c`) + 4 specialists (`identity`, `guardian`, `resolution`, `incident`) bootstrapped with `google-gemini/gemini-3-1-flash-lite`.
  3. `#4 Context Engineering` — Compaction (`24000`), `largeToolResponse`, deferred MCP loading (`7` preloaded / `22` deferred), bounded pagination (`1200` chars).
  4. `#5 MCP Tools` — `3` Streamable-HTTP MCP servers (`29` tools across `:8793–8795`) active live; `6` `SKILL.md` files authored & schema-validated (runtime mounting requires sandbox/Git HTTPS URL).
- **Documented Offline/Blocked Capabilities (2):** `#3 Memory (Zep)` & `#6 Sandbox (Daytona/Linux)` implemented cleanly in adapter/bootstrap code and fail-closed `BLOCKED` without external API keys / Linux host.

---

## 3. Release Hygiene & Deliverables Status

- **Repository Secrets & Links:** `secret-scan.ps1` `0` issues; markdown link audit `158` checked, `0` broken.
- **Deployment Limitations:** `infra/docker-compose.yml` & [infra/DEPLOYMENT.md](../../infra/DEPLOYMENT.md) keep TrueForge localhost/internal-only and document free-tier hosting constraints without creating fake hosted mocks.
- **Submission Package Prepared:** [README.md](../../README.md), [DEMO_SCRIPT.md](../DEMO_SCRIPT.md) (`<= 3:00` live script), [HACKATHON_SUBMISSION_CONTENT.md](../HACKATHON_SUBMISSION_CONTENT.md), [SUBMISSION_CHECKLIST.md](../SUBMISSION_CHECKLIST.md), [RELEASE_NOTES.md](../RELEASE_NOTES.md). Manual organizer-template PDF exports (`<= 10` slides deck + `AgentCard_CTRL_FREAKS.pdf`), `<= 3:00` video recording, and authorized `git push` remain before portal upload.
