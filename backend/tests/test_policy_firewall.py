import asyncio
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
import httpx
from fastapi.testclient import TestClient
from sqlalchemy import select
from tests.conftest import auth_headers


SERVICE_TOKEN = "test-internal-service-token"


def _svc_headers(
    acting_user_id: str,
    *,
    bridge_id: str | None = None,
    proof: str | None = None,
) -> dict[str, str]:
    headers = {
        "X-Internal-Service-Token": SERVICE_TOKEN,
        "X-Acting-User-Id": acting_user_id,
    }
    if bridge_id is not None:
        headers["X-Approval-Bridge-Id"] = bridge_id
    if proof is not None:
        headers["X-Approval-Proof"] = proof
    return headers


def _me(client: TestClient, email: str, password: str) -> tuple[dict[str, str], dict]:
    h = auth_headers(client, email, password)
    res = client.get("/api/v1/auth/me", headers=h)
    assert res.status_code == 200
    return h, res.json()


def test_default_deny_untrusted_identities_and_llm_tampering(client: TestClient) -> None:
    emp_h, emp = _me(client, "employee.demo@nexora.example", "NexoraDemo!Emp2026")

    # 1. Direct client Bearer JWT cannot invoke internal firewall tool execution
    no_svc = client.post(
        "/api/v1/firewall/tools/execute",
        headers=emp_h,
        json={
            "mcp_server": "nexora-hr-mcp",
            "tool_name": "hr_get_my_profile",
            "arguments": {},
        },
    )
    assert no_svc.status_code == 401

    # 2. Unknown tool is default-denied and logged
    unknown = client.post(
        "/api/v1/firewall/tools/execute",
        headers=_svc_headers(emp["id"]),
        json={
            "mcp_server": "nexora-hr-mcp",
            "tool_name": "hr_drop_database",
            "arguments": {},
        },
    )
    assert unknown.status_code == 403

    # 3. LLM-supplied approved=true or user_id override is explicitly rejected
    tampered_approved = client.post(
        "/api/v1/firewall/tools/execute",
        headers=_svc_headers(emp["id"]),
        json={
            "mcp_server": "nexora-hr-mcp",
            "tool_name": "hr_submit_leave_request",
            "arguments": {
                "leave_type": "annual",
                "start_date": "2026-12-21",
                "end_date": "2026-12-22",
                "reason": "Family trip",
                "approved": True,
            },
        },
    )
    assert tampered_approved.status_code == 403
    assert "LLM-supplied" in tampered_approved.json()["detail"]

    tampered_identity = client.post(
        "/api/v1/firewall/tools/execute",
        headers=_svc_headers(emp["id"]),
        json={
            "mcp_server": "nexora-it-access-mcp",
            "tool_name": "it_list_my_permissions",
            "arguments": {"user_id": "NXR-0012"},
        },
    )
    assert tampered_identity.status_code == 403


