from fastapi.testclient import TestClient
import pytest
from app.core.config import Settings
from app.db.seed import seed_nexora_data
from tests.conftest import auth_headers


def test_unauthenticated_and_bad_credentials_fail_closed(client: TestClient) -> None:
    assert client.get("/api/v1/auth/me").status_code == 401
    assert client.get("/api/v1/employees").status_code == 401
    assert client.get("/api/v1/audit/events").status_code == 401

    bad_login = client.post(
        "/api/v1/auth/login",
        json={"email": "employee.demo@nexora.example", "password": "WrongPassword123"},
    )
    assert bad_login.status_code == 401

    # Untrusted acting-user header without internal service token must fail
    spoof = client.get(
        "/api/v1/auth/me",
        headers={
            "X-Internal-Service-Token": "wrong-token",
            "X-Acting-User-Id": "anything",
        },
    )
    assert spoof.status_code == 401


def test_least_privilege_rbac_and_anti_self_approval(client: TestClient) -> None:
    emp_h = auth_headers(client, "employee.demo@nexora.example", "NexoraDemo!Emp2026")
    mgr_h = auth_headers(client, "manager.demo@nexora.example", "NexoraDemo!Mgr2026")
    it_h = auth_headers(client, "it.admin@nexora.example", "NexoraDemo!It2026")
    aud_h = auth_headers(client, "auditor.demo@nexora.example", "NexoraDemo!Aud2026")

    # Employee cannot read audit logs, cannot mutate tickets/services/onboarding/approvals
    assert client.get("/api/v1/audit/events", headers=emp_h).status_code == 403
    assert client.get("/api/v1/audit/events", headers=aud_h).status_code == 200

    all_emps = client.get("/api/v1/employees?limit=50", headers=it_h).json()
    other_emp = next(e for e in all_emps if e["employee_code"] == "NXR-0025")
    assert client.get(f"/api/v1/employees/{other_emp['id']}", headers=emp_h).status_code == 403
    assert (
        client.get(
            f"/api/v1/leave/balances?employee_id={other_emp['id']}", headers=emp_h
        ).status_code
        == 403
    )

    assert (
        client.patch(
            "/api/v1/services/health/sso-gateway",
            headers=emp_h,
            json={"status": "outage", "latency_ms": 999, "expected_version": 1},
        ).status_code
        == 403
    )

    # Anti-self-approval: IT admin requests a repo permission -> cannot approve own request
    self_perm = client.post(
        "/api/v1/permissions/requests",
        headers=it_h,
        json={
            "resource_type": "repo",
            "resource_id": "nexora/hr-analytics",
            "permission_level": "write",
            "justification": "Testing anti-self-approval guard.",
        },
    )
    assert self_perm.status_code == 201
    appr_id = self_perm.json()["approval_request_id"]

    self_approve = client.post(
        f"/api/v1/approvals/{appr_id}/decision",
        headers=it_h,
        json={"decision": "approved", "reason": "Self approve attempt", "expected_version": 1},
    )
    assert self_approve.status_code == 403

    # Manager cannot approve an it_admin-required permission grant
    mgr_approve = client.post(
        f"/api/v1/approvals/{appr_id}/decision",
        headers=mgr_h,
        json={"decision": "approved", "reason": "Wrong role", "expected_version": 1},
    )
    assert mgr_approve.status_code == 403


def test_seed_refuses_non_dev_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    prod_settings = Settings(
        APP_ENV="production",
        JWT_SECRET_KEY="a-valid-32-char-production-secret-key-value",
    )
    with pytest.raises(RuntimeError, match="Refusing to run synthetic seed"):
        seed_nexora_data(None, settings=prod_settings)  # type: ignore[arg-type]
