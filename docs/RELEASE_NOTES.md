# Release Notes — AccessPilot AI 2.0 (`v0.9.0-rc1`)

**Release Date:** 2026-12-08  
**Team:** CTRL FREAKS (Code Relay 5.0 — IIT Bhubaneswar, Problem Statement 02)  
**Release Readiness:** **`CONDITIONAL GO`** (Zero open P0/P1 codebase defects; conditional on provisioning non-rate-limited LLM API quota to clear live external `429` limits)

---

## What Is Included in This Release

1. **TrueForge-Powered Multi-Agent Helpdesk Runtime (`gateway/`, `agent-config/`, `skills/`):**
   - Orchestrator (`accesspilot-helpdesk`) + 4 restricted specialists (`identity`, `guardian`, `resolution`, `incident`) running on pinned `@truefoundry/trueforge@0.188.0` and `@truefoundry/trueforge-sdk@0.188.0`.
   - Context compaction (`24,000` token default trigger), `largeToolResponse`, deferred MCP loading (`7` preloaded / `29` enabled tools), and 6 validated `SKILL.md` playbooks.
2. **Nexora System of Record & Deterministic Policy Firewall (`backend/`, `mcp-servers/`):**
   - FastAPI + SQLAlchemy + Alembic migrations (`34160a9869a5` -> `59451c139e23` -> `930030798ff1`) with synthetic enterprise seed (`100` employees, `300` leave balances, `12` tickets, `6` active policies).
   - Three Streamable-HTTP domain MCP servers (`nexora-hr-mcp`, `nexora-it-access-mcp`, `nexora-ticketing-mcp`).
   - Cryptographic `FirewallApprovalBridge` (`params_hash`, peer/admin JWT verification, atomic optimistic locking `[200, 409]`, single-use proof arming, and `FORBIDDEN_LLM_ARG_KEYS` tampering protection).
3. **Six Advanced Intelligence & Reliability Modules (`backend/app/core/`):**
   - Shadow Execution Engine (`SIM-*`), advisory AI Guardian (`GRD-*`), Time Machine Rollback (`TMJ-*`), Problem Radar scheduler/scanner, RootCause Intelligence (`RCA-*`), and tamper-evident Proof of Work receipts (`POW-*`).
4. **Enterprise Mission Control Frontend (`frontend/`):**
   - React 18 + TypeScript + Vite 6 + Tailwind CSS interface across 9 screens including Live Mission Control SSE, Execution DAG, HITL Approval Center, Shadow/Guardian/TimeMachine/Proof views, and Phase 8 Audit & Evaluation Dashboard (`419.42 kB` production bundle).
5. **Independent Adversarial Evaluation & CI/Deployment Packaging (`evaluation/`, `infra/`, `scripts/`, `.github/workflows/ci.yml`):**
   - 200-case separated evaluation dataset (`100 dev` + `100 held_out`), live adversarial probe suite (`ADV-01`–`ADV-13`), Docker deployment templates ([infra/DEPLOYMENT.md](../infra/DEPLOYMENT.md)), and secret scanner ([scripts/secret-scan.ps1](../scripts/secret-scan.ps1)).

---

## Measured Evaluation & Security Summary (Strictly Observed Counts)

- **Backend Unit, Integration & Adversarial Regression (`pytest`):** `45 / 45 PASS` (`0` failed, `0` skipped)
- **Live Browser & Gateway E2E Suites:** Playwright E2E **`4 / 4 PASS`** (`45.5s`, including live TrueForge `gemini-3-1-flash-lite` HITL pause -> DB unmutated -> Manager approve/resume -> SQLite verified); Gateway live tests **`2 / 2 PASS`** (`28.9s`)
- **Separated Benchmark (`100 dev` + `100 held_out` + `11 live`):** **`206 / 211 PASS`** (`200 / 200` deterministic + `6 / 11` live `gemini-3-1-flash-lite` pass; `5` multi-step live cases externally `429`-blocked by free-tier per-minute burst cap, `0` failed, `false_completion_claims = 0`, `duplicate_side_effects = 0`; latency `p50 = 27.68 ms`, `p95 = 149.44 ms`; `EVAL-SEC-001` `3/3` `consistency_rate = 1.0`, `EVAL-INC-001` `2/3`)
- **Live Stack Adversarial Audit (`ADV-01`–`ADV-13`):** `12 / 12` unblocked security/DB/session/rollback probes `PASS`
- **Frontend & MCP Checks:** `4 / 4` MCP `tsc --noEmit` `PASS`; Frontend ESLint `PASS`, Vitest `7 / 7 PASS`, `tsc --noEmit && vite build` `PASS`
- **Dependency & Secret Audits:** `0` vulnerabilities across `6` first-party Node workspaces (`npm audit`) & `12` pinned Python packages (`osv.dev`); `9 high` transitive upstream advisories inside pinned `@truefoundry/trueforge@0.188.0` mitigated via localhost-only binding; `0` secret leaks

---

## Demonstrated Capabilities vs. Future Roadmap

- **Demonstrated Today:** 4 full helpdesk workflows, mandatory native TrueForge Tool Approval, native specialist Sub-Agents, Context Engineering, domain MCP servers, Shadow/Guardian/TimeMachine/Radar/RootCause/Proof-of-Work intelligence, Mission Control UI, and deterministic/adversarial evaluation harness.
- **Configured / Future Roadmap Requiring External Providers or Hosting:**
  - Live Zep cross-session memory (`ZEP_API_KEY`) & Daytona/Linux Sandbox (`DAYTONA_API_KEY`) with `ACCESSPILOT_SKILLS_GIT_URL` skill mounting.
  - Billed non-rate-limited LLM API tier (`> 500` RPD) to clear the `11` blocked live TrueForge runs and stochastic `n=3` benchmark.
  - Managed PostgreSQL + hosted OIDC TrueForge deployment behind HTTPS reverse proxy ([infra/docker-compose.yml](../infra/docker-compose.yml)).
