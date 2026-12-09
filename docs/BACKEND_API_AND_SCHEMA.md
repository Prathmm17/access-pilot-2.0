# Backend Schema, API Contracts & Synthetic Demo Users — Nexora Technologies

**Company:** Nexora Technologies *(100% synthetic/anonymized enterprise dataset)*  
**Stack:** FastAPI `0.162.0`, SQLAlchemy `2.1.6`, SQLite (WAL mode), Alembic `1.20.1`, Pydantic `2.14.1`, Argon2id (`argon2-cffi`), PyJWT (`2.15.1`)  
**Migration Revision:** `34160a9869a5` (`backend/alembic/versions/34160a9869a5_initial_nexora_schema.py`)

---

## 1. Synthetic Demo Accounts (Local Dev/Test Only)

All accounts use `.example` synthetic email addresses and Argon2id-hashed passwords in SQLite:

| Role | Employee Code | Email | Password | Capabilities |
| :--- | :--- | :--- | :--- | :--- |
| `employee` | `NXR-0020` | `employee.demo@nexora.example` | `NexoraDemo!Emp2026` | Self-service directory, policies, own leave balances/requests, own IT tickets, permission requests. |
| `manager` | `NXR-0002` | `manager.demo@nexora.example` | `NexoraDemo!Mgr2026` | Employee capabilities + direct-report leave/detail visibility and team leave approvals. |
| `hr_admin` | `NXR-0008` | `hr.admin@nexora.example` | `NexoraDemo!Hr2026` | Full employee directory, onboarding updates, all leave balances/approvals, audit events. |
| `it_admin` | `NXR-0012` | `it.admin@nexora.example` | `NexoraDemo!It2026` | Ticket updates, permission approvals/revocations, service health updates, audit events. |
| `auditor` | `NXR-0016` | `auditor.demo@nexora.example` | `NexoraDemo!Aud2026` | Read-only compliance visibility across audit events, grants, approvals, tickets, and leave. |

*(Remaining 95 synthetic employees `NXR-0001`..`NXR-0100` span 7 departments (`ENG`, `PLAT`, `SEC`, `HR`, `FIN`, `PROD`, `CS`) with `active`, `onboarding`, `on_leave`, and `offboarding` statuses.)*

---

## 2. Database Schema Overview (21 Tables)

| Domain | Tables |
| :--- | :--- |
| **Organization & Onboarding** | `departments`, `employees`, `projects`, `project_assignments`, `onboarding_records` |
| **Enterprise Systems & Ops** | `repo_workspaces`, `slack_channels`, `internal_dashboards`, `service_health`, `incident_logs` |
| **Governance & Security** | `role_definitions`, `policy_documents` (versioned), `permission_grants` (temporary expiry supported), `approval_requests`, `audit_events`, `idempotency_records` |
| **HR & IT Helpdesk** | `leave_balances`, `leave_requests`, `it_tickets`, `ticket_history` |
| **Agent Workflow Tracking** | `agent_sessions`, `execution_plans`, `workflow_states`, `action_receipts` |

---

## 3. API Contracts (`/api/v1`)

All endpoints except `GET /healthz` and `POST /api/v1/auth/login` require either:
- `Authorization: Bearer <jwt_token>`, **or**
- Verified server-side `X-Internal-Service-Token` + `X-Acting-User-Id` (never accepted from untrusted callers).

