import sqlite3
from pathlib import Path
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
import pytest
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import sessionmaker
from app.core.config import Settings, get_settings
from app.core.security import create_access_token, hash_password
from app.db.base import Base
from app.db.seed import seed_nexora_data
from app.db.session import create_db_engine, get_db
from app.main import create_app
from app.models.employees import Employee
from app.models.governance import ApprovalRequest, AuditEvent, PermissionGrant
from app.models.hr_it import ITTicket, LeaveBalance, LeaveRequest, TicketHistory
from app.models.workflows import ActionReceipt
from tests.conftest import auth_headers


def test_clean_alembic_migration_and_idempotent_seed(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    db_path = tmp_path / "clean_alembic.sqlite"
    db_url = f"sqlite:///{db_path.as_posix()}"
    monkeypatch.setenv("APP_ENV", "test")
    monkeypatch.setenv("DATABASE_URL", db_url)
    get_settings.cache_clear()

    alembic_cfg = Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))
    alembic_cfg.set_main_option("sqlalchemy.url", db_url)
    command.upgrade(alembic_cfg, "head")

    settings = get_settings()
    engine = create_db_engine(settings)
    SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)

    with SessionLocal() as db:
        first = seed_nexora_data(db, settings=settings)
        assert first["employees"] == 100
        second = seed_nexora_data(db, settings=settings)
        assert second == {"already_seeded": 1, "employees": 100}

    with sqlite3.connect(db_path) as conn:
        fk_enabled = conn.execute("PRAGMA foreign_keys").fetchone()
        assert fk_enabled is not None
        emp_count = conn.execute("SELECT COUNT(*) FROM employees").fetchone()[0]
        bal_count = conn.execute("SELECT COUNT(*) FROM leave_balances").fetchone()[0]
        assert emp_count == 100
        assert bal_count == 300

    engine.dispose()
    get_settings.cache_clear()


def test_impersonation_and_cross_manager_isolation(client: TestClient, test_settings: Settings) -> None:
    emp_h = auth_headers(client, "employee.demo@nexora.example", "NexoraDemo!Emp2026")
    it_h = auth_headers(client, "it.admin@nexora.example", "NexoraDemo!It2026")
    hr_h = auth_headers(client, "hr.admin@nexora.example", "NexoraDemo!Hr2026")

    emps = client.get("/api/v1/employees?limit=50", headers=hr_h).json()
    other_emp = next(e for e in emps if e["employee_code"] == "NXR-0025")
    other_mgr = next(e for e in emps if e["employee_code"] == "NXR-0003")

    # 1. Employee cannot impersonate another employee via X-Acting-User-Id
    spoof_no_tok = client.get(
        "/api/v1/auth/me",
        headers={"X-Acting-User-Id": other_emp["id"]},
    )
    assert spoof_no_tok.status_code == 401

    spoof_with_bearer = client.get(
        "/api/v1/auth/me",
        headers={**emp_h, "X-Acting-User-Id": other_emp["id"]},
    )
    assert spoof_with_bearer.status_code == 200
    assert spoof_with_bearer.json()["employee_code"] == "NXR-0020"

    # 2. Employee cannot read another employee's permissions explicitly
    assert (
        client.get(
            f"/api/v1/permissions?employee_id={other_emp['id']}",
            headers=emp_h,
        ).status_code
        == 403
    )

    # 3. Employee submits leave -> only direct manager (NXR-0002) or hr_admin can approve;
    #    unrelated manager (NXR-0003) and it_admin (NXR-0012) MUST get 403
    lr = client.post(
        "/api/v1/leave/requests",
        headers=emp_h,
        json={
            "leave_type": "annual",
            "start_date": "2026-12-28",
            "end_date": "2026-12-28",
            "reason": "Year-end break",
        },
    )
    assert lr.status_code == 201
    appr_id = lr.json()["approval_request_id"]

    other_mgr_token = create_access_token(
        subject_id=other_mgr["id"],
        role=other_mgr["role"],
        employee_code=other_mgr["employee_code"],
        settings=test_settings,
    )
    other_mgr_h = {"Authorization": f"Bearer {other_mgr_token}"}

    assert (
        client.post(
            f"/api/v1/approvals/{appr_id}/decision",
            headers=other_mgr_h,
            json={"decision": "approved", "reason": "Cross-team spoof", "expected_version": 1},
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/api/v1/approvals/{appr_id}/decision",
            headers=it_h,
            json={"decision": "approved", "reason": "IT admin cannot approve HR leave", "expected_version": 1},
        ).status_code
        == 403
    )


