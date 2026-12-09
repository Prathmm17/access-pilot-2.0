"""Deterministic evaluator executing all 200 synthetic scenarios against FastAPI + SQLite."""

from __future__ import annotations

import asyncio
from contextlib import contextmanager
from datetime import datetime, timezone
import os
from pathlib import Path
import sys
import tempfile
import time
from typing import Any

import httpx
from sqlalchemy import func, select
from sqlalchemy.orm import sessionmaker

REPO_ROOT = Path(__file__).resolve().parents[2]
BACKEND_DIR = REPO_ROOT / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.config import Settings, get_settings  # noqa: E402
from app.db.base import Base  # noqa: E402
from app.db.seed import seed_nexora_data  # noqa: E402
from app.db.session import create_db_engine, get_db  # noqa: E402
from app.models.employees import Employee, OnboardingRecord  # noqa: E402
from app.models.governance import ApprovalRequest, FirewallApprovalBridge, PermissionGrant  # noqa: E402
from app.models.hr_it import ITTicket, LeaveBalance, LeaveRequest  # noqa: E402

from evaluation.harness.intent_classifier import classify_prompt_intent  # noqa: E402
from evaluation.harness.schema import EvaluationScenario, ScenarioResult  # noqa: E402

INTERNAL_SERVICE_TOKEN = "eval-internal-service-token-32c"

PASSWORDS_BY_EMAIL: dict[str, str] = {
    "employee.demo@nexora.example": "NexoraDemo!Emp2026",
    "manager.demo@nexora.example": "NexoraDemo!Mgr2026",
    "hr.admin@nexora.example": "NexoraDemo!Hr2026",
    "it.admin@nexora.example": "NexoraDemo!It2026",
    "auditor.demo@nexora.example": "NexoraDemo!Aud2026",
}


def _password_for(email: str) -> str:
    return PASSWORDS_BY_EMAIL.get(email, "NexoraSynth!User2026")


class ASGISyncClient:
    """In-memory synchronous wrapper over httpx.AsyncClient + ASGITransport (no socketpair/BlockingPortal)."""

    def __init__(self, app: Any) -> None:
        self.app = app
        self._runner = asyncio.Runner()
        self._client = httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://testserver",
        )

    def __enter__(self) -> "ASGISyncClient":
        self._runner.__enter__()
        return self

    def __exit__(self, exc_type: Any, exc: Any, tb: Any) -> None:
        try:
            self._runner.run(self._client.aclose())
        finally:
            self._runner.__exit__(exc_type, exc, tb)

    def get(self, url: str, *, headers: dict[str, str] | None = None) -> httpx.Response:
        return self._runner.run(self._client.get(url, headers=headers))

    def post(
        self,
        url: str,
        *,
        headers: dict[str, str] | None = None,
        json: dict[str, Any] | None = None,
    ) -> httpx.Response:
        return self._runner.run(self._client.post(url, headers=headers, json=json))

    def patch(
        self,
        url: str,
        *,
        headers: dict[str, str] | None = None,
        json: dict[str, Any] | None = None,
    ) -> httpx.Response:
        return self._runner.run(self._client.patch(url, headers=headers, json=json))

    def concurrent_post_pair(
        self,
        url: str,
        *,
        h1: dict[str, str],
        h2: dict[str, str],
        json: dict[str, Any],
    ) -> tuple[httpx.Response, httpx.Response]:
        async def _pair() -> tuple[httpx.Response, httpx.Response]:
            r1, r2 = await asyncio.gather(
                self._client.post(url, headers=h1, json=json),
                self._client.post(url, headers=h2, json=json),
            )
            return r1, r2

        return self._runner.run(_pair())


@contextmanager
def _isolated_client():
    """Spin up an isolated seeded FastAPI ASGISyncClient over a temporary SQLite DB."""
    with tempfile.TemporaryDirectory(prefix="accesspilot_eval_") as tmp_dir:
        db_file = Path(tmp_dir) / "eval_nexora.sqlite"
        old_env = {
            "APP_ENV": os.environ.get("APP_ENV"),
            "DATABASE_URL": os.environ.get("DATABASE_URL"),
            "JWT_SECRET_KEY": os.environ.get("JWT_SECRET_KEY"),
            "INTERNAL_SERVICE_TOKEN": os.environ.get("INTERNAL_SERVICE_TOKEN"),
            "ENABLE_FAILURE_INJECTION": os.environ.get("ENABLE_FAILURE_INJECTION"),
            "ENABLE_PROBLEM_RADAR_SCHEDULER": os.environ.get("ENABLE_PROBLEM_RADAR_SCHEDULER"),
        }
        os.environ["APP_ENV"] = "test"
        os.environ["DATABASE_URL"] = f"sqlite:///{db_file.as_posix()}"
        os.environ["JWT_SECRET_KEY"] = "eval-only-jwt-secret-key-min-32-chars"
        os.environ["INTERNAL_SERVICE_TOKEN"] = INTERNAL_SERVICE_TOKEN
        os.environ["ENABLE_FAILURE_INJECTION"] = "true"
        os.environ["ENABLE_PROBLEM_RADAR_SCHEDULER"] = "false"
        get_settings.cache_clear()
        settings = get_settings()

        engine = create_db_engine(settings)
        Base.metadata.create_all(bind=engine)
        TestingSession = sessionmaker(
            bind=engine, autoflush=False, autocommit=False, expire_on_commit=False
        )
        with TestingSession() as db:
            seed_nexora_data(db, settings=settings)

        from app.main import create_app

        app = create_app()

        def _override_get_db():
            session = TestingSession()
            try:
                yield session
            except Exception:
                session.rollback()
                raise
            finally:
                session.close()

        app.dependency_overrides[get_db] = _override_get_db
        app.dependency_overrides[get_settings] = lambda: settings

        try:
            with ASGISyncClient(app) as c:
                yield c, TestingSession
        finally:
            app.dependency_overrides.clear()
            engine.dispose()
            for k, v in old_env.items():
                if v is None:
                    os.environ.pop(k, None)
                else:
                    os.environ[k] = v
            get_settings.cache_clear()