| Group | Method & Path | Access / RBAC | Mutation / Behavior |
| :--- | :--- | :--- | :--- |
| **Health** | `GET /healthz` | Public | Verifies SQLite `SELECT 1`. |
| **Auth** | `POST /api/v1/auth/login` | Public | Verifies Argon2id hash, blocks `offboarding`, issues HS256 JWT, writes `AuditEvent`. |
| **Auth** | `GET /api/v1/auth/me` | Authenticated | Returns active employee profile. |
| **Employees** | `GET /api/v1/employees` | Authenticated | Filter by `department_id`, `role`, `status`, `search`, `limit`, `offset`. |
| **Employees** | `GET /api/v1/employees/{employee_id}` | Self, Manager (direct reports), `hr_admin`, `it_admin`, `auditor` | Returns profile + project assignments (`403` otherwise). |
| **Onboarding** | `GET /api/v1/employees/{employee_id}/onboarding` | Same sensitive scope | Returns onboarding checklist record. |
| **Onboarding** | `PATCH /api/v1/employees/{employee_id}/onboarding` | `hr_admin`, `it_admin` | Optimistic `expected_version` check (`409` on stale). |
| **Policies** | `GET /api/v1/policies`, `GET /api/v1/policies/{policy_code}` | Authenticated | Lists active or all policy versions. |
| **Systems** | `GET /api/v1/systems/repos`, `/slack-channels`, `/dashboards` | Authenticated | Read-only catalog of Nexora repos, Slack channels, and dashboards. |
| **Permissions** | `GET /api/v1/permissions` | Own grants (`it_admin`/`auditor` see all) | Lists `PermissionGrant` records. |
| **Permissions** | `POST /api/v1/permissions/requests` | Authenticated (`Idempotency-Key` supported) | Validates target exists, creates `pending_approval` grant + `ApprovalRequest` + `ActionReceipt` + `AuditEvent`. |
| **Permissions** | `POST /api/v1/permissions/{grant_id}/revoke` | `it_admin` | Revokes grant + writes `ActionReceipt` & `AuditEvent`. |
| **Leave** | `GET /api/v1/leave/balances`, `GET /api/v1/leave/requests` | Self, Manager (direct reports), `hr_admin`, `auditor` | Least-privilege scoped reads (`403` otherwise). |
| **Leave** | `POST /api/v1/leave/requests` | Authenticated (`Idempotency-Key` supported) | Reserves `pending_days`, creates `LeaveRequest` + `ApprovalRequest` + `ActionReceipt`. |
| **Tickets** | `GET /api/v1/tickets`, `GET /api/v1/tickets/{id}`, `/{id}/history` | Requester, Assignee, `it_admin`, `hr_admin`, `auditor` | Scoped reads (`403` otherwise). |
| **Tickets** | `POST /api/v1/tickets` | Authenticated (`Idempotency-Key` supported) | Persists `ITTicket`, `TicketHistory`, `ActionReceipt`, `AuditEvent`. |
| **Tickets** | `PATCH /api/v1/tickets/{ticket_id}` | `it_admin`, `hr_admin` | Optimistic `expected_version` check + appends `TicketHistory`. |
| **Approvals** | `GET /api/v1/approvals` | Scoped by role/team | Lists pending and decided approvals. |
| **Approvals** | `POST /api/v1/approvals/{approval_id}/decision` | `manager`, `hr_admin`, `it_admin` (`Idempotency-Key` supported) | Enforces `actor.id != requester_id` (no self-approval), matching `required_role`, `expected_version`, and atomically settles leave/permission adapters. |
| **Services** | `GET /api/v1/services/health`, `GET /api/v1/services/incidents` | Authenticated | Reads Nexora service health and incident logs. |
| **Services** | `PATCH /api/v1/services/health/{service_name}` | `it_admin` | Optimistic `expected_version` update + `AuditEvent`. |
| **Audit & Workflows** | `GET /api/v1/audit/events` | `auditor`, `it_admin`, `hr_admin` | `403` for `employee` and `manager`. |
| **Workflows** | `GET /api/v1/workflows/sessions`, `POST /api/v1/workflows/sessions` | Scoped to actor (`auditor`/admins see all) | Persists `AgentSessionRecord`, `ExecutionPlan`, `WorkflowState`, and `ActionReceipt` rows. |

---

## 4. Controlled Test-Only Failure Injection & Reproducible Reset

- **Failure Injection:** Only active when `APP_ENV` is `development`/`test` **and** `ENABLE_FAILURE_INJECTION=true`. Controlled via `X-Test-Failure-Mode` header:
  - `timeout` (`504`), `rate_limit` (`429` + `Retry-After: 30`), `duplicate_request` (`409`), `stale_record` (`409`), `service_failure` (`503`), `partial_workflow_failure` (`502` after persisting Step 1 receipt + partial failure audit event).
- **Reproducible Windows Commands:**
  - Reset & seed DB: `powershell -ExecutionPolicy Bypass -File .\scripts\reset-db.ps1 -Force`
  - Start backend: `powershell -ExecutionPolicy Bypass -File .\scripts\start-backend.ps1`
  - Run tests: `powershell -ExecutionPolicy Bypass -File .\scripts\run-tests.ps1`
