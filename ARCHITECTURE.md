# System Architecture — AccessPilot AI 2.0

**Version:** 0.1.0 (Phase 0 Baseline)  
**Runtime Engine:** Official TrueForge (`truefoundry/trueforge`)

---

## 1. Architectural Principles

1. **TrueForge as Single Agent Runtime:** All LLM reasoning loops, session/turn state, context compaction, skill loading, MCP tool dispatch, and HITL pause/resume checkpoints run through the official TrueForge runtime.
2. **Google Antigravity = Dev Tooling Only:** Antigravity is used to author, test, and verify code in this repository. Production runtime has zero dependency on Antigravity.
3. **Independent Backend Enforcement:** `backend/` (FastAPI) is the authoritative policy, authentication, approval-state, and system-of-record layer. Even if an LLM is tricked via prompt injection into requesting a restricted action, `backend/` and `mcp-servers/` reject unauthorized calls deterministically.
4. **Zero Frontend Secrets:** `frontend/` talks only to `backend/` and `gateway/` using scoped user session tokens—never directly to LLM providers or privileged internal secrets.

---

## 2. High-Level Component Diagram

```text
+-------------------------------------------------------------------+
|                   frontend/ (React + Vite + Tailwind)             |
|  - Employee Helpdesk Chat (TrueForge UI SDK / Gateway Stream)     |
|  - Ticket & Request Tracker                                       |
|  - HITL Approver Console & Audit Viewer                           |
+---------------------------------+---------------------------------+
                                  | HTTPS / REST / SSE (User JWT)
                                  v
+-------------------------------------------------------------------+
|             backend/ (FastAPI + SQLAlchemy + SQLite + Alembic)    |
|  - Auth & RBAC Enforcement (employee / approver / auditor)        |
|  - Ticket, Leave, Access Request & Audit Log System of Record     |
|  - HITL Approval Policy Gate & Synthetic KB Store                 |
+-----------------+---------------------------------+---------------+
                  | Internal Service Token          ^
                  v                                 | Tool Callbacks
+-----------------------------------+               | (Validated Identity)
|    gateway/ (TrueForge Adapter)   |               |
|  - Official @truefoundry/         |               |
|    trueforge-sdk + HTTP Client    |               |
|  - Session/Turn Proxy & Identity  |               |
|    Context Propagation            |               |
+-----------------+-----------------+               |
                  | TrueForge HTTP API              |
                  v                                 |
+-------------------------------------------------------------------+
|        Official TrueForge Runtime (@truefoundry/trueforge)        |
|  - Agent Configs (agent-config/) & Skills (skills/)               |
|  - Reasoning Loop, Session Persistence, HITL Pause/Resume         |
|  - Model Provider Routing (configured via server env secrets)     |
+---------------------------------+---------------------------------+
                                  | MCP Protocol
                                  v
+-------------------------------------------------------------------+
|               mcp-servers/ (IT & HR MCP Tool Servers)             |
|  - it-helpdesk-mcp: KB search, ticket ops, gated access/MFA tools |
|  - hr-helpdesk-mcp: policy search, scoped leave lookup, HR queue  |
+-------------------------------------------------------------------+
```

---

## 3. Repository Module Responsibilities

| Directory | Stack / Tech | Responsibility |
| :--- | :--- | :--- |
| `frontend/` | React, TypeScript, Vite, Tailwind CSS | Helpdesk chat UI, ticket dashboard, HITL approval inbox, audit log viewer. |
| `backend/` | Python 3.13, FastAPI, SQLAlchemy, SQLite, Alembic | Auth/RBAC, enterprise IT/HR database models, migrations, approval state machine, audit log API. |
| `gateway/` | Node.js / TypeScript (`@truefoundry/trueforge-sdk`) | Verified bridge between `backend/`/`frontend/` and the TrueForge server HTTP/SSE API; injects authenticated user context without leaking secrets. |
| `mcp-servers/` | MCP servers (IT & HR) | Exposes typed, schema-validated enterprise tools to TrueForge; calls `backend/` with service auth + user context and enforces read vs. HITL-gated write boundaries. |
| `agent-config/` | Declarative agent manifests & policies | TrueForge agent definitions, system instructions, tool allowlists, and approval policy flags. |
| `skills/` | Modular helpdesk skill playbooks | Structured IT/HR runbooks loaded by TrueForge agents (e.g., VPN triage, access provisioning, leave policy lookup). |
| `evaluation/` | Python evaluation runner & synthetic datasets | Automated test cases for policy grounding, RBAC denial, prompt injection resistance, and HITL trigger accuracy. |
| `tests/` | `pytest` / integration & security tests | Contract, RBAC, approval-gate, and end-to-end verification tests. |
| `infra/` | Docker / compose / local runtime config | Reproducible local multi-service topology (TrueForge server + backend + gateway + MCP servers). |

---

## 4. TrueForge Integration Contract (Pending OpenAPI Capture)

Per [TRUEFORGE_REFERENCE.md](docs/reference/TRUEFORGE_REFERENCE.md):
- TrueForge runs as a Node.js/TypeScript server (`npx @truefoundry/trueforge` or containerized release) exposing REST/SSE routes under `/api/*`, OpenAPI schema at `/api/openapi.json`, and health check at `/healthz`.
- Because `trueforge` is a TypeScript/Node.js ecosystem package (`@truefoundry/trueforge-core`, `@truefoundry/trueforge-sdk`, `@truefoundry/trueforge-ui`) rather than a PyPI package, `gateway/` acts as the dedicated TypeScript SDK integration layer, while `backend/` communicates via verified HTTP contracts.
- **Rule:** Exact endpoint paths and payload schemas MUST be captured from the live OpenAPI schema (`docs/reference/trueforge-openapi.json`) in Phase 1 before writing gateway client calls.

---

## 5. Human-in-the-Loop (HITL) Approval Data Flow

1. Employee submits a sensitive request (e.g., *"Grant me read access to Finance-BI"* or *"Reset MFA for my account"*).
2. TrueForge invokes the corresponding MCP tool in `mcp-servers/`.
3. Sensitive tools are marked as approval-required in **both** TrueForge (`agent-config/`) **and** `backend/` policy enforcement:
   - TrueForge pauses the turn at a HITL approval checkpoint.
   - `backend/` persists a `PendingApproval` record tied to the authenticated requester, requested tool, arguments hash, and session/turn ID.
4. An authorized `approver` reviews the request in the Approvals UI (`frontend/` -> `backend/`).
5. `backend/` verifies the approver's RBAC role (rejecting self-approval or unauthorized roles with HTTP 403), records the decision in `audit_logs`, and signals `gateway/` to resume/reject the TrueForge approval checkpoint.
6. Only upon verified approval does the state-changing action execute and update the ticket/audit status.
