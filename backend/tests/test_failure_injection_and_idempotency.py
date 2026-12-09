from fastapi.testclient import TestClient
from app.core.config import Settings
from tests.conftest import auth_headers


def test_idempotency_and_stale_version_conflict(client: TestClient) -> None:
    emp_h = auth_headers(client, "employee.demo@nexora.example", "NexoraDemo!Emp2026")
    it_h = auth_headers(client, "it.admin@nexora.example", "NexoraDemo!It2026")

    payload = {
        "category": "vpn_network",
        "priority": "high",
        "title": "Idempotent ticket check",
        "description": "Testing duplicate submission protection.",
    }
    r1 = client.post(
        "/api/v1/tickets",
        headers={**emp_h, "Idempotency-Key": "tkt-idem-001"},
        json=payload,
    )
    assert r1.status_code == 201
    r2 = client.post(
        "/api/v1/tickets",
        headers={**emp_h, "Idempotency-Key": "tkt-idem-001"},
        json=payload,
    )
    assert r2.status_code == 201
    assert r1.json()["id"] == r2.json()["id"]
    assert r1.json()["ticket_code"] == r2.json()["ticket_code"]

    # Same key with different payload -> 409 Conflict
    r_diff = client.post(
        "/api/v1/tickets",
        headers={**emp_h, "Idempotency-Key": "tkt-idem-001"},
        json={**payload, "title": "Different title"},
    )
    assert r_diff.status_code == 409

    # Stale optimistic version -> 409 Conflict
    stale = client.patch(
        f"/api/v1/tickets/{r1.json()['id']}",
        headers=it_h,
        json={"status": "in_progress", "note": "Stale test", "expected_version": 99},
    )
    assert stale.status_code == 409


def test_controlled_failure_injection_modes(client: TestClient) -> None:
    emp_h = auth_headers(client, "employee.demo@nexora.example", "NexoraDemo!Emp2026")
    aud_h = auth_headers(client, "auditor.demo@nexora.example", "NexoraDemo!Aud2026")

    sample_ticket = {
        "category": "access",
        "priority": "low",
        "title": "Failure injection test",
        "description": "Verifying controlled failure modes.",
    }

    assert (
        client.post(
            "/api/v1/tickets",
            headers={**emp_h, "X-Test-Failure-Mode": "timeout"},
            json=sample_ticket,
        ).status_code
        == 504
    )
    rl = client.post(
        "/api/v1/tickets",
        headers={**emp_h, "X-Test-Failure-Mode": "rate_limit"},
        json=sample_ticket,
    )
    assert rl.status_code == 429
    assert rl.headers.get("Retry-After") == "30"

    assert (
        client.post(
            "/api/v1/tickets",
            headers={**emp_h, "X-Test-Failure-Mode": "duplicate_request"},
            json=sample_ticket,
        ).status_code
        == 409
    )
    assert (
        client.post(
            "/api/v1/tickets",
            headers={**emp_h, "X-Test-Failure-Mode": "stale_record"},
            json=sample_ticket,
        ).status_code
        == 409
    )
    assert (
        client.post(
            "/api/v1/tickets",
            headers={**emp_h, "X-Test-Failure-Mode": "service_failure"},
            json=sample_ticket,
        ).status_code
        == 503
    )

    # Partial workflow failure persists Step 1 receipt & partial failure audit event before returning 502
    partial = client.post(
        "/api/v1/workflows/sessions",
        headers={**emp_h, "X-Test-Failure-Mode": "partial_workflow_failure"},
        json={
            "trueforge_session_id": "tf-partial-test-001",
            "agent_name": "accesspilot-helpdesk",
            "title": "Partial failure drill",
            "goal": "Demonstrate step 1 receipt + step 2 failure.",
            "steps": ["Step 1 preflight", "Step 2 downstream dispatch"],
        },
    )
    assert partial.status_code == 502

    sessions = client.get("/api/v1/workflows/sessions", headers=emp_h).json()
    failed_sess = next(
        s for s in sessions if s["trueforge_session_id"] == "tf-partial-test-001"
    )
    assert failed_sess["status"] == "failed"

    audits = client.get(
        "/api/v1/audit/events?action=workflow.partial_failure", headers=aud_h
    ).json()
    assert len(audits) >= 1


def test_failure_injection_disabled_by_default() -> None:
    default_settings = Settings(APP_ENV="development", ENABLE_FAILURE_INJECTION=False)
    assert default_settings.failure_injection_allowed is False
    prod_settings = Settings(
        APP_ENV="production",
        ENABLE_FAILURE_INJECTION=True,
        JWT_SECRET_KEY="a-valid-32-char-production-secret-key-value",
    )
    assert prod_settings.failure_injection_allowed is False