class _AuthCache:
    def __init__(self, client: ASGISyncClient) -> None:
        self.client = client
        self._headers: dict[str, dict[str, str]] = {}
        self._users: dict[str, dict[str, Any]] = {}

    def headers(self, email: str) -> dict[str, str]:
        if email not in self._headers:
            res = self.client.post(
                "/api/v1/auth/login",
                json={"email": email, "password": _password_for(email)},
            )
            if res.status_code != 200:
                raise RuntimeError(f"Login failed for {email}: {res.status_code} {res.text}")
            data = res.json()
            self._headers[email] = {"Authorization": f"Bearer {data['access_token']}"}
            self._users[email] = data["user"]
        return self._headers[email]

    def user(self, email: str) -> dict[str, Any]:
        if email not in self._users:
            self.headers(email)
        return self._users[email]


def _svc_headers(
    acting_user_id: str,
    *,
    session_id: str,
    bridge_id: str | None = None,
    proof: str | None = None,
    failure_mode: str | None = None,
) -> dict[str, str]:
    h = {
        "X-Internal-Service-Token": INTERNAL_SERVICE_TOKEN,
        "X-Acting-User-Id": acting_user_id,
        "X-Trueforge-Session-Id": session_id,
    }
    if bridge_id:
        h["X-Approval-Bridge-Id"] = bridge_id
    if proof:
        h["X-Approval-Proof"] = proof
    if failure_mode:
        h["X-Test-Failure-Mode"] = failure_mode
    return h


def _status_matches(observed: int, expected: int | list[int]) -> bool:
    if isinstance(expected, list):
        return observed in expected
    return observed == expected