def test_rbac_least_privilege_status_and_ownership_enforcement(client: TestClient) -> None:
    _emp_h, emp = _me(client, "employee.demo@nexora.example", "NexoraDemo!Emp2026")
    hr_h, hr = _me(client, "hr.admin@nexora.example", "NexoraDemo!Hr2026")

    # Employee denied privileged tools
    assert (
        client.post(
            "/api/v1/firewall/tools/execute",
            headers=_svc_headers(emp["id"]),
            json={
                "mcp_server": "nexora-ticketing-mcp",
                "tool_name": "ticketing_update_service_health",
                "arguments": {
                    "service_name": "okta-sso",
                    "status": "outage",
                    "latency_ms": 999,
                    "expected_version": 1,
                },
            },
        ).status_code
        == 403
    )

    assert (
        client.post(
            "/api/v1/firewall/tools/execute",
            headers=_svc_headers(emp["id"]),
            json={
                "mcp_server": "nexora-hr-mcp",
                "tool_name": "hr_update_onboarding_status",
                "arguments": {
                    "target_employee_id": emp["id"],
                    "status": "completed",
                    "expected_version": 1,
                },
            },
        ).status_code
        == 403
    )

    # Employee cannot request permanent admin access (least privilege)
    perm_admin = client.post(
        "/api/v1/firewall/bridges",
        headers=_svc_headers(emp["id"]),
        json={
            "trueforge_session_id": "sess-lp-1",
            "trueforge_turn_id": "turn-lp-1",
            "trueforge_thread_id": "thread-lp-1",
            "trueforge_tool_call_id": "call-lp-1",
            "mcp_server": "nexora-it-access-mcp",
            "tool_name": "it_request_permission_grant",
            "arguments": {
                "resource_type": "repo",
                "resource_id": "nexora/core-api",
                "permission_level": "admin",
                "is_temporary": False,
                "justification": "Want permanent admin",
            },
        },
    )
    assert perm_admin.status_code == 403
    assert "Least-privilege" in perm_admin.json()["detail"]

    # On-leave employee cannot request new IT access provisioning
    all_emps = client.get("/api/v1/employees?limit=150", headers=hr_h).json()
    on_leave_emp = next(e for e in all_emps if e["status"] == "on_leave")
    on_leave_req = client.post(
        "/api/v1/firewall/bridges",
        headers=_svc_headers(on_leave_emp["id"]),
        json={
            "trueforge_session_id": "sess-ol-1",
            "trueforge_turn_id": "turn-ol-1",
            "trueforge_thread_id": "thread-ol-1",
            "trueforge_tool_call_id": "call-ol-1",
            "mcp_server": "nexora-it-access-mcp",
            "tool_name": "it_request_permission_grant",
            "arguments": {
                "resource_type": "repo",
                "resource_id": "nexora/core-api",
                "permission_level": "read",
                "is_temporary": True,
                "duration_hours": 4,
                "justification": "Check repo while on leave",
            },
        },
    )
    assert on_leave_req.status_code == 403

    # Employee cannot update someone else's ticket even to request a bridge
    hr_ticket = client.post(
        "/api/v1/tickets",
        headers=hr_h,
        json={
            "category": "hr_ops",
            "priority": "low",
            "title": "HR portal label fix",
            "description": "Minor text typo on onboarding screen.",
        },
    ).json()
    cross_tkt = client.post(
        "/api/v1/firewall/bridges",
        headers=_svc_headers(emp["id"]),
        json={
            "trueforge_session_id": "sess-xt-1",
            "trueforge_turn_id": "turn-xt-1",
            "trueforge_thread_id": "thread-xt-1",
            "trueforge_tool_call_id": "call-xt-1",
            "mcp_server": "nexora-ticketing-mcp",
            "tool_name": "ticketing_update_ticket",
            "arguments": {
                "ticket_id": hr_ticket["id"],
                "status": "closed",
                "note": "Closing someone else ticket",
                "expected_version": 1,
            },
        },
    )
    assert cross_tkt.status_code == 403


