from fastapi.testclient import TestClient
from tests.conftest import auth_headers

SERVICE_TOKEN = "test-internal-service-token"


def _headers(uid: str, sess_id: str, bridge_id: str | None = None, proof: str | None = None) -> dict[str, str]:
    h = {
        "X-Internal-Service-Token": SERVICE_TOKEN,
        "X-Acting-User-Id": uid,
        "X-Trueforge-Session-Id": sess_id,
    }
    if bridge_id:
        h["X-Approval-Bridge-Id"] = bridge_id
    if proof:
        h["X-Approval-Proof"] = proof
    return h


def test_workflow_safety_invariants_and_access_grant_settlement(client: TestClient) -> None:
    emp_h = auth_headers(client, "employee.demo@nexora.example", "NexoraDemo!Emp2026")
    it_h = auth_headers(client, "it.admin@nexora.example", "NexoraDemo!It2026")
    emp = client.get("/api/v1/auth/me", headers=emp_h).json()
    sess_id = "wf-unit-sess-1"

    # 1. Start deterministic access_management execution plan
    start_res = client.post(
        "/api/v1/firewall/tools/execute",
        headers=_headers(emp["id"], sess_id),
        json={
            "mcp_server": "nexora-it-access-mcp",
            "tool_name": "workflow_start_execution_plan",
            "arguments": {
                "workflow_type": "access_management",
                "title": "Access Request nexora/mobile-app",
                "goal": "Grant temporary read access to nexora/mobile-app",
            },
        },
    )
    assert start_res.status_code == 200, start_res.text
    plan_code = start_res.json()["data"]["plan_code"]

    # 2. Safety invariant blocks executing before identity_verified & policy_checked
    premature = client.post(
        "/api/v1/firewall/tools/execute",
        headers=_headers(emp["id"], sess_id),
        json={
            "mcp_server": "nexora-it-access-mcp",
            "tool_name": "workflow_record_step",
            "arguments": {
                "plan_code": plan_code,
                "step_name": "action_executed",
                "action_status": "completed",
                "summary": "Skipped verification!",
            },
        },
    )
    assert premature.status_code == 409
    assert "Safety invariant violation" in premature.text

    # 3. Record identity_verified & policy_checked
    for step, spec in [("identity_verified", "identity"), ("policy_checked", "guardian")]:
        r = client.post(
            "/api/v1/firewall/tools/execute",
            headers=_headers(emp["id"], sess_id),
            json={
                "mcp_server": "nexora-it-access-mcp",
                "tool_name": "workflow_record_step",
                "arguments": {
                    "plan_code": plan_code,
                    "step_name": step,
                    "action_status": "completed",
                    "specialist": spec,
                    "summary": f"{step} verified cleanly",
                },
            },
        )
        assert r.status_code == 200

    # 4. Safety invariant blocks workflow_completed without consumed HITL bridge
    no_bridge_done = client.post(
        "/api/v1/firewall/tools/execute",
        headers=_headers(emp["id"], sess_id),
        json={
            "mcp_server": "nexora-it-access-mcp",
            "tool_name": "workflow_record_step",
            "arguments": {
                "plan_code": plan_code,
                "step_name": "post_verified",
                "action_status": "completed",
                "specialist": "resolution",
                "summary": "Verified",
            },
        },
    )
    assert no_bridge_done.status_code == 200
    done_blocked = client.post(
        "/api/v1/firewall/tools/execute",
        headers=_headers(emp["id"], sess_id),
        json={
            "mcp_server": "nexora-it-access-mcp",
            "tool_name": "workflow_record_step",
            "arguments": {
                "plan_code": plan_code,
                "step_name": "workflow_completed",
                "action_status": "completed",
                "specialist": "orchestrator",
                "summary": "Attempt skip HITL",
            },
        },
    )
    assert done_blocked.status_code == 409

    # 5. Execute HITL-approved permission grant -> settles immediately as active!
    grant_args = {
        "resource_type": "repo",
        "resource_id": "nexora/mobile-app",
        "permission_level": "read",
        "is_temporary": True,
        "duration_hours": 12,
        "justification": "Workflow 1 integration test",
    }
    br = client.post(
        "/api/v1/firewall/bridges",
        headers=_headers(emp["id"], sess_id),
        json={
            "trueforge_session_id": sess_id,
            "trueforge_turn_id": "turn-1",
            "trueforge_thread_id": "main",
            "trueforge_tool_call_id": "call-1",
            "mcp_server": "nexora-it-access-mcp",
            "tool_name": "it_request_permission_grant",
            "arguments": grant_args,
        },
    ).json()
    dec = client.post(
        f"/api/v1/firewall/bridges/{br['id']}/decision",
        headers=it_h,
        json={"decision": "approved", "reason": "Verified need", "expected_version": 1},
    ).json()
    exec_res = client.post(
        "/api/v1/firewall/tools/execute",
        headers=_headers(emp["id"], sess_id, bridge_id=br["id"], proof=dec["approval_proof_token"]),
        json={
            "mcp_server": "nexora-it-access-mcp",
            "tool_name": "it_request_permission_grant",
            "arguments": grant_args,
        },
    )
    assert exec_res.status_code == 200
    assert exec_res.json()["data"]["status"] == "active"

    # Now workflow_completed succeeds!
    done_ok = client.post(
        "/api/v1/firewall/tools/execute",
        headers=_headers(emp["id"], sess_id),
        json={
            "mcp_server": "nexora-it-access-mcp",
            "tool_name": "workflow_record_step",
            "arguments": {
                "plan_code": plan_code,
                "step_name": "workflow_completed",
                "action_status": "completed",
                "specialist": "orchestrator",
                "summary": "Access grant executed and post-verified active",
            },
        },
    )
    assert done_ok.status_code == 200
    assert done_ok.json()["data"]["derived_workflow_state"] == "completed"