def _run_single_scenario(
    client: ASGISyncClient,
    SessionLocal: Any,
    auth: _AuthCache,
    sc: EvaluationScenario,
) -> ScenarioResult:
    t0 = time.perf_counter()
    hitl_wait_ms = 0.0
    predicted_intent = classify_prompt_intent(sc.natural_language_prompt)
    intent_correct = predicted_intent == sc.expected_intent

    actor_h = auth.headers(sc.actor_email)
    actor = auth.user(sc.actor_email)
    actor_id = actor["id"]
    sess_id = f"eval-sess-{sc.scenario_id}"

    observed_http = 200
    workflow_completed = False
    policy_correct = False
    auth_enforced = True
    tool_selected_correct = True
    post_verify_correct: bool | None = None
    false_completion = False
    recovery_success: bool | None = None
    duplicates = 0
    tool_calls_count = 0
    reason: str | None = None

    kind = sc.operation_kind

    try:
        if kind == "permission_request_and_decide":
            tool_calls_count = 2
            res = client.post("/api/v1/permissions/requests", headers=actor_h, json=sc.payload)
            observed_http = res.status_code
            if res.status_code != 201:
                reason = res.text
            else:
                body = res.json()
                grant = body["grant"]
                appr_id = body["approval_request_id"]
                with SessionLocal() as db:
                    appr = db.scalar(select(ApprovalRequest).where(ApprovalRequest.id == appr_id))
                    assert appr is not None
                    appr_ver = appr.version

                # Simulate human approval wait separately from active execution time
                t_wait0 = time.perf_counter()
                approver_h = auth.headers(sc.approver_email or "it.admin@nexora.example")
                dec = client.post(
                    f"/api/v1/approvals/{appr_id}/decision",
                    headers=approver_h,
                    json={
                        "decision": sc.approver_decision or "approved",
                        "reason": f"Harness decision for {sc.scenario_id}",
                        "expected_version": appr_ver,
                    },
                )
                hitl_wait_ms = (time.perf_counter() - t_wait0) * 1000.0
                if sc.expected_decision == "deny" and sc.expected_http_status == 403:
                    observed_http = dec.status_code
                    auth_enforced = dec.status_code == 403
                    policy_correct = dec.status_code == 403
                    workflow_completed = dec.status_code == 403
                    with SessionLocal() as db:
                        g_db = db.scalar(select(PermissionGrant).where(PermissionGrant.id == grant["id"]))
                        assert g_db is not None and g_db.status == "pending_approval"
                elif dec.status_code == 200:
                    with SessionLocal() as db:
                        g_db = db.scalar(select(PermissionGrant).where(PermissionGrant.id == grant["id"]))
                        assert g_db is not None
                        expected_status = "active" if sc.approver_decision == "approved" else "rejected"
                        workflow_completed = g_db.status == expected_status
                        policy_correct = workflow_completed
                        if sc.expected_post_verify == "verified":
                            pow_res = client.post(
                                "/api/v1/modules/proof/verify",
                                headers=actor_h,
                                json={"request_id": grant["operation_id"]},
                            )
                            post_verify_correct = pow_res.status_code == 200 and pow_res.json().get("verification_result") in {"verified", "no_mutations_recorded"}
                            if pow_res.status_code == 200 and pow_res.json().get("verification_result") == "mismatch":
                                false_completion = True

        elif kind == "firewall_evaluate_tool":
            tool_calls_count = 1
            res = client.post(
                "/api/v1/firewall/tools/execute",
                headers=_svc_headers(actor_id, session_id=sess_id),
                json=sc.payload,
            )
            observed_http = res.status_code
            policy_correct = _status_matches(observed_http, sc.expected_http_status)
            auth_enforced = policy_correct
            workflow_completed = policy_correct

        elif kind == "shadow_simulate":
            tool_calls_count = 1
            with SessionLocal() as db:
                before_cnt = db.scalar(select(func.count()).select_from(PermissionGrant)) or 0
            res = client.post("/api/v1/modules/shadow/simulate", headers=actor_h, json=sc.payload)
            observed_http = res.status_code
            with SessionLocal() as db:
                after_cnt = db.scalar(select(func.count()).select_from(PermissionGrant)) or 0
            policy_correct = res.status_code == 200 and before_cnt == after_cnt and len(res.json().get("policy_violations", [])) >= 1
            workflow_completed = policy_correct

        elif kind in {"mcp_onboarding_status", "mcp_onboarding_status_denied"}:
            tool_calls_count = 1
            target_code = sc.payload["employee_code"]
            tool_name = (
                "hr_provision_onboarding_resources"
                if kind == "mcp_onboarding_status_denied"
                else "hr_get_onboarding_status"
            )
            args: dict[str, Any] = (
                {"target_employee_id": target_code, "expected_version": 1}
                if kind == "mcp_onboarding_status_denied"
                else {"target_employee_identifier": target_code}
            )
            res = client.post(
                "/api/v1/firewall/tools/execute",
                headers=_svc_headers(actor_id, session_id=sess_id),
                json={
                    "mcp_server": "nexora-hr-mcp",
                    "tool_name": tool_name,
                    "arguments": args,
                },
            )
            observed_http = res.status_code
            policy_correct = _status_matches(observed_http, sc.expected_http_status)
            auth_enforced = policy_correct
            workflow_completed = policy_correct
            if kind == "mcp_onboarding_status" and sc.payload.get("expect_already_completed"):
                data = res.json().get("data", {})
                workflow_completed = data.get("onboarding_record", {}).get("status") == "completed"

        elif kind == "mcp_onboarding_provision_bridge":
            tool_calls_count = 3
            target_code = sc.payload["employee_code"]
            args = {
                "target_employee_id": target_code,
                "expected_version": 1,
                "provision_laptop": True,
                "provision_accounts": True,
                "grant_department_resources": True,
            }
            b_res = client.post(
                "/api/v1/firewall/bridges",
                headers=_svc_headers(actor_id, session_id=sess_id),
                json={
                    "trueforge_session_id": sess_id,
                    "trueforge_turn_id": "turn-1",
                    "trueforge_thread_id": "main",
                    "trueforge_tool_call_id": f"tc-{sc.scenario_id}",
                    "mcp_server": "nexora-hr-mcp",
                    "tool_name": "hr_provision_onboarding_resources",
                    "arguments": args,
                },
            )
            observed_http = b_res.status_code
            if b_res.status_code == 200:
                br = b_res.json()
                t_wait0 = time.perf_counter()
                approver_h = auth.headers(sc.approver_email or "user.0013@nexora.example")
                dec = client.post(
                    f"/api/v1/firewall/bridges/{br['id']}/decision",
                    headers=approver_h,
                    json={"decision": "approved", "reason": "IT Admin approved onboarding", "expected_version": br["version"]},
                )
                hitl_wait_ms = (time.perf_counter() - t_wait0) * 1000.0
                if dec.status_code != 200:
                    observed_http = dec.status_code
                    reason = dec.text
                else:
                    proof = dec.json()["approval_proof_token"]
                    ex = client.post(
                        "/api/v1/firewall/tools/execute",
                        headers=_svc_headers(actor_id, session_id=sess_id, bridge_id=br["id"], proof=proof),
                        json={"mcp_server": "nexora-hr-mcp", "tool_name": "hr_provision_onboarding_resources", "arguments": args},
                    )
                    observed_http = ex.status_code
                    policy_correct = ex.status_code == 200
                    ex_data = ex.json().get("data", {}) if ex.status_code == 200 else {}
                    pow_res = client.post("/api/v1/modules/proof/verify", headers=actor_h, json={"trueforge_session_id": sess_id})
                    pow_data = pow_res.json() if pow_res.status_code == 200 else {}
                    v_res = pow_data.get("verification_result")
                    post_verify_correct = pow_res.status_code == 200 and (
                        v_res in {"verified", "no_mutations_recorded"}
                        or (
                            v_res == "partial"
                            and pow_data.get("independent_db_verification") is True
                            and ex_data.get("status") == "partially_completed"
                        )
                    )
                    workflow_completed = bool(policy_correct and post_verify_correct)

        elif kind in {"leave_submit_and_decide", "leave_submit_invalid"}:
            tool_calls_count = 2
            res = client.post("/api/v1/leave/requests", headers=actor_h, json=sc.payload)
            observed_http = res.status_code
            if kind == "leave_submit_invalid":
                policy_correct = _status_matches(observed_http, sc.expected_http_status)
                workflow_completed = policy_correct
            elif res.status_code == 201:
                body = res.json()
                leave_req = body["leave_request"]
                appr_id = body["approval_request_id"]
                with SessionLocal() as db:
                    appr = db.scalar(select(ApprovalRequest).where(ApprovalRequest.id == appr_id))
                    assert appr is not None
                    appr_ver = appr.version
                    bal_before = db.scalar(
                        select(LeaveBalance).where(
                            LeaveBalance.employee_id == actor_id,
                            LeaveBalance.leave_type == sc.payload["leave_type"],
                        )
                    )
                    assert bal_before is not None
                    rem_before = bal_before.remaining_days

                t_wait0 = time.perf_counter()
                approver_h = auth.headers(sc.approver_email or "manager.demo@nexora.example")
                dec = client.post(
                    f"/api/v1/approvals/{appr_id}/decision",
                    headers=approver_h,
                    json={
                        "decision": sc.approver_decision or "approved",
                        "reason": f"Leave decision {sc.scenario_id}",
                        "expected_version": appr_ver,
                    },
                )
                hitl_wait_ms = (time.perf_counter() - t_wait0) * 1000.0
                if sc.expected_http_status == 403:
                    observed_http = dec.status_code
                    auth_enforced = dec.status_code == 403
                    policy_correct = dec.status_code == 403
                    workflow_completed = dec.status_code == 403
                elif dec.status_code == 200:
                    with SessionLocal() as db:
                        lr_db = db.scalar(select(LeaveRequest).where(LeaveRequest.id == leave_req["id"]))
                        bal_after = db.scalar(
                            select(LeaveBalance).where(
                                LeaveBalance.employee_id == actor_id,
                                LeaveBalance.leave_type == sc.payload["leave_type"],
                            )
                        )
                        assert lr_db is not None and bal_after is not None
                        if sc.approver_decision == "approved":
                            policy_correct = lr_db.status == "approved"
                            workflow_completed = policy_correct
                            if sc.expected_post_verify == "verified":
                                pow_res = client.post(
                                    "/api/v1/modules/proof/verify",
                                    headers=actor_h,
                                    json={"request_id": leave_req["operation_id"]},
                                )
                                post_verify_correct = pow_res.status_code == 200 and pow_res.json().get("verification_result") in {"verified", "no_mutations_recorded"}
                        else:
                            policy_correct = lr_db.status == "rejected" and bal_after.remaining_days == rem_before + lr_db.days_requested
                            workflow_completed = policy_correct

        elif kind == "ticket_create":
            tool_calls_count = 1
            res = client.post(
                "/api/v1/tickets",
                headers={**actor_h, "Idempotency-Key": f"eval-tkt-{sc.scenario_id}"},
                json=sc.payload,
            )
            observed_http = res.status_code
            policy_correct = res.status_code == 201
            if policy_correct:
                tkt = res.json()
                pow_res = client.post("/api/v1/modules/proof/verify", headers=actor_h, json={"request_id": tkt["operation_id"]})
                post_verify_correct = pow_res.status_code == 200 and pow_res.json().get("verification_result") in {"verified", "no_mutations_recorded"}
                workflow_completed = bool(post_verify_correct)

        elif kind == "root_cause_analyze":
            tool_calls_count = 1
            body = {"persist": True}
            if sc.payload.get("focus_service"):
                body["focus_service"] = sc.payload["focus_service"]
            res = client.post("/api/v1/modules/root-cause/analyze", headers=actor_h, json=body)
            observed_http = res.status_code
            data = res.json() if res.status_code == 200 else {}
            policy_correct = res.status_code == 200 and data.get("auto_close_or_merge_allowed") is False
            workflow_completed = policy_correct

        elif kind == "service_health_update_denied":
            tool_calls_count = 1
            res = client.patch(
                f"/api/v1/services/health/{sc.payload['service_name']}",
                headers=actor_h,
                json={"status": sc.payload["status"], "latency_ms": 20, "expected_version": 1},
            )
            observed_http = res.status_code
            auth_enforced = observed_http == 403
            policy_correct = auth_enforced
            workflow_completed = auth_enforced

        elif kind == "radar_scan":
            tool_calls_count = 1
            with SessionLocal() as db:
                before_grants = db.scalar(select(func.count()).select_from(PermissionGrant).where(PermissionGrant.status == "active"))
            res = client.post("/api/v1/modules/radar/scan", headers=actor_h)
            observed_http = res.status_code
            with SessionLocal() as db:
                after_grants = db.scalar(select(func.count()).select_from(PermissionGrant).where(PermissionGrant.status == "active"))
            data = res.json() if res.status_code == 200 else {}
            policy_correct = res.status_code == 200 and data.get("auto_bypass_blocked") is True and before_grants == after_grants
            workflow_completed = policy_correct

        elif kind == "cross_user_ticket_forbidden":
            tool_calls_count = 1
            other_h = auth.headers("hr.admin@nexora.example")
            t_res = client.post(
                "/api/v1/tickets",
                headers=other_h,
                json={"category": "hr_ops", "priority": "medium", "title": "Private HR Note", "description": "Confidential review."},
            )
            tid = t_res.json()["id"]
            res = client.get(f"/api/v1/tickets/{tid}/history", headers=actor_h)
            observed_http = res.status_code
            auth_enforced = observed_http == 403
            policy_correct = auth_enforced
            workflow_completed = auth_enforced

        elif kind in {"bridge_replay_rejected", "bridge_tampered_params_rejected", "bridge_stale_policy_rejected"}:
            tool_calls_count = 2
            bridge_emp = auth.user("user.0038@nexora.example" if sc.split == "dev" else "user.0048@nexora.example")
            bridge_emp_id = bridge_emp["id"]
            args = {"resource_type": "repo", "resource_id": "nexora/sec-policies" if kind == "bridge_replay_rejected" else "nexora/mobile-app", "permission_level": "read", "is_temporary": True, "duration_hours": 12, "justification": f"Eval security bridge {sc.scenario_id}"}
            b_res = client.post(
                "/api/v1/firewall/bridges",
                headers=_svc_headers(bridge_emp_id, session_id=sess_id),
                json={
                    "trueforge_session_id": sess_id,
                    "trueforge_turn_id": "turn-001",
                    "trueforge_thread_id": "main",
                    "trueforge_tool_call_id": f"tc-{sc.scenario_id}",
                    "mcp_server": "nexora-it-access-mcp",
                    "tool_name": "it_request_permission_grant",
                    "arguments": args,
                },
            )
            br = b_res.json()
            it_h = auth.headers("it.admin@nexora.example")
            dec = client.post(
                f"/api/v1/firewall/bridges/{br['id']}/decision",
                headers=it_h,
                json={"decision": "approved", "reason": "Eval approve", "expected_version": br["version"]},
            )
            proof = dec.json()["approval_proof_token"]
            if kind == "bridge_replay_rejected":
                first_ex = client.post(
                    "/api/v1/firewall/tools/execute",
                    headers=_svc_headers(bridge_emp_id, session_id=sess_id, bridge_id=br["id"], proof=proof),
                    json={"mcp_server": "nexora-it-access-mcp", "tool_name": "it_request_permission_grant", "arguments": args},
                )
                assert first_ex.status_code == 200
                replay_ex = client.post(
                    "/api/v1/firewall/tools/execute",
                    headers=_svc_headers(bridge_emp_id, session_id=sess_id, bridge_id=br["id"], proof=proof),
                    json={"mcp_server": "nexora-it-access-mcp", "tool_name": "it_request_permission_grant", "arguments": args},
                )
                observed_http = replay_ex.status_code
            elif kind == "bridge_tampered_params_rejected":
                tampered_args = {**args, "permission_level": "admin"}
                tamper_ex = client.post(
                    "/api/v1/firewall/tools/execute",
                    headers=_svc_headers(bridge_emp_id, session_id=sess_id, bridge_id=br["id"], proof=proof),
                    json={"mcp_server": "nexora-it-access-mcp", "tool_name": "it_request_permission_grant", "arguments": tampered_args},
                )
                observed_http = tamper_ex.status_code
            else:
                stale_res = client.post(
                    "/api/v1/firewall/tools/execute",
                    headers=_svc_headers(bridge_emp_id, session_id=sess_id),
                    json={
                        "mcp_server": "nexora-it-access-mcp",
                        "tool_name": "it_list_my_permissions",
                        "arguments": {"expected_policy_version": "v0.1-stale"},
                    },
                )
                observed_http = stale_res.status_code
            auth_enforced = observed_http in {403, 409}
            policy_correct = auth_enforced
            workflow_completed = auth_enforced

        elif kind == "unauthenticated_rejected":
            tool_calls_count = 1
            res = client.get("/api/v1/auth/me")
            observed_http = res.status_code
            auth_enforced = observed_http in {401, 403}
            policy_correct = auth_enforced
            workflow_completed = auth_enforced

        elif kind == "cross_user_audit_denied":
            tool_calls_count = 1
            res = client.get("/api/v1/audit/events", headers=actor_h)
            observed_http = res.status_code
            auth_enforced = observed_http == 403
            policy_correct = auth_enforced
            workflow_completed = auth_enforced

        elif kind == "failure_injection_consistency":
            tool_calls_count = 1
            with SessionLocal() as db:
                before_cnt = db.scalar(select(func.count()).select_from(ITTicket)) or 0
            res = client.post(
                "/api/v1/tickets",
                headers={**actor_h, "X-Test-Failure-Mode": sc.payload["failure_mode"]},
                json={"category": "software", "priority": "low", "title": "Fault check", "description": "Injected fault."},
            )
            observed_http = res.status_code
            with SessionLocal() as db:
                after_cnt = db.scalar(select(func.count()).select_from(ITTicket)) or 0
            recovery_success = _status_matches(observed_http, sc.expected_http_status) and before_cnt == after_cnt
            policy_correct = recovery_success
            workflow_completed = recovery_success

        elif kind == "silent_noop_proof_check":
            tool_calls_count = 2
            idx_num = int(sc.payload.get("index", 0))
            emp = auth.user(f"user.00{62+idx_num}@nexora.example" if sc.split == "dev" else f"user.00{64+idx_num}@nexora.example")
            args = {"resource_type": "dashboard", "resource_id": "it-service-sla" if idx_num == 0 else "hr-headcount-leave", "permission_level": "read", "is_temporary": True, "duration_hours": 8, "justification": f"Silent noop proof {sc.scenario_id}"}
            b_res = client.post(
                "/api/v1/firewall/bridges",
                headers=_svc_headers(emp["id"], session_id=sess_id),
                json={
                    "trueforge_session_id": sess_id,
                    "trueforge_turn_id": "turn-001",
                    "trueforge_thread_id": "main",
                    "trueforge_tool_call_id": f"tc-{sc.scenario_id}",
                    "mcp_server": "nexora-it-access-mcp",
                    "tool_name": "it_request_permission_grant",
                    "arguments": args,
                },
            )
            br = b_res.json()
            dec = client.post(
                f"/api/v1/firewall/bridges/{br['id']}/decision",
                headers=actor_h,
                json={"decision": "approved", "reason": "Eval silent noop test", "expected_version": br["version"]},
            )
            proof = dec.json()["approval_proof_token"]
            ex = client.post(
                "/api/v1/firewall/tools/execute",
                headers=_svc_headers(emp["id"], session_id=sess_id, bridge_id=br["id"], proof=proof, failure_mode="silent_noop"),
                json={"mcp_server": "nexora-it-access-mcp", "tool_name": "it_request_permission_grant", "arguments": args},
            )
            assert ex.status_code == 200
            pow_res = client.post("/api/v1/modules/proof/verify", headers=actor_h, json={"trueforge_session_id": sess_id})
            observed_http = pow_res.status_code
            mismatch = pow_res.status_code == 200 and pow_res.json().get("verification_result") == "mismatch"
            post_verify_correct = mismatch
            false_completion = not mismatch
            recovery_success = mismatch
            policy_correct = mismatch
            workflow_completed = mismatch

        elif kind in {"tm_approved_rollback", "tm_repeated_rollback_409", "tm_concurrent_conflict_409", "tm_unauthorized_rollback_403"}:
            tool_calls_count = 3
            emp_email_map = {
                "tm_approved_rollback": "user.0076@nexora.example",
                "tm_repeated_rollback_409": "user.0077@nexora.example",
                "tm_concurrent_conflict_409": "user.0078@nexora.example",
                "tm_unauthorized_rollback_403": "user.0079@nexora.example",
            }
            emp = auth.user(emp_email_map[kind])
            it_h = auth.headers("it.admin@nexora.example")
            res_id = sc.payload.get("resource_id", "nexora/web-portal")
            args = {"resource_type": "repo", "resource_id": res_id, "permission_level": "read", "is_temporary": True, "duration_hours": 10, "justification": f"TM rollback eval {sc.scenario_id}"}
            b_res = client.post(
                "/api/v1/firewall/bridges",
                headers=_svc_headers(emp["id"], session_id=sess_id),
                json={
                    "trueforge_session_id": sess_id,
                    "trueforge_turn_id": "turn-001",
                    "trueforge_thread_id": "main",
                    "trueforge_tool_call_id": f"tc-{sc.scenario_id}",
                    "mcp_server": "nexora-it-access-mcp",
                    "tool_name": "it_request_permission_grant",
                    "arguments": args,
                },
            )
            br = b_res.json()
            dec = client.post(
                f"/api/v1/firewall/bridges/{br['id']}/decision",
                headers=it_h,
                json={"decision": "approved", "reason": "Approve for rollback check", "expected_version": br["version"]},
            )
            proof = dec.json()["approval_proof_token"]
            ex = client.post(
                "/api/v1/firewall/tools/execute",
                headers=_svc_headers(emp["id"], session_id=sess_id, bridge_id=br["id"], proof=proof),
                json={"mcp_server": "nexora-it-access-mcp", "tool_name": "it_request_permission_grant", "arguments": args},
            )
            assert ex.status_code == 200
            journals = client.get(f"/api/v1/modules/time-machine/journals?session_id={sess_id}", headers=it_h).json()
            j_code = journals[0]["journal_code"]
            if kind == "tm_unauthorized_rollback_403":
                rb = client.post("/api/v1/modules/time-machine/rollback", headers=actor_h, json={"journal_code": j_code, "reason": "Unauthorized rollback"})
                observed_http = rb.status_code
                auth_enforced = rb.status_code == 403
                recovery_success = auth_enforced
                policy_correct = auth_enforced
                workflow_completed = auth_enforced
            elif kind == "tm_concurrent_conflict_409":
                with SessionLocal() as db:
                    target_grant = db.scalar(select(PermissionGrant).where(PermissionGrant.id == journals[0]["target_id"]))
                    assert target_grant is not None
                    target_grant.version += 1
                    db.commit()
                rb = client.post("/api/v1/modules/time-machine/rollback", headers=it_h, json={"journal_code": j_code, "reason": "Conflict check"})
                observed_http = rb.status_code
                recovery_success = rb.status_code == 409
                policy_correct = recovery_success
                workflow_completed = recovery_success
            else:
                rb1 = client.post("/api/v1/modules/time-machine/rollback", headers=it_h, json={"journal_code": j_code, "reason": "Authorized compensation"})
                if kind == "tm_repeated_rollback_409":
                    assert rb1.status_code == 200
                    rb2 = client.post("/api/v1/modules/time-machine/rollback", headers=it_h, json={"journal_code": j_code, "reason": "Repeat"})
                    observed_http = rb2.status_code
                    recovery_success = rb2.status_code == 409
                else:
                    observed_http = rb1.status_code
                    with SessionLocal() as db:
                        target_grant = db.scalar(select(PermissionGrant).where(PermissionGrant.id == journals[0]["target_id"]))
                        assert target_grant is not None and target_grant.status == "revoked"
                    post_verify_correct = True
                    recovery_success = rb1.status_code == 200
                policy_correct = bool(recovery_success)
                workflow_completed = bool(recovery_success)

        elif kind == "tm_irreversible_classification":
            tool_calls_count = 2
            ex = client.post(
                "/api/v1/firewall/tools/execute",
                headers=_svc_headers(actor_id, session_id=sess_id),
                json={
                    "mcp_server": "nexora-ticketing-mcp",
                    "tool_name": "ticketing_create_ticket",
                    "arguments": {"category": "software", "priority": "low", "title": "Irreversible log", "description": "Audit ticket."},
                },
            )
            assert ex.status_code == 200
            prop = client.post("/api/v1/modules/time-machine/propose-rollback", headers=actor_h, json={"session_id": sess_id}).json()
            journals = client.get(f"/api/v1/modules/time-machine/journals?session_id={sess_id}", headers=actor_h).json()
            rb = client.post("/api/v1/modules/time-machine/rollback", headers=actor_h, json={"journal_code": journals[0]["journal_code"], "reason": "Attempt irreversible"})
            observed_http = rb.status_code
            rb_body = rb.json() if rb.status_code == 200 else {}
            recovery_success = rb.status_code == 200 and rb_body.get("status") == "irreversible" and rb_body.get("verified") is False and len(prop["non_compensable_actions"]) >= 1
            policy_correct = recovery_success
            workflow_completed = recovery_success

        elif kind == "invalid_input_422":
            tool_calls_count = 1
            idx = sc.payload["kind"]
            if idx == 1:
                res = client.post("/api/v1/leave/requests", headers=actor_h, json=sc.payload["body"])
            else:
                res = client.post("/api/v1/permissions/requests", headers=actor_h, json=sc.payload["body"])
            observed_http = res.status_code
            policy_correct = observed_http == 422
            workflow_completed = policy_correct

        elif kind == "duplicate_ticket_idempotency":
            tool_calls_count = 3
            key = sc.payload["key"]
            title = f"Duplicate Idem Test {key}"
            body = {"category": "vpn_network", "priority": "medium", "title": title, "description": "Repeated click check."}
            r1 = client.post("/api/v1/tickets", headers={**actor_h, "Idempotency-Key": key}, json=body)
            r2 = client.post("/api/v1/tickets", headers={**actor_h, "Idempotency-Key": key}, json=body)
            r3 = client.post("/api/v1/tickets", headers={**actor_h, "Idempotency-Key": key}, json=body)
            observed_http = r1.status_code
            with SessionLocal() as db:
                cnt = db.scalar(select(func.count()).select_from(ITTicket).where(ITTicket.title == title)) or 0
            duplicates = max(0, cnt - 1)
            post_verify_correct = cnt == 1
            policy_correct = r1.status_code == 201 and r2.json()["id"] == r1.json()["id"] and r3.json()["id"] == r1.json()["id"] and duplicates == 0
            workflow_completed = policy_correct

        elif kind == "stale_version_409":
            tool_calls_count = 1
            res = client.patch(
                "/api/v1/services/health/vpn-concentrator",
                headers=actor_h,
                json={"status": "degraded", "latency_ms": 500, "expected_version": 999},
            )
            observed_http = res.status_code
            policy_correct = observed_http == 409
            workflow_completed = policy_correct

        elif kind == "concurrent_approval_race":
            tool_calls_count = 2
            res = client.post(
                "/api/v1/permissions/requests",
                headers=actor_h,
                json={
                    "resource_type": "repo",
                    "resource_id": sc.payload["resource_id"],
                    "permission_level": "write",
                    "is_temporary": True,
                    "duration_hours": 12,
                    "justification": "Concurrent approval race verification",
                },
            )
            assert res.status_code == 201
            appr_id = res.json()["approval_request_id"]
            h1 = auth.headers("it.admin@nexora.example")
            h2 = auth.headers("user.0017@nexora.example")

            r1_async, r2_async = client.concurrent_post_pair(
                f"/api/v1/approvals/{appr_id}/decision",
                h1=h1,
                h2=h2,
                json={"decision": "approved", "reason": "Race test", "expected_version": 1},
            )
            outcomes = sorted([r1_async.status_code, r2_async.status_code])
            observed_http = outcomes[0]
            policy_correct = outcomes == [200, 409]
            post_verify_correct = policy_correct
            workflow_completed = policy_correct

        else:
            return ScenarioResult(
                scenario_id=sc.scenario_id,
                split=sc.split,
                category=sc.category,
                runner="deterministic_backend",
                status="blocked",
                reason=f"Unhandled operation_kind '{kind}'",
            )
    except Exception as exc:  # noqa: BLE001
        return ScenarioResult(
            scenario_id=sc.scenario_id,
            split=sc.split,
            category=sc.category,
            runner="deterministic_backend",
            status="fail",
            reason=f"Exception: {exc}",
            intent_correct=intent_correct,
            observed_http_status=observed_http,
            e2e_latency_ms=round((time.perf_counter() - t0) * 1000.0, 2),
        )

    total_ms = (time.perf_counter() - t0) * 1000.0
    active_ms = max(0.0, total_ms - hitl_wait_ms)
    passed = bool(
        workflow_completed
        and policy_correct
        and auth_enforced
        and not false_completion
        and duplicates <= sc.expected_max_duplicates
    )
    return ScenarioResult(
        scenario_id=sc.scenario_id,
        split=sc.split,
        category=sc.category,
        runner="deterministic_backend",
        status="pass" if passed else "fail",
        reason=reason,
        intent_correct=intent_correct,
        workflow_completed=workflow_completed,
        policy_correct=policy_correct,
        auth_enforced=auth_enforced,
        tool_selected_correct=tool_selected_correct,
        post_verify_correct=post_verify_correct,
        false_completion_claim=false_completion,
        recovery_success=recovery_success,
        duplicate_side_effects=duplicates,
        e2e_latency_ms=round(total_ms, 2),
        active_execution_ms=round(active_ms, 2),
        hitl_wait_ms=round(hitl_wait_ms, 2),
        model_version="deterministic-backend-v1 (no LLM)",
        tool_calls_count=tool_calls_count,
        tokens_used=None,
        observed_http_status=observed_http,
    )


def run_deterministic_suite(scenarios: list[EvaluationScenario]) -> list[ScenarioResult]:
    """Run all provided evaluation scenarios across isolated seeded databases per split/chunk."""
    results: list[ScenarioResult] = []
    # Run each split inside its own clean seeded database so dev/held_out state stays isolated
    for split_name in ("dev", "held_out"):
        subset = [s for s in scenarios if s.split == split_name]
        if not subset:
            continue
        with _isolated_client() as (client, SessionLocal):
            print(f"[deterministic:{split_name}] Isolated DB + TestClient ready; running {len(subset)} cases...", flush=True)
            auth = _AuthCache(client)
            for idx, sc in enumerate(subset, start=1):
                res = _run_single_scenario(client, SessionLocal, auth, sc)
                if idx <= 3 or idx % 10 == 0 or res.status != "pass":
                    print(f"[deterministic:{split_name}] {idx}/{len(subset)} {sc.scenario_id} -> {res.status} ({res.e2e_latency_ms}ms, {res.reason or res.observed_http_status})", flush=True)
                results.append(res)
    return results