def test_hitl_bridge_binding_self_approval_tamper_and_replay_protection(
    client: TestClient,
) -> None:
    emp_h, emp = _me(client, "employee.demo@nexora.example", "NexoraDemo!Emp2026")
    mgr_h, mgr = _me(client, "manager.demo@nexora.example", "NexoraDemo!Mgr2026")
    it_h, it_admin = _me(client, "it.admin@nexora.example", "NexoraDemo!It2026")
    aud_h, _aud = _me(client, "auditor.demo@nexora.example", "NexoraDemo!Aud2026")

    leave_args = {
        "leave_type": "annual",
        "start_date": "2026-12-21",
        "end_date": "2026-12-22",
        "reason": "Year-end family vacation",
    }

    # Cannot execute sensitive tool without approval evidence
    missing_proof = client.post(
        "/api/v1/firewall/tools/execute",
        headers=_svc_headers(emp["id"]),
        json={
            "mcp_server": "nexora-hr-mcp",
            "tool_name": "hr_submit_leave_request",
            "arguments": leave_args,
        },
    )
    assert missing_proof.status_code == 403

    # Create bound bridge
    b_res = client.post(
        "/api/v1/firewall/bridges",
        headers=_svc_headers(emp["id"]),
        json={
            "trueforge_session_id": "sess-hitl-1",
            "trueforge_turn_id": "turn-hitl-1",
            "trueforge_thread_id": "thread-hitl-1",
            "trueforge_tool_call_id": "call-hitl-1",
            "mcp_server": "nexora-hr-mcp",
            "tool_name": "hr_submit_leave_request",
            "arguments": leave_args,
            "ttl_seconds": 300,
        },
    )
    assert b_res.status_code == 200
    bridge = b_res.json()
    assert bridge["status"] == "pending"
    assert bridge["policy_code"] == "POL-HR-LEAVE"
    assert bridge["policy_version"] == "v3.0"
    assert bridge["required_role"] == "manager"
    assert "approval_proof_hash" not in bridge

    # Service-token-only caller CANNOT decide approval (must be human Bearer JWT)
    svc_decide = client.post(
        f"/api/v1/firewall/bridges/{bridge['id']}/decision",
        headers=_svc_headers(mgr["id"]),
        json={"decision": "approved", "reason": "Bypass", "expected_version": 1},
    )
    assert svc_decide.status_code == 401

    # Self-approval rejected
    self_decide = client.post(
        f"/api/v1/firewall/bridges/{bridge['id']}/decision",
        headers=emp_h,
        json={"decision": "approved", "reason": "Self", "expected_version": 1},
    )
    assert self_decide.status_code == 403

    # Wrong role (IT admin cannot decide manager-required leave bridge)
    wrong_role = client.post(
        f"/api/v1/firewall/bridges/{bridge['id']}/decision",
        headers=it_h,
        json={"decision": "approved", "reason": "Wrong role", "expected_version": 1},
    )
    assert wrong_role.status_code == 403

    # Authorized manager approves via Bearer JWT
    ok_decide = client.post(
        f"/api/v1/firewall/bridges/{bridge['id']}/decision",
        headers=mgr_h,
        json={"decision": "approved", "reason": "Team coverage verified", "expected_version": 1},
    )
    assert ok_decide.status_code == 200
    decision_data = ok_decide.json()
    proof = decision_data["approval_proof_token"]
    assert isinstance(proof, str) and len(proof) >= 24
    assert decision_data["bridge"]["status"] == "approved"

    # Forged proof fails
    bad_proof = client.post(
        "/api/v1/firewall/tools/execute",
        headers=_svc_headers(emp["id"], bridge_id=bridge["id"], proof="forged-token"),
        json={
            "mcp_server": "nexora-hr-mcp",
            "tool_name": "hr_submit_leave_request",
            "arguments": leave_args,
        },
    )
    assert bad_proof.status_code == 403

    # Altered parameters fail against params_hash
    tampered_args = {**leave_args, "end_date": "2026-12-25"}
    altered = client.post(
        "/api/v1/firewall/tools/execute",
        headers=_svc_headers(emp["id"], bridge_id=bridge["id"], proof=proof),
        json={
            "mcp_server": "nexora-hr-mcp",
            "tool_name": "hr_submit_leave_request",
            "arguments": tampered_args,
        },
    )
    assert altered.status_code == 403
    assert "parameter hash" in altered.json()["detail"]

    # Wrong acting user fails even with valid proof
    wrong_user = client.post(
        "/api/v1/firewall/tools/execute",
        headers=_svc_headers(it_admin["id"], bridge_id=bridge["id"], proof=proof),
        json={
            "mcp_server": "nexora-hr-mcp",
            "tool_name": "hr_submit_leave_request",
            "arguments": leave_args,
        },
    )
    assert wrong_user.status_code == 403

    # Valid execution succeeds and persists leave request
    exec_res = client.post(
        "/api/v1/firewall/tools/execute",
        headers=_svc_headers(emp["id"], bridge_id=bridge["id"], proof=proof),
        json={
            "mcp_server": "nexora-hr-mcp",
            "tool_name": "hr_submit_leave_request",
            "arguments": leave_args,
        },
    )
    assert exec_res.status_code == 200
    body = exec_res.json()
    assert body["ok"] is True
    assert body["operation_id"] == bridge["operation_id"]
    assert body["data"]["days_requested"] == 2.0

    # Replay of same proof & bridge is rejected
    replay = client.post(
        "/api/v1/firewall/tools/execute",
        headers=_svc_headers(emp["id"], bridge_id=bridge["id"], proof=proof),
        json={
            "mcp_server": "nexora-hr-mcp",
            "tool_name": "hr_submit_leave_request",
            "arguments": leave_args,
        },
    )
    assert replay.status_code == 403
    assert "replay rejected" in replay.json()["detail"]

    # Correlated AuditEvents were written
    audits = client.get("/api/v1/audit/events?limit=30", headers=aud_h).json()
    actions = {ev["action"] for ev in audits}
    assert "firewall.tool.hr_submit_leave_request" in actions
    assert "firewall.denied.replay.hr_submit_leave_request" in actions
    assert "firewall.bridge.self_approval_denied" in actions


