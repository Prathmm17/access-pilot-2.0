# AccessPilot AI 2.0 — Engineering & Workspace Rules

These persistent workspace rules govern all development in **AccessPilot AI 2.0** (Team **CTRL FREAKS**, Code Relay 5.0 at IIT Bhubaneswar — Problem Statement 02: Internal Helpdesk Agent).

## 1. Runtime & Architecture Boundary

- **Official Production Runtime:** The autonomous helpdesk agent MUST be powered by the official **TrueForge** runtime (`truefoundry/trueforge`, runnable via `@truefoundry/trueforge` / `@truefoundry/trueforge-sdk` / `@truefoundry/trueforge-ui` and its HTTP API).
- **Development Environment Only:** Google Antigravity is the development environment and coding assistant—NEVER the production agent runtime.
- **No Custom Agent Loops:** Never replace TrueForge with a custom LLM orchestration loop (`while` loops calling model APIs directly for tool execution, homegrown context compaction, or custom session/approval state machines).

## 2. Truthfulness, Verification & Documentation Integrity

- **Never Fabricate Output:** Never fabricate API endpoints, SDK signatures, tool outputs, execution logs, test results, or accuracy/evaluation metrics.
- **Verify External SDKs First:** Always verify external SDKs, packages, and APIs against official documentation, installed package manifests, or live OpenAPI schemas (`GET /api/openapi.json` on a running TrueForge server) before writing integration code.
- **Record Missing References:** If official hackathon guidelines or external specifications are missing from `docs/reference/`, explicitly document the gap in `docs/reference/MISSING_REFERENCES.md` instead of inventing requirements.
- **Maintain Living Docs:** Update `PROJECT_STATUS.md` and `CHANGELOG.md` after every completed phase.

## 3. Security, Privacy & Authorization

- **No Frontend Secrets:** Never expose API keys, signing secrets, internal tokens, or provider credentials to `frontend/` or browser bundles (`VITE_*` variables must contain public configuration only).
- **Synthetic Data Only:** Use synthetic or anonymized enterprise IT/HR data only. Never commit real employee PII, real credentials, or `.env` files.
- **Backend-Enforced Authorization:** Enforce authentication, RBAC, and tenant/user scoping independently in `backend/`, `gateway/`, and `mcp-servers/`. Never trust LLM decisions, prompt instructions, or client-supplied role claims for authorization.
- **Human-in-the-Loop (HITL) Approvals:** Require explicit human approval (via TrueForge approval checkpoints and backend policy gates) for sensitive or state-changing operations (e.g., password/MFA resets, access grants, software provisioning, leave/payroll-affecting HR actions, ticket escalation/closure with external side effects).
- **Never Disable Security Checks:** Never bypass, weaken, or comment out auth checks, input validation, CORS restrictions, or security tests to make tests pass.

## 4. Code Quality & Scope Discipline

- **Approved Tech Stack:**
  - `frontend/`: React, TypeScript, Vite, Tailwind CSS (plus official `@truefoundry/trueforge-ui` where verified)
  - `backend/`: FastAPI, SQLAlchemy, SQLite, Alembic (strict Pydantic v2 schemas and type annotations)
  - `gateway/` & `mcp-servers/`: Official TrueForge HTTP/SDK integration and MCP protocol servers
- **Strict Engineering Standards:** Write modular, single-purpose code with strict typing, explicit input/output validation, structured JSON logging, and explicit error handling.
- **Phase Discipline:** Do not implement unrelated future phases prematurely. Complete and verify the current phase before moving to the next.
- **Preserve Working Behavior:** Preserve previously working functionality and regression tests across changes.
- **Windows Reproducibility:** Maintain reproducible startup, test, and reset commands for Windows in `scripts/` (PowerShell scripts avoiding execution-policy blockers where possible, e.g. invoking `npm.cmd` and `python`).
