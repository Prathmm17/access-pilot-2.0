# Phase 2 Independent QA & Security Audit Report (`phase-02.md`)

**Project:** AccessPilot AI 2.0 (Team CTRL FREAKS — Nexora Technologies Backend)  
**Audit Date:** 2026-12-06  
**Final Verdict:** **PASS** *(All 12 backend `pytest` tests passed after fixes; clean-DB Alembic migration `34160a9869a5`, reproducible 100-employee seed, before/after SQLite state inspection, server restart persistence, RBAC/impersonation isolation, and production guards verified.)*

---

## 1. Defects Found & Fixed During Independent Audit

| ID | Severity | Defect Identified | Fix Applied |
| :--- | :--- | :--- | :--- |
| **D-01** | **High** | `assert_can_decide_approval` (`backend/app/core/rbac.py`) allowed any `manager` (even in an unrelated department) AND `it_admin` to approve `manager`-scoped HR `leave_request` approvals. | Updated `assert_can_decide_approval` to verify `requester.manager_id == actor.id` for `manager` actors and restricted `manager`-level approvals to direct manager or `hr_admin` only (blocking unrelated managers and `it_admin` with `403`). |
| **D-02** | **High** | `get_current_employee` (`backend/app/core/security.py`) did not enforce a minimum token length on `INTERNAL_SERVICE_TOKEN` before `hmac.compare_digest`. | Added `len(settings.internal_service_token) >= 16` and `len(x_internal_service_token) >= 16` guards so an empty/short token configuration can never validate `X-Acting-User-Id`. |
| **D-03** | **Medium** | `GET /api/v1/permissions?employee_id=<other_id>` (`backend/app/api/routes/permissions.py`) silently ignored `employee_id` for non-privileged users instead of failing closed. | Updated endpoint to return `HTTP 403 Forbidden` whenever a non-`it_admin`/non-`auditor` explicitly queries another employee's `employee_id`. |
| **D-04** | **Medium** | Two-commit split between adapter mutations (`db.commit()`) and `save_idempotency` (`db.commit()`) in `tickets.py`, `leave.py`, `permissions.py`, and `approvals.py`. | Added `commit: bool = True` to write adapters (`commit=False` from idempotent routes) so domain writes, `ActionReceipt`, `AuditEvent`, and `IdempotencyRecord` commit atomically in a single SQLite transaction. |
| **D-05** | **Medium** | `resolve_test_failure_mode` (`backend/app/core/failure_injection.py`) silently returned `None` when `X-Test-Failure-Mode` was sent while failure injection was disabled or in `production`. | Updated `resolve_test_failure_mode` to fail closed with `HTTP 403 Forbidden` whenever `X-Test-Failure-Mode` is sent outside authorized `development`/`test` environments with `ENABLE_FAILURE_INJECTION=true`. |

---

## 2. Independent Verification Matrix & Observed Evidence

1. **Clean-DB Alembic Migration & Reproducible Seed:**
   - Executed `alembic upgrade head` (`34160a9869a5`) + `backend/scripts/seed.py` against a clean SQLite file (`data/phase2_audit.sqlite`), plus programmatic double-seed test (`test_clean_alembic_migration_and_idempotent_seed`).
   - Exact seeded row counts verified directly via `sqlite3`:
     `departments: 7`, `employees: 100`, `projects: 8`, `onboarding_records: 25`, `repo_workspaces: 6`, `slack_channels: 6`, `internal_dashboards: 5`, `role_definitions: 5`, `policy_documents: 6`, `permission_grants: 3`, `approval_requests: 2`, `leave_balances: 300`, `leave_requests: 1`, `it_tickets: 12`, `ticket_history: 12`, `service_health: 6`, `incident_logs: 3`, `agent_sessions: 1`, `execution_plans: 1`, `workflow_states: 1`, `action_receipts: 1`, `audit_events: 1`.
2. **Before-and-After SQLite State Inspection & Duplicate Protection (Live Uvicorn #1):**
   - Sent `POST /api/v1/tickets` twice with `Idempotency-Key: restart-audit-001`:
     `CREATED_TICKET: 201 345f84d9-8fc4-47c4-936b-f3790a08cfa1 DUPLICATE_REPLAY: 201 345f84d9-8fc4-47c4-936b-f3790a08cfa1 MATCH: true`
   - Direct SQLite counts after request & duplicate replay:
     `it_tickets: 13` (`+1`), `ticket_history: 13` (`+1`), `action_receipts: 2` (`+1`), `audit_events: 3` (`+1` login, `+1` ticket.create), `idempotency_records: 1` (`+1`).
3. **Persistence Across Server Restart (Live Uvicorn #1 Stopped -> Uvicorn #2 Started):**
   - Stopped Uvicorn #1 and started Uvicorn #2 on `127.0.0.1:8001` against the same SQLite DB:
     `AFTER_RESTART_GET: 200 345f84d9-8fc4-47c4-936b-f3790a08cfa1 NXR-TKT-B9102F Restart persistence check`.
4. **Auth, Impersonation, RBAC, Constraints & Failure Rollback (`pytest backend/tests -v`):**
   - **Total Executed:** **`12 passed, 0 failed`** (`3 warnings` from Starlette/Alembic library deprecations) in **`6.00s`**.
   - Verified:
     - Employee cannot impersonate another user via `X-Acting-User-Id` (`401` without valid internal token; Bearer token identity strictly overrides header).
     - Employee cannot approve own requests (`403`), unrelated manager (`NXR-0003`) & `it_admin` (`NXR-0012`) cannot approve `NXR-0020` leave (`403`).
     - Employee cannot read `/api/v1/audit/events` (`403`), other employee's `/permissions` (`403`), `/leave/balances` (`403`), `/employees/{id}` (`403`), or `/tickets/{id}` (`403`).
     - Mid-transaction failure (`RuntimeError` during `POST /api/v1/leave/requests`) rolled back cleanly with zero balance deduction or orphan `LeaveRequest`/`ActionReceipt`.
     - SQLite foreign-key `IntegrityError` raised on invalid `requester_id`.
     - Invalid inputs (`extra="forbid"`, `end_date < start_date`, missing repo target) rejected (`422`/`404`).
     - Failure injection (`X-Test-Failure-Mode`) returned `403` when `ENABLE_FAILURE_INJECTION=false`; `reset-db.ps1 -Force` exited `1` when `APP_ENV=production`; `seed_nexora_data` raised `RuntimeError` when `APP_ENV=production`.