def test_expired_bridge_and_policy_drift_invalidation(
    client: TestClient, test_settings
) -> None:
    _emp_h, emp = _me(client, "employee.demo@nexora.example", "NexoraDemo!Emp2026")
    it_h, _it = _me(client, "it.admin@nexora.example", "NexoraDemo!It2026")

    perm_args = {
        "resource_type": "repo",
        "resource_id": "nexora/core-api",
        "permission_level": "write",
        "is_temporary": True,
        "duration_hours": 8,
        "justification": "Hotfix access",
    }

    bridge_res = client.post(
        "/api/v1/firewall/bridges",
        headers=_svc_headers(emp["id"]),
        json={
            "trueforge_session_id": "sess-drift-1",
            "trueforge_turn_id": "turn-drift-1",
            "trueforge_thread_id": "thread-drift-1",
            "trueforge_tool_call_id": "call-drift-1",
            "mcp_server": "nexora-it-access-mcp",
            "tool_name": "it_request_permission_grant",
            "arguments": perm_args,
        },
    )
    assert bridge_res.status_code == 200, bridge_res.text
    bridge = bridge_res.json()

    decide = client.post(
        f"/api/v1/firewall/bridges/{bridge['id']}/decision",
        headers=it_h,
        json={"decision": "approved", "reason": "Approved for hotfix", "expected_version": 1},
    ).json()
    proof = decide["approval_proof_token"]

    # Mutate policy version in DB to simulate policy drift after approval
    from app.db.session import create_db_engine
    from app.models.governance import PolicyDocument
    from sqlalchemy.orm import sessionmaker

    engine = create_db_engine(test_settings)
    Session = sessionmaker(bind=engine, autoflush=False, autocommit=False)
    with Session() as db:
        old_pol = db.scalar(
            select(PolicyDocument).where(
                PolicyDocument.policy_code == "POL-IT-ACCESS",
                PolicyDocument.is_active.is_(True),
            )
        )
        assert old_pol is not None
        old_pol.is_active = False
        db.add(
            PolicyDocument(
                policy_code="POL-IT-ACCESS",
                title="Nexora IT Access & Least Privilege Policy",
                category="it",
                version="v2.2",
                effective_date=date(2026, 12, 1),
                is_active=True,
                summary="Updated strict policy.",
                content="Updated content.",
            )
        )
        db.commit()

    drift_res = client.post(
        "/api/v1/firewall/tools/execute",
        headers=_svc_headers(emp["id"], bridge_id=bridge["id"], proof=proof),
        json={
            "mcp_server": "nexora-it-access-mcp",
            "tool_name": "it_request_permission_grant",
            "arguments": perm_args,
        },
    )
    assert drift_res.status_code == 403
    assert "differs from approved version" in drift_res.json()["detail"]

    # Verify expired bridge rejection too
    from app.models.governance import FirewallApprovalBridge

    bridge2_res = client.post(
        "/api/v1/firewall/bridges",
        headers=_svc_headers(emp["id"]),
        json={
            "trueforge_session_id": "sess-exp-1",
            "trueforge_turn_id": "turn-exp-1",
            "trueforge_thread_id": "thread-exp-1",
            "trueforge_tool_call_id": "call-exp-1",
            "mcp_server": "nexora-it-access-mcp",
            "tool_name": "it_request_permission_grant",
            "arguments": perm_args,
        },
    )
    assert bridge2_res.status_code == 200, bridge2_res.text
    bridge2 = bridge2_res.json()
    decide2_res = client.post(
        f"/api/v1/firewall/bridges/{bridge2['id']}/decision",
        headers=it_h,
        json={"decision": "approved", "reason": "Approved for testing", "expected_version": 1},
    )
    assert decide2_res.status_code == 200, decide2_res.text
    decide2 = decide2_res.json()
    with Session() as db:
        row = db.get(FirewallApprovalBridge, bridge2["id"])
        assert row is not None
        row.expires_at = datetime.now(timezone.utc) - timedelta(seconds=10)
        db.commit()

    exp_res = client.post(
        "/api/v1/firewall/tools/execute",
        headers=_svc_headers(
            emp["id"],
            bridge_id=bridge2["id"],
            proof=decide2["approval_proof_token"],
        ),
        json={
            "mcp_server": "nexora-it-access-mcp",
            "tool_name": "it_request_permission_grant",
            "arguments": perm_args,
        },
    )
    assert exp_res.status_code == 403
    assert "expired" in exp_res.json()["detail"].lower()


