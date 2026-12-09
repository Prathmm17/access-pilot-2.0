from fastapi.testclient import TestClient
from tests.conftest import auth_headers


def test_health_and_seeded_nexora_counts(client: TestClient) -> None:
    res = client.get("/healthz")
    assert res.status_code == 200
    assert res.json()["company"] == "Nexora Technologies"

    hr_headers = auth_headers(client, "hr.admin@nexora.example", "NexoraDemo!Hr2026")
    emps = client.get("/api/v1/employees?limit=200", headers=hr_headers)
    assert emps.status_code == 200
    emp_list = emps.json()
    assert len(emp_list) == 100
    roles = {e["role"] for e in emp_list}
    assert roles == {"employee", "manager", "hr_admin", "it_admin", "auditor"}
    statuses = {e["status"] for e in emp_list}
    assert statuses == {"active", "onboarding", "on_leave", "offboarding"}

    assert len(client.get("/api/v1/systems/repos", headers=hr_headers).json()) == 6
    assert len(client.get("/api/v1/systems/slack-channels", headers=hr_headers).json()) == 6
    assert len(client.get("/api/v1/systems/dashboards", headers=hr_headers).json()) == 5
    assert len(client.get("/api/v1/policies?active_only=false", headers=hr_headers).json()) == 6
    assert len(client.get("/api/v1/policies/POL-HR-LEAVE", headers=hr_headers).json()) == 2


def test_persistent_ticket_leave_permission_and_service_workflows(client: TestClient) -> None:
    emp_h = auth_headers(client, "employee.demo@nexora.example", "NexoraDemo!Emp2026")
    mgr_h = auth_headers(client, "manager.demo@nexora.example", "NexoraDemo!Mgr2026")
    it_h = auth_headers(client, "it.admin@nexora.example", "NexoraDemo!It2026")
    hr_h = auth_headers(client, "hr.admin@nexora.example", "NexoraDemo!Hr2026")

    # 1. Ticket creation + IT admin update + persistent history
    t_res = client.post(
        "/api/v1/tickets",
        headers=emp_h,
        json={
            "category": "software",
            "priority": "medium",
            "title": "Need JetBrains license",
            "description": "Installing IDE for core-api development.",
        },
    )
    assert t_res.status_code == 201
    ticket = t_res.json()
    assert ticket["version"] == 1

    upd_res = client.patch(
        f"/api/v1/tickets/{ticket['id']}",
        headers=it_h,
        json={
            "status": "resolved",
            "note": "Assigned license seat from pool.",
            "expected_version": 1,
        },
    )
    assert upd_res.status_code == 200
    assert upd_res.json()["status"] == "resolved"
    assert upd_res.json()["version"] == 2

    hist = client.get(f"/api/v1/tickets/{ticket['id']}/history", headers=emp_h).json()
    assert len(hist) == 2
    assert hist[-1]["to_status"] == "resolved"

    # 2. Leave request reserves pending_days, manager approval settles used_days
    bal_before = next(
        b
        for b in client.get("/api/v1/leave/balances", headers=emp_h).json()
        if b["leave_type"] == "annual"
    )
    lr_res = client.post(
        "/api/v1/leave/requests",
        headers=emp_h,
        json={
            "leave_type": "annual",
            "start_date": "2026-12-21",
            "end_date": "2026-12-22",
            "reason": "Family travel",
        },
    )
    assert lr_res.status_code == 201
    lr_data = lr_res.json()
    assert lr_data["leave_request"]["days_requested"] == 2.0

    bal_pending = next(
        b
        for b in client.get("/api/v1/leave/balances", headers=emp_h).json()
        if b["leave_type"] == "annual"
    )
    assert bal_pending["pending_days"] == bal_before["pending_days"] + 2.0
    assert bal_pending["remaining_days"] == bal_before["remaining_days"] - 2.0

    dec_res = client.post(
        f"/api/v1/approvals/{lr_data['approval_request_id']}/decision",
        headers=mgr_h,
        json={"decision": "approved", "reason": "Coverage confirmed", "expected_version": 1},
    )
    assert dec_res.status_code == 200
    assert dec_res.json()["status"] == "approved"

    bal_after = next(
        b
        for b in client.get("/api/v1/leave/balances", headers=emp_h).json()
        if b["leave_type"] == "annual"
    )
    assert bal_after["pending_days"] == bal_before["pending_days"]
    assert bal_after["used_days"] == bal_before["used_days"] + 2.0

    # 3. Temporary permission request -> IT admin approval -> revocation
    perm_res = client.post(
        "/api/v1/permissions/requests",
        headers=emp_h,
        json={
            "resource_type": "slack_channel",
            "resource_id": "#sec-incidents",
            "permission_level": "read",
            "is_temporary": True,
            "duration_hours": 24,
            "justification": "Assisting with VPN incident debug.",
        },
    )
    assert perm_res.status_code == 201
    perm_data = perm_res.json()
    assert perm_data["grant"]["status"] == "pending_approval"

    appr_perm = client.post(
        f"/api/v1/approvals/{perm_data['approval_request_id']}/decision",
        headers=it_h,
        json={"decision": "approved", "reason": "24h triage approved", "expected_version": 1},
    )
    assert appr_perm.status_code == 200

    rev_res = client.post(
        f"/api/v1/permissions/{perm_data['grant']['id']}/revoke?reason=Incident+closed",
        headers=it_h,
    )
    assert rev_res.status_code == 200
    assert rev_res.json()["status"] == "revoked"

    # 4. Onboarding update & service health update persist
    emps = client.get("/api/v1/employees?status=onboarding", headers=hr_h).json()
    onb_target = emps[0]["id"]
    onb = client.get(f"/api/v1/employees/{onb_target}/onboarding", headers=hr_h).json()
    onb_upd = client.patch(
        f"/api/v1/employees/{onb_target}/onboarding",
        headers=hr_h,
        json={"accounts_provisioned": True, "expected_version": onb["version"]},
    )
    assert onb_upd.status_code == 200
    assert onb_upd.json()["accounts_provisioned"] is True

    svcs = client.get("/api/v1/services/health", headers=it_h).json()
    vpn = next(s for s in svcs if s["service_name"] == "vpn-concentrator")
    svc_upd = client.patch(
        "/api/v1/services/health/vpn-concentrator",
        headers=it_h,
        json={"status": "healthy", "latency_ms": 28, "expected_version": vpn["version"]},
    )
    assert svc_upd.status_code == 200
    assert svc_upd.json()["status"] == "healthy"
