# Development Roadmap — AccessPilot AI 2.0

Each phase has strict entry/exit criteria. Future phases must not be implemented prematurely before current phase checks pass and `PROJECT_STATUS.md` + `CHANGELOG.md` are updated.

---

## Phase 0 — Governance, Architecture & Monorepo Skeleton *(Current — Completed)*
- **Goals:** Establish engineering rules, repository layout, documentation, security posture, CI skeleton, and reproducible Windows scripts.
- **Deliverables:**
  - Git repository initialized on `main`
  - Monorepo folders (`frontend/`, `backend/`, `gateway/`, `mcp-servers/`, `agent-config/`, `skills/`, `tests/`, `evaluation/`, `scripts/`, `docs/`, `infra/`)
  - Persistent Antigravity rules (`GEMINI.md`)
  - Core docs (`README.md`, `PROJECT_SPEC.md`, `ARCHITECTURE.md`, `SECURITY.md`, `TEST_PLAN.md`, `DEVELOPMENT_ROADMAP.md`, `PROJECT_STATUS.md`, `CHANGELOG.md`)
  - `.env.example`, `.gitignore`, `.github/workflows/ci.yml`
  - Missing references log (`docs/reference/MISSING_REFERENCES.md`) & TrueForge verification notes (`docs/reference/TRUEFORGE_REFERENCE.md`)
- **Exit Gate:** All Phase 0 files verified, scripts pass Phase 0 checks, Git initial state clean.

---

## Phase 1 — TrueForge Verification, Backend Foundation & Synthetic Seed Data
- **Goals:**
  - Reconcile official Code Relay 5.0 PS-02 guidelines once placed in `docs/reference/`.
  - Install/boot official TrueForge server locally and capture `docs/reference/trueforge-openapi.json`.
  - Initialize `backend/` (FastAPI, SQLAlchemy, SQLite, Alembic) with core models: `users`, `sessions_meta`, `tickets`, `access_requests`, `approvals`, `audit_logs`, `kb_articles`.
  - Implement JWT/session authentication, independent RBAC middleware, structured JSON logging, and deterministic synthetic seed data.
- **Exit Gate:** Alembic migrations apply cleanly, Windows `reset-db.ps1` + backend `pytest` unit/RBAC tests pass, and TrueForge OpenAPI schema is verified.

---

## Phase 2 — Gateway & Enterprise IT/HR MCP Servers
- **Goals:**
  - Implement `gateway/` using verified `@truefoundry/trueforge-sdk` and captured OpenAPI types.
  - Build `mcp-servers/` (IT Helpdesk MCP & HR Helpdesk MCP) with strict Pydantic/Zod schemas, read-only KB/policy search, and backend-enforced HITL approval gates for mutations.
  - Author `agent-config/` manifests and `skills/` playbooks for IT & HR workflows.
- **Exit Gate:** End-to-end agent turn executes through TrueForge -> MCP -> `backend/`, pausing on sensitive actions and enforcing RBAC denials independently of LLM output.

---

## Phase 3 — Helpdesk & Approver Frontend (`frontend/`)
- **Goals:**
  - Scaffold React + TypeScript + Vite + Tailwind CSS app.
  - Integrate `@truefoundry/trueforge-ui` (or verified TrueForge gateway stream adapter) for the employee chat interface with citations and status badges.
  - Build Ticket Tracker, Approver HITL Inbox (approve/reject with rationale), and Audit Log Viewer.
- **Exit Gate:** Frontend typecheck, build, and Playwright/UI integration checks pass; zero secrets in client bundle.

---

## Phase 4 — Evaluation Harness, Security Hardening & Demo Readiness
- **Goals:**
  - Build synthetic golden evaluation suite in `evaluation/` (KB citation accuracy, tool selection, RBAC enforcement, prompt injection resistance, HITL trigger rate).
  - Run full security review against `SECURITY.md` checklist and verify Windows one-command startup/reset.
  - Record verified test outputs and real evaluation metrics in `docs/verification/`.
- **Exit Gate:** Full CI suite passes; zero critical/high security findings; reproducible hackathon demo verified end-to-end.