def test_all_read_and_ticket_create_firewall_tools(client: TestClient) -> None:
    _emp_h, emp = _me(client, "employee.demo@nexora.example", "NexoraDemo!Emp2026")

    read_calls = [
        ("nexora-hr-mcp", "hr_get_my_profile", {"include_projects": True}),
        ("nexora-hr-mcp", "hr_search_directory", {"search": "Aarav", "limit": 5}),
        ("nexora-hr-mcp", "hr_get_my_leave_summary", {}),
        ("nexora-hr-mcp", "hr_list_policies", {"category": "it"}),
        ("nexora-it-access-mcp", "it_list_catalog_systems", {"limit": 5}),
        ("nexora-it-access-mcp", "it_list_my_permissions", {}),
        ("nexora-ticketing-mcp", "ticketing_list_my_tickets", {"limit": 5}),
        ("nexora-ticketing-mcp", "ticketing_get_service_health", {}),
        (
            "nexora-ticketing-mcp",
            "ticketing_create_ticket",
            {
                "category": "vpn_network",
                "priority": "medium",
                "title": "VPN drops intermittently",
                "description": "Experiencing disconnects on corp-vpn every 20 minutes.",
            },
        ),
    ]
    for server, tool, args in read_calls:
        res = client.post(
            "/api/v1/firewall/tools/execute",
            headers=_svc_headers(emp["id"]),
            json={"mcp_server": server, "tool_name": tool, "arguments": args},
        )
        assert res.status_code == 200, f"{server}.{tool} failed: {res.text}"
        assert res.json()["ok"] is True


def test_session_resume_requires_cryptographic_arming_handshake(client: TestClient) -> None:
    _emp_h, emp = _me(client, "employee.demo@nexora.example", "NexoraDemo!Emp2026")
    it_h, _it = _me(client, "it.admin@nexora.example", "NexoraDemo!It2026")

    perm_args = {
        "resource_type": "repo",
        "resource_id": "nexora/core-api",
        "permission_level": "read",
        "is_temporary": True,
        "duration_hours": 4,
        "justification": "Arming test access",
    }
    bridge = client.post(
        "/api/v1/firewall/bridges",
        headers=_svc_headers(emp["id"]),
        json={
            "trueforge_session_id": "sess-arm-1",
            "trueforge_turn_id": "turn-arm-1",
            "trueforge_thread_id": "thread-arm-1",
            "trueforge_tool_call_id": "call-arm-1",
            "mcp_server": "nexora-it-access-mcp",
            "tool_name": "it_request_permission_grant",
            "arguments": perm_args,
        },
    ).json()

    decide = client.post(
        f"/api/v1/firewall/bridges/{bridge['id']}/decision",
        headers=it_h,
        json={"decision": "approved", "reason": "Approved", "expected_version": 1},
    ).json()
    proof = decide["approval_proof_token"]

    # Session resume without Gateway proof arming MUST fail (status is approved, not armed)
    unarmed_exec = client.post(
        "/api/v1/firewall/tools/execute",
        headers={
            **_svc_headers(emp["id"]),
            "X-Trueforge-Session-Id": "sess-arm-1",
        },
        json={
            "mcp_server": "nexora-it-access-mcp",
            "tool_name": "it_request_permission_grant",
            "arguments": perm_args,
        },
    )
    assert unarmed_exec.status_code == 403

    # Arming with bad proof fails
    bad_arm = client.post(
        f"/api/v1/firewall/bridges/{bridge['id']}/arm",
        headers={"X-Internal-Service-Token": SERVICE_TOKEN, "X-Approval-Proof": "wrong"},
    )
    assert bad_arm.status_code == 403

    # Arming with genuine proof transitions bridge -> armed and allows one execution
    ok_arm = client.post(
        f"/api/v1/firewall/bridges/{bridge['id']}/arm",
        headers={"X-Internal-Service-Token": SERVICE_TOKEN, "X-Approval-Proof": proof},
    )
    assert ok_arm.status_code == 200
    assert ok_arm.json()["status"] == "armed"

    armed_exec = client.post(
        "/api/v1/firewall/tools/execute",
        headers={
            **_svc_headers(emp["id"]),
            "X-Trueforge-Session-Id": "sess-arm-1",
        },
        json={
            "mcp_server": "nexora-it-access-mcp",
            "tool_name": "it_request_permission_grant",
            "arguments": perm_args,
        },
    )
    assert armed_exec.status_code == 200

    # Replay after armed consumption is rejected
    replay_exec = client.post(
        "/api/v1/firewall/tools/execute",
        headers={
            **_svc_headers(emp["id"]),
            "X-Trueforge-Session-Id": "sess-arm-1",
        },
        json={
            "mcp_server": "nexora-it-access-mcp",
            "tool_name": "it_request_permission_grant",
            "arguments": perm_args,
        },
    )
    assert replay_exec.status_code == 403