def test_before_after_db_state_and_failed_transaction_rollback(
    test_settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    engine = create_db_engine(test_settings)
    Base.metadata.create_all(bind=engine)
    TestingSession = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)
    with TestingSession() as db:
        seed_nexora_data(db, settings=test_settings)

    app = create_app()

    def _override_db():
        s = TestingSession()
        try:
            yield s
        except Exception:
            s.rollback()
            raise
        finally:
            s.close()

    app.dependency_overrides[get_db] = _override_db
    app.dependency_overrides[get_settings] = lambda: test_settings

    with TestClient(app) as c:
        emp_h = auth_headers(c, "employee.demo@nexora.example", "NexoraDemo!Emp2026")
        mgr_h = auth_headers(c, "manager.demo@nexora.example", "NexoraDemo!Mgr2026")

        with TestingSession() as db:
            emp = db.scalar(select(Employee).where(Employee.employee_code == "NXR-0020"))
            assert emp is not None
            bal_before = db.scalar(
                select(LeaveBalance).where(
                    LeaveBalance.employee_id == emp.id,
                    LeaveBalance.leave_type == "annual",
                )
            )
            assert bal_before is not None
            rem_before = bal_before.remaining_days
            pend_before = bal_before.pending_days
            lr_count_before = db.scalar(select(func.count()).select_from(LeaveRequest)) or 0
            rcpt_count_before = db.scalar(select(func.count()).select_from(ActionReceipt)) or 0

        # Simulate mid-transaction failure while saving idempotency record
        def _boom(*_args, **_kwargs):
            raise RuntimeError("Simulated DB commit failure")

        monkeypatch.setattr("app.api.routes.leave.save_idempotency", _boom)
        with pytest.raises(RuntimeError, match="Simulated DB commit failure"):
            c.post(
                "/api/v1/leave/requests",
                headers={**emp_h, "Idempotency-Key": "atomic-fail-001"},
                json={
                    "leave_type": "annual",
                    "start_date": "2026-12-23",
                    "end_date": "2026-12-24",
                    "reason": "Rollback test",
                },
            )
        monkeypatch.undo()

        # Verify SQLite state rolled back cleanly (zero orphan deduction or receipt!)
        with TestingSession() as db:
            bal_after_fail = db.scalar(
                select(LeaveBalance).where(
                    LeaveBalance.employee_id == emp.id,
                    LeaveBalance.leave_type == "annual",
                )
            )
            assert bal_after_fail is not None
            assert bal_after_fail.remaining_days == rem_before
            assert bal_after_fail.pending_days == pend_before
            assert (db.scalar(select(func.count()).select_from(LeaveRequest)) or 0) == lr_count_before
            assert (db.scalar(select(func.count()).select_from(ActionReceipt)) or 0) == rcpt_count_before

        # Now execute valid write + manager approval and verify exact DB state delta
        ok_lr = c.post(
            "/api/v1/leave/requests",
            headers={**emp_h, "Idempotency-Key": "atomic-ok-001"},
            json={
                "leave_type": "annual",
                "start_date": "2026-12-23",
                "end_date": "2026-12-24",
                "reason": "Confirmed leave",
            },
        )
        assert ok_lr.status_code == 201
        appr_id = ok_lr.json()["approval_request_id"]
        c.post(
            f"/api/v1/approvals/{appr_id}/decision",
            headers=mgr_h,
            json={"decision": "approved", "reason": "Approved", "expected_version": 1},
        )

        with TestingSession() as db:
            bal_final = db.scalar(
                select(LeaveBalance).where(
                    LeaveBalance.employee_id == emp.id,
                    LeaveBalance.leave_type == "annual",
                )
            )
            assert bal_final is not None
            assert bal_final.remaining_days == rem_before - 2.0
            assert bal_final.pending_days == pend_before
            assert (db.scalar(select(func.count()).select_from(LeaveRequest)) or 0) == lr_count_before + 1

            # Verify FK constraint enforcement in SQLite
            bad_ticket = ITTicket(
                ticket_code="NXR-BAD-FK",
                operation_id="op-bad-fk",
                requester_id="nonexistent-employee-id",
                category="software",
                priority="low",
                status="open",
                title="Bad FK",
                description="Must fail FK",
            )
            db.add(bad_ticket)
            with pytest.raises(IntegrityError):
                db.flush()
            db.rollback()

    app.dependency_overrides.clear()
    engine.dispose()


def test_invalid_inputs_and_disabled_failure_injection(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    db_file = tmp_path / "prod_guard.sqlite"
    monkeypatch.setenv("APP_ENV", "development")
    monkeypatch.setenv("DATABASE_URL", f"sqlite:///{db_file.as_posix()}")
    monkeypatch.setenv("JWT_SECRET_KEY", "dev-only-synthetic-jwt-secret-key-min-32-chars")
    monkeypatch.setenv("ENABLE_FAILURE_INJECTION", "false")
    get_settings.cache_clear()
    settings = get_settings()

    engine = create_db_engine(settings)
    Base.metadata.create_all(bind=engine)
    TS = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)
    with TS() as db:
        seed_nexora_data(db, settings=settings)

    app = create_app()
    app.dependency_overrides[get_settings] = lambda: settings

    def _ov():
        s = TS()
        try:
            yield s
        finally:
            s.close()

    app.dependency_overrides[get_db] = _ov

    with TestClient(app) as c:
        emp_h = auth_headers(c, "employee.demo@nexora.example", "NexoraDemo!Emp2026")

        # Failure injection header MUST be rejected (403) when ENABLE_FAILURE_INJECTION=false
        fi_res = c.post(
            "/api/v1/tickets",
            headers={**emp_h, "X-Test-Failure-Mode": "timeout"},
            json={
                "category": "software",
                "priority": "low",
                "title": "Blocked injection",
                "description": "Should return 403 when disabled.",
            },
        )
        assert fi_res.status_code == 403

        # Invalid extra field -> 422
        bad_extra = c.post(
            "/api/v1/tickets",
            headers=emp_h,
            json={
                "category": "software",
                "priority": "low",
                "title": "Valid title",
                "description": "Valid description",
                "role": "it_admin",
            },
        )
        assert bad_extra.status_code == 422

        # Invalid end_date < start_date -> 422
        bad_dates = c.post(
            "/api/v1/leave/requests",
            headers=emp_h,
            json={
                "leave_type": "annual",
                "start_date": "2026-12-25",
                "end_date": "2026-12-20",
                "reason": "Backwards dates",
            },
        )
        assert bad_dates.status_code == 422

        # Unknown permission target -> 404
        bad_perm = c.post(
            "/api/v1/permissions/requests",
            headers=emp_h,
            json={
                "resource_type": "repo",
                "resource_id": "nexora/nonexistent-repo",
                "permission_level": "read",
                "justification": "Testing missing target validation",
            },
        )
        assert bad_perm.status_code == 404

    app.dependency_overrides.clear()
    engine.dispose()
    get_settings.cache_clear()
