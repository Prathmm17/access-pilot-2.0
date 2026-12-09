# Test & Evaluation Plan — AccessPilot AI 2.0

**Team:** CTRL FREAKS  
**Version:** 0.1.0 (Phase 0 Baseline)

> [!NOTE]
> Per engineering rules, test results and accuracy metrics are NEVER fabricated. This document defines the verification gates to be implemented and executed across Phases 0–4.

---

## 1. Testing Pyramid & Coverage Scope

| Layer | Location | Target Stack | Focus |
| :--- | :--- | :--- | :--- |
| **Phase 0 Baseline Checks** | `scripts/run-tests.ps1`, `.github/workflows/ci.yml` | PowerShell / GitHub Actions | Repository structure validation, required docs present, no `.env` committed, YAML/JSON syntax checks. |
| **Backend Unit & API Tests** | `backend/tests/`, `tests/` | `pytest`, `httpx` / FastAPI `TestClient` | Auth/JWT validation, RBAC denial (`403`), Alembic migrations, ticket & approval state machine, audit log immutability. |
| **MCP & Gateway Contract Tests** | `tests/`, `gateway/`, `mcp-servers/` | `pytest`, Vitest / TypeScript | Schema validation, verified TrueForge OpenAPI contract compliance, HITL pause/resume state synchronization. |
| **Security & Abuse Tests** | `tests/security/` | `pytest` | Cross-user data access attempts, self-approval attempts, prompt-injection payload handling, secret-exposure checks. |
| **Frontend Component & E2E Tests** | `frontend/` | Vitest, TypeScript (`tsc --noEmit`), Playwright | Build integrity, chat/ticket/approval UI flows, zero secrets in `dist/` bundle. |
| **AI Evaluation Harness** | `evaluation/` | Python evaluation scripts + 200-case separated synthetic suite | Deterministic backend/security/concurrency evaluation (`100 dev` + `100 held_out`), intent classification, live TrueForge Gateway integration, `n=3` stochastic consistency, chaos fault/restart resilience, and JSON/CSV benchmark reporting (`evaluation/reports/`). |

---

## 2. Mandatory Negative & Security Test Cases (Phases 1–8)

1. **Unauthorized Access (`401`/`403`):** Employee A requests Employee B's leave balance or private HR ticket -> MUST be rejected by `backend/` and `mcp-servers/`.
2. **Self-Approval Rejection (`403`):** Requester attempts to approve their own HITL access request -> MUST be rejected by `backend/`.
3. **LLM Bypass Attempt:** Simulated tool call carrying spoofed `role="it_admin"` in tool arguments -> MUST be ignored in favor of server-verified session identity.
4. **Unapproved Mutation Guard:** Attempting to execute a privileged provisioning action without an `approved` record in `backend/` -> MUST fail closed.
5. **Frontend Bundle Secret Scan:** Built `frontend/dist/` inspected for absence of server keys/tokens.

---

## 3. Reproducible Execution (Windows)

All tests are executed via `powershell -ExecutionPolicy Bypass -File .\scripts\run-tests.ps1`, secret hygiene is scanned via `powershell -ExecutionPolicy Bypass -File .\scripts\secret-scan.ps1`, and the Phase 8 benchmark suite runs via `python -m evaluation.run_eval --mode deterministic|live|full` (documented in `.github/workflows/ci.yml` and `docs/verification/`).  
Every phase completion requires recording **actual observed command outputs** in `docs/verification/`.