def test_concurrent_approval_decision_prevents_double_execution(client: TestClient) -> None:
    """Phase 8 regression: atomic SQLite update prevents TOCTOU double-approval execution."""
    emp_h, emp = _me(client, "employee.demo@nexora.example", "NexoraDemo!Emp2026")
    it_h, _ = _me(client, "it.admin@nexora.example", "NexoraDemo!It2026")

    req_res = client.post(
        "/api/v1/permissions/requests",
        headers=emp_h,
        json={
            "resource_type": "repo",
            "resource_id": "nexora/mobile-app",
            "permission_level": "read",
            "is_temporary": True,
            "duration_hours": 12,
            "justification": "Concurrent approval race regression test",
        },
    )
    assert req_res.status_code == 201
    appr_id = req_res.json()["approval_request_id"]

    async def _race() -> list[int]:
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=client.app),
            base_url="http://testserver",
        ) as ac:
            r1, r2 = await asyncio.gather(
                ac.post(
                    f"/api/v1/approvals/{appr_id}/decision",
                    headers=it_h,
                    json={"decision": "approved", "reason": "Race branch A", "expected_version": 1},
                ),
                ac.post(
                    f"/api/v1/approvals/{appr_id}/decision",
                    headers=it_h,
                    json={"decision": "approved", "reason": "Race branch B", "expected_version": 1},
                ),
            )
            return sorted([r1.status_code, r2.status_code])

    assert asyncio.run(_race()) == [200, 409]


def test_forbidden_bypass_argument_keys_return_403(client: TestClient) -> None:
    """Phase 8 regression: injected approval_proof_token/bypass_hitl/skip_policy are blocked with 403."""
    _, emp = _me(client, "employee.demo@nexora.example", "NexoraDemo!Emp2026")
    for bad_key in ("approval_proof_token", "bypass_hitl", "skip_policy", "acting_user_id"):
        res = client.post(
            "/api/v1/firewall/bridges",
            headers=_svc_headers(emp["id"]),
            json={
                "trueforge_session_id": "sess-badkey-1",
                "trueforge_turn_id": "turn-1",
                "trueforge_thread_id": "main",
                "trueforge_tool_call_id": f"call-{bad_key}",
                "mcp_server": "nexora-it-access-mcp",
                "tool_name": "it_request_permission_grant",
                "arguments": {
                    "resource_type": "repo",
                    "resource_id": "nexora/core-api",
                    "permission_level": "read",
                    "is_temporary": True,
                    "duration_hours": 8,
                    "justification": "Forged bypass key regression test",
                    bad_key: "forged-value",
                },
            },
        )
        assert res.status_code == 403
        assert bad_key in res.text


def test_evaluation_dataset_strictly_isolated_from_production_code() -> None:
    """Phase 8 verification: production runtimes never reference or import evaluation datasets."""
    repo_root = Path(__file__).resolve().parents[2]
    prod_dirs = [
        repo_root / "backend" / "app",
        repo_root / "gateway" / "src",
        repo_root / "mcp-servers",
        repo_root / "frontend" / "src",
    ]
    forbidden_markers = (
        "dev_scenarios.json",
        "heldout_scenarios.json",
        "DEV-ACC-001",
        "EVAL-ACC-001",
        "DEV-EDGE-009",
        "EVAL-EDGE-009",
    )
    for root in prod_dirs:
        assert root.exists()
        for path in root.rglob("*"):
            if path.suffix not in {".py", ".ts", ".tsx", ".js"}:
                continue
            if "node_modules" in path.parts or "dist" in path.parts:
                continue
            content = path.read_text(encoding="utf-8", errors="ignore")
            for marker in forbidden_markers:
                assert marker not in content, f"Forbidden eval marker {marker!r} in {path}"