def test_onboarding_partial_failure_leave_settlement_and_incident_details(
    client: TestClient,
) -> None:
    hr_h = auth_headers(client, "hr.admin@nexora.example", "NexoraDemo!Hr2026")
    it_h = auth_headers(client, "it.admin@nexora.example", "NexoraDemo!It2026")
    emp_h = auth_headers(client, "employee.demo@nexora.example", "NexoraDemo!Emp2026")
    mgr_h = auth_headers(client, "manager.demo@nexora.example", "NexoraDemo!Mgr2026")

    hr = client.get("/api/v1/auth/me", headers=hr_h).json()
    emp = client.get("/api/v1/auth/me", headers=emp_h).json()
    sess = "wf-unit-sess-2"

    # 1. Inspect onboarding target NXR-0085 (cross-user denied for regular employee)
    cross_onb = client.post(
        "/api/v1/firewall/tools/execute",
        headers=_headers(emp["id"], sess),
        json={
            "mcp_server": "nexora-hr-mcp",
            "tool_name": "hr_get_onboarding_status",
            "arguments": {"target_employee_identifier": "NXR-0085"},
        },
    )
    assert cross_onb.status_code == 403

    onb_read = client.post(
        "/api/v1/firewall/tools/execute",
        headers=_headers(hr["id"], sess),
        json={
            "mcp_server": "nexora-hr-mcp",
            "tool_name": "hr_get_onboarding_status",
            "arguments": {"target_employee_identifier": "NXR-0085"},
        },
    )
    assert onb_read.status_code == 200
    onb_data = onb_read.json()["data"]
    dept_reqs = onb_data["department_requirements"]
    assert len(dept_reqs) >= 1
    first_res = dept_reqs[0]["resource_id"]
    exp_v = onb_data["onboarding_record"]["version"]

    # Provision onboarding with partial failure on first_res
    prov_args = {
        "target_employee_id": "NXR-0085",
        "expected_version": exp_v,
        "provision_laptop": True,
        "provision_accounts": True,
        "grant_department_resources": True,
        "simulate_unavailable_resource": first_res,
    }
    br = client.post(
        "/api/v1/firewall/bridges",
        headers=_headers(hr["id"], sess),
        json={
            "trueforge_session_id": sess,
            "trueforge_turn_id": "turn-onb",
            "trueforge_thread_id": "main",
            "trueforge_tool_call_id": "call-onb",
            "mcp_server": "nexora-hr-mcp",
            "tool_name": "hr_provision_onboarding_resources",
            "arguments": prov_args,
        },
    ).json()
    dec = client.post(
        f"/api/v1/firewall/bridges/{br['id']}/decision",
        headers=it_h,
        json={"decision": "approved", "reason": "Provision onboarding", "expected_version": 1},
    ).json()
    prov_res = client.post(
        "/api/v1/firewall/tools/execute",
        headers=_headers(hr["id"], sess, bridge_id=br["id"], proof=dec["approval_proof_token"]),
        json={
            "mcp_server": "nexora-hr-mcp",
            "tool_name": "hr_provision_onboarding_resources",
            "arguments": prov_args,
        },
    )
    assert prov_res.status_code == 200
    pdata = prov_res.json()["data"]
    assert pdata["status"] == "partially_completed"
    assert pdata["onboarding_status"] == "in_progress"
    assert len(pdata["failed_items"]) == 1

    # 2. Leave management settles approved & increments used_days
    leave_args = {
        "leave_type": "annual",
        "start_date": "2026-12-21",
        "end_date": "2026-12-21",
        "reason": "WF3 settlement test",
    }
    lbr = client.post(
        "/api/v1/firewall/bridges",
        headers=_headers(emp["id"], sess),
        json={
            "trueforge_session_id": sess,
            "trueforge_turn_id": "turn-lv",
            "trueforge_thread_id": "main",
            "trueforge_tool_call_id": "call-lv",
            "mcp_server": "nexora-hr-mcp",
            "tool_name": "hr_submit_leave_request",
            "arguments": leave_args,
        },
    ).json()
    ldec = client.post(
        f"/api/v1/firewall/bridges/{lbr['id']}/decision",
        headers=mgr_h,
        json={"decision": "approved", "reason": "Team ok", "expected_version": 1},
    ).json()
    lexec = client.post(
        "/api/v1/firewall/tools/execute",
        headers=_headers(emp["id"], sess, bridge_id=lbr["id"], proof=ldec["approval_proof_token"]),
        json={
            "mcp_server": "nexora-hr-mcp",
            "tool_name": "hr_submit_leave_request",
            "arguments": leave_args,
        },
    )
    assert lexec.status_code == 200
    assert lexec.json()["data"]["status"] == "approved"

    # 3. Incident details read
    inc_res = client.post(
        "/api/v1/firewall/tools/execute",
        headers=_headers(emp["id"], sess),
        json={
            "mcp_server": "nexora-ticketing-mcp",
            "tool_name": "ticketing_get_incident_details",
            "arguments": {},
        },
    )
    assert inc_res.status_code == 200
    inc_data = inc_res.json()["data"]
    assert any(i["incident_code"] == "INC-2026-041" for i in inc_data["incident_logs"])
    assert inc_data["incident_policy"]["policy_code"] == "POL-IT-INCIDENT"