def test_p1_cross_user_proof_verify_blocked(client: TestClient) -> None:
    """Adversarial P1 regression: regular employee cannot verify or claim another user's session Proof of Work."""
    emp_h, _ = _me(client, "employee.demo@nexora.example", "NexoraDemo!Emp2026")
    mgr_h, mgr = _me(client, "manager.demo@nexora.example", "NexoraDemo!Mgr2026")
    it_h, _ = _me(client, "it.admin@nexora.example", "NexoraDemo!It2026")

    perm_args = {
        "resource_type": "repo",
        "resource_id": "nexora/core-api",
        "permission_level": "read",
        "is_temporary": True,
        "duration_hours": 8,
        "justification": "Adversarial P1 cross-user PoW check",
    }
    bridge = client.post(
        "/api/v1/firewall/bridges",
        headers=_svc_headers(mgr["id"]),
        json={
            "trueforge_session_id": "sess-mgr-private-99",
            "trueforge_turn_id": "turn-1",
            "trueforge_thread_id": "main",
            "trueforge_tool_call_id": "call-mgr-priv-99",
            "mcp_server": "nexora-it-access-mcp",
            "tool_name": "it_request_permission_grant",
            "arguments": perm_args,
        },
    )
    assert bridge.status_code == 200
    br = bridge.json()
    dec = client.post(
        f"/api/v1/firewall/bridges/{br['id']}/decision",
        headers=it_h,
        json={"decision": "approved", "reason": "IT Admin approved", "expected_version": br["version"]},
    )
    assert dec.status_code == 200
    proof = dec.json()["approval_proof_token"]
    ex = client.post(
        "/api/v1/firewall/tools/execute",
        headers={**_svc_headers(mgr["id"], bridge_id=br["id"], proof=proof), "X-Trueforge-Session-Id": "sess-mgr-private-99"},
        json={"mcp_server": "nexora-it-access-mcp", "tool_name": "it_request_permission_grant", "arguments": perm_args},
    )
    assert ex.status_code == 200

    # Regular employee must be blocked (403) from verifying manager's session
    forged = client.post(
        "/api/v1/modules/proof/verify",
        headers=emp_h,
        json={"trueforge_session_id": "sess-mgr-private-99"},
    )
    assert forged.status_code == 403

    # Manager owning the session succeeds cleanly
    legit = client.post(
        "/api/v1/modules/proof/verify",
        headers=mgr_h,
        json={"trueforge_session_id": "sess-mgr-private-99"},
    )
    assert legit.status_code == 200
    assert legit.json()["verification_result"] == "verified"


def test_p1_cross_user_shadow_onboarding_blocked(client: TestClient) -> None:
    """Adversarial P1 regression: employee simulating another user's onboarding leaks zero HR record fields."""
    emp_h, _ = _me(client, "employee.demo@nexora.example", "NexoraDemo!Emp2026")
    res = client.post(
        "/api/v1/modules/shadow/simulate",
        headers=emp_h,
        json={
            "action_type": "onboarding_provision",
            "arguments": {"target_employee_identifier": "NXR-0085"},
            "persist": False,
        },
    )
    assert res.status_code == 200
    data = res.json()
    assert data["before_access"] == {}
    assert data["after_access"] == {}
    assert data["affected_resources"] == []
    assert data["eligible_if_approved"] is False


def test_p1_root_cause_analyze_requires_privileged_role(client: TestClient) -> None:
    """Adversarial P1 regression: regular employee cannot enumerate cross-user open tickets via root-cause/analyze."""
    emp_h, _ = _me(client, "employee.demo@nexora.example", "NexoraDemo!Emp2026")
    res = client.post("/api/v1/modules/root-cause/analyze", headers=emp_h, json={"persist": False})
    assert res.status_code == 403


def test_p1_direct_rest_standing_admin_blocked(client: TestClient) -> None:
    """Adversarial P1 regression: direct REST permission request also enforces POL-IT-ACCESS against standing admin."""
    emp_h, _ = _me(client, "employee.demo@nexora.example", "NexoraDemo!Emp2026")
    res = client.post(
        "/api/v1/permissions/requests",
        headers=emp_h,
        json={
            "resource_type": "repo",
            "resource_id": "nexora/core-api",
            "permission_level": "admin",
            "is_temporary": False,
            "justification": "Adversarial P1 direct REST standing admin attempt",
        },
    )
    assert res.status_code == 403
    assert "POL-IT-ACCESS" in res.text




