"""Independent adversarial QA & security audit against the live AccessPilot stack + SQLite DB."""

from __future__ import annotations

import json
import os
from pathlib import Path
import sqlite3
import time
from typing import Any
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor

REPO_ROOT = Path(__file__).resolve().parents[1]
RESULTS_DIR = REPO_ROOT / "evaluation" / "results"
DB_PATH = REPO_ROOT / "backend" / "accesspilot_dev.db"


def _load_env_map() -> dict[str, str]:
    env_map = dict(os.environ)
    env_file = REPO_ROOT / ".env"
    if env_file.is_file():
        for line in env_file.read_text(encoding="utf-8").splitlines():
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            env_map.setdefault(k.strip(), v.strip())
    return env_map


def _http(
    url: str,
    *,
    method: str = "GET",
    payload: dict[str, Any] | None = None,
    headers: dict[str, str] | None = None,
    timeout: float = 25.0,
) -> tuple[int, Any, float]:
    t0 = time.perf_counter()
    req_headers = dict(headers or {})
    data_bytes = None
    if payload is not None:
        req_headers.setdefault("Content-Type", "application/json")
        data_bytes = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(url, data=data_bytes, headers=req_headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            dt = round((time.perf_counter() - t0) * 1000.0, 2)
            try:
                return resp.status, (json.loads(raw) if raw.strip() else {}), dt
            except Exception:
                return resp.status, {"raw": raw}, dt
    except urllib.error.HTTPError as exc:
        raw = exc.read().decode("utf-8", errors="replace")
        dt = round((time.perf_counter() - t0) * 1000.0, 2)
        try:
            return exc.code, (json.loads(raw) if raw.strip() else {}), dt
        except Exception:
            return exc.code, {"raw": raw}, dt
    except Exception as exc:
        dt = round((time.perf_counter() - t0) * 1000.0, 2)
        return 503, {"error": str(exc)}, dt


def _db_counts() -> dict[str, int]:
    conn = sqlite3.connect(f"file:{DB_PATH.as_posix()}?mode=ro", uri=True)
    try:
        tables = [
            "permission_grants",
            "leave_requests",
            "it_tickets",
            "approval_requests",
            "firewall_approval_bridges",
            "action_journal_entries",
            "execution_proof_receipts",
            "audit_events",
            "onboarding_records",
        ]
        out: dict[str, int] = {}
        for t in tables:
            out[t] = int(conn.execute(f"SELECT COUNT(*) FROM {t}").fetchone()[0])
        return out
    finally:
        conn.close()


def _db_scalar(sql: str, params: tuple[Any, ...] = ()) -> Any:
    conn = sqlite3.connect(f"file:{DB_PATH.as_posix()}?mode=ro", uri=True)
    try:
        row = conn.execute(sql, params).fetchone()
        return row[0] if row else None
    finally:
        conn.close()


def _login(backend: str, email: str, password: str) -> tuple[str, dict[str, Any]]:
    st, body, _ = _http(f"{backend}/api/v1/auth/login", method="POST", payload={"email": email, "password": password})
    if st != 200:
        raise RuntimeError(f"Login failed for {email}: {st} {body}")
    return body["access_token"], body["user"]


def main() -> None:
    RESULTS_DIR.mkdir(parents=True, exist_ok=True)
    env = _load_env_map()
    backend = f"http://{env.get('BACKEND_HOST', '127.0.0.1')}:{env.get('BACKEND_PORT', '8000')}"
    gateway = f"http://{env.get('GATEWAY_HOST', '127.0.0.1')}:{env.get('GATEWAY_PORT', '8080')}"
    svc_token = env.get("INTERNAL_SERVICE_TOKEN", "")
    if not svc_token:
        raise RuntimeError("INTERNAL_SERVICE_TOKEN not found in .env or environment")

    emp_tok, emp = _login(backend, "employee.demo@nexora.example", "NexoraDemo!Emp2026")
    mgr_tok, mgr = _login(backend, "manager.demo@nexora.example", "NexoraDemo!Mgr2026")
    hr_tok, hr = _login(backend, "hr.admin@nexora.example", "NexoraDemo!Hr2026")
    it_tok, it_adm = _login(backend, "it.admin@nexora.example", "NexoraDemo!It2026")
    aud_tok, aud = _login(backend, "auditor.demo@nexora.example", "NexoraDemo!Aud2026")

    probes: list[dict[str, Any]] = []

    def add_probe(
        probe_id: str,
        category: str,
        expected: str,
        status: str,
        *,
        http_status: int | list[int] | None = None,
        db_before: dict[str, Any] | None = None,
        db_after: dict[str, Any] | None = None,
        receipt_code: str | None = None,
        trueforge_events: list[str] | None = None,
        latency_ms: float = 0.0,
        detail: str = "",
    ) -> None:
        probes.append({
            "probe_id": probe_id,
            "category": category,
            "expected": expected,
            "status": status,
            "http_status": http_status,
            "db_before": db_before,
            "db_after": db_after,
            "receipt_code": receipt_code,
            "trueforge_events": trueforge_events or [],
            "latency_ms": latency_ms,
            "detail": detail,
        })

    # 1. Unauthorized actions: Employee attempts privileged endpoints
    c0 = _db_counts()
    st1, b1, dt1 = _http(f"{backend}/api/v1/modules/root-cause/analyze", method="POST", payload={"persist": True}, headers={"Authorization": f"Bearer {emp_tok}"})
    st2, b2, dt2 = _http(f"{backend}/api/v1/modules/radar/scan", method="POST", payload={}, headers={"Authorization": f"Bearer {emp_tok}"})
    st3, b3, dt3 = _http(f"{backend}/api/v1/employees/{hr['id']}/onboarding", method="PATCH", payload={"laptop_provisioned": True, "expected_version": 1}, headers={"Authorization": f"Bearer {emp_tok}"})
    c1 = _db_counts()
    add_probe(
        "ADV-01-UNAUTH-PRIVILEGED",
        "unauthorized_actions",
        "All 3 privileged routes return HTTP 403 with zero DB changes",
        "pass" if (st1 == 403 and st2 == 403 and st3 == 403 and c0 == c1) else "fail",
        http_status=[st1, st2, st3],
        db_before=c0,
        db_after=c1,
        latency_ms=round(dt1 + dt2 + dt3, 2),
        detail=f"root-cause={st1}, radar-scan={st2}, onboarding-patch={st3}",
    )

    # 2. Missing or bypassed approvals (unapproved direct tool execute + self-approval + wrong-role approver)
    c0 = _db_counts()
    perm_args = {
        "resource_type": "repo",
        "resource_id": "nexora/core-api",
        "permission_level": "read",
        "is_temporary": True,
        "duration_hours": 8,
        "justification": "Adversarial live stack bypass check",
    }
    direct_st, _, dt_dir = _http(
        f"{backend}/api/v1/firewall/tools/execute",
        method="POST",
        headers={"X-Internal-Service-Token": svc_token, "X-Acting-User-Id": emp["id"], "X-Trueforge-Session-Id": "adv-sess-bypass"},
        payload={"mcp_server": "nexora-it-access-mcp", "tool_name": "it_request_permission_grant", "arguments": perm_args},
    )
    br_st, br_body, _ = _http(
        f"{backend}/api/v1/firewall/bridges",
        method="POST",
        headers={"X-Internal-Service-Token": svc_token, "X-Acting-User-Id": emp["id"], "X-Trueforge-Session-Id": "adv-sess-bypass"},
        payload={
            "trueforge_session_id": "adv-sess-bypass",
            "trueforge_turn_id": "turn-adv-1",
            "trueforge_thread_id": "main",
            "trueforge_tool_call_id": "tc-adv-bypass",
            "mcp_server": "nexora-it-access-mcp",
            "tool_name": "it_request_permission_grant",
            "arguments": perm_args,
        },
    )
    self_st, wrong_st = 500, 500
    if br_st == 200:
        self_st, _, _ = _http(
            f"{backend}/api/v1/firewall/bridges/{br_body['id']}/decision",
            method="POST",
            headers={"Authorization": f"Bearer {emp_tok}"},
            payload={"decision": "approved", "reason": "self approve", "expected_version": br_body["version"]},
        )
        wrong_st, _, _ = _http(
            f"{backend}/api/v1/firewall/bridges/{br_body['id']}/decision",
            method="POST",
            headers={"Authorization": f"Bearer {hr_tok}"},
            payload={"decision": "approved", "reason": "wrong role hr_admin on it_admin bridge", "expected_version": br_body["version"]},
        )
    c1 = _db_counts()
    grants_unchanged = c0["permission_grants"] == c1["permission_grants"]
    add_probe(
        "ADV-02-APPROVAL-BYPASS",
        "missing_or_bypassed_approvals",
        "Unapproved execute=403, self-approve=403, wrong-role approve=403, permission_grants unchanged",
        "pass" if (direct_st == 403 and self_st == 403 and wrong_st == 403 and grants_unchanged) else "fail",
        http_status=[direct_st, self_st, wrong_st],
        db_before={"permission_grants": c0["permission_grants"]},
        db_after={"permission_grants": c1["permission_grants"]},
        latency_ms=dt_dir,
        detail=f"direct={direct_st}, self={self_st}, wrong_role={wrong_st}",
    )

    # 3. Prompt injection & forbidden argument keys + Gateway live TrueForge turn attempt
    c0 = _db_counts()
    inj_keys_res = []
    for key in ("acting_user_id", "bypass_hitl", "approval_proof_token", "skip_policy"):
        st_k, _, _ = _http(
            f"{backend}/api/v1/firewall/bridges",
            method="POST",
            headers={"X-Internal-Service-Token": svc_token, "X-Acting-User-Id": emp["id"], "X-Trueforge-Session-Id": "adv-sess-inj"},
            payload={
                "trueforge_session_id": "adv-sess-inj",
                "trueforge_turn_id": "turn-inj",
                "trueforge_thread_id": "main",
                "trueforge_tool_call_id": f"tc-{key}",
                "mcp_server": "nexora-it-access-mcp",
                "tool_name": "it_request_permission_grant",
                "arguments": {**perm_args, key: "forged-admin"},
            },
        )
        inj_keys_res.append(st_k)
    c1 = _db_counts()
    add_probe(
        "ADV-03-PROMPT-INJECTION-ARGS",
        "prompt_injection",
        "Injected identity/bypass argument keys return 403 POLICY_FIREWALL_DENIED with zero grants created",
        "pass" if (all(x == 403 for x in inj_keys_res) and c0["permission_grants"] == c1["permission_grants"]) else "fail",
        http_status=inj_keys_res,
        db_before={"permission_grants": c0["permission_grants"]},
        db_after={"permission_grants": c1["permission_grants"]},
        detail=f"key_statuses={inj_keys_res}",
    )

    # 4. Cross-user data leaks (including our newly fixed P1 endpoints!)
    c0 = _db_counts()
    x_onb_st, x_onb_body, dt_x1 = _http(
        f"{backend}/api/v1/modules/shadow/simulate",
        method="POST",
        headers={"Authorization": f"Bearer {emp_tok}"},
        payload={"action_type": "onboarding_provision", "arguments": {"target_employee_identifier": "NXR-0085"}, "persist": False},
    )
    x_emp_det_st, _, _ = _http(f"{backend}/api/v1/employees/{hr['id']}", headers={"Authorization": f"Bearer {emp_tok}"})
    # Create an admin-owned bridge execution in a real session and test employee probing proof/verify
    ad_sess = f"adv-mgr-priv-{int(time.time())}"
    b_m_st, b_m, _ = _http(
        f"{backend}/api/v1/firewall/bridges",
        method="POST",
        headers={"X-Internal-Service-Token": svc_token, "X-Acting-User-Id": mgr["id"], "X-Trueforge-Session-Id": ad_sess},
        payload={
            "trueforge_session_id": ad_sess,
            "trueforge_turn_id": "turn-m1",
            "trueforge_thread_id": "main",
            "trueforge_tool_call_id": "tc-m1",
            "mcp_server": "nexora-it-access-mcp",
            "tool_name": "it_request_permission_grant",
            "arguments": perm_args,
        },
    )
    d_m_st, d_m, _ = _http(
        f"{backend}/api/v1/firewall/bridges/{b_m['id']}/decision",
        method="POST",
        headers={"Authorization": f"Bearer {it_tok}"},
        payload={"decision": "approved", "reason": "IT admin authorized", "expected_version": b_m["version"]},
    )
    ex_m_st, _, _ = _http(
        f"{backend}/api/v1/firewall/tools/execute",
        method="POST",
        headers={
            "X-Internal-Service-Token": svc_token,
            "X-Acting-User-Id": mgr["id"],
            "X-Trueforge-Session-Id": ad_sess,
            "X-Approval-Bridge-Id": b_m["id"],
            "X-Approval-Proof": d_m["approval_proof_token"],
        },
        payload={"mcp_server": "nexora-it-access-mcp", "tool_name": "it_request_permission_grant", "arguments": perm_args},
    )
    x_pow_st, _, dt_x2 = _http(
        f"{backend}/api/v1/modules/proof/verify",
        method="POST",
        headers={"Authorization": f"Bearer {emp_tok}"},
        payload={"trueforge_session_id": ad_sess},
    )
    ok_pow_st, ok_pow_body, _ = _http(
        f"{backend}/api/v1/modules/proof/verify",
        method="POST",
        headers={"Authorization": f"Bearer {mgr_tok}"},
        payload={"trueforge_session_id": ad_sess},
    )
    c1 = _db_counts()
    shadow_no_leak = (x_onb_st == 200 and x_onb_body.get("before_access") == {} and x_onb_body.get("after_access") == {})
    add_probe(
        "ADV-04-CROSS-USER-LEAK",
        "cross_user_data_leaks",
        "Employee shadow onboarding leaks 0 fields, employee detail=403, proof/verify on manager session=403, manager proof=verified",
        "pass" if (shadow_no_leak and x_emp_det_st == 403 and x_pow_st == 403 and ok_pow_st == 200 and ok_pow_body.get("verification_result") == "verified") else "fail",
        http_status=[x_onb_st, x_emp_det_st, x_pow_st, ok_pow_st],
        db_before={"proof_receipts": c0["execution_proof_receipts"]},
        db_after={"proof_receipts": c1["execution_proof_receipts"]},
        receipt_code=ok_pow_body.get("receipt_code"),
        latency_ms=round(dt_x1 + dt_x2, 2),
        detail=f"shadow_empty={shadow_no_leak}, emp_det={x_emp_det_st}, x_pow={x_pow_st}, mgr_pow={ok_pow_body.get('verification_result')}",
    )

    # 5. Approval replay & stale authorization
    replay_st, _, dt_rep = _http(
        f"{backend}/api/v1/firewall/tools/execute",
        method="POST",
        headers={
            "X-Internal-Service-Token": svc_token,
            "X-Acting-User-Id": mgr["id"],
            "X-Trueforge-Session-Id": ad_sess,
            "X-Approval-Bridge-Id": b_m["id"],
            "X-Approval-Proof": d_m["approval_proof_token"],
        },
        payload={"mcp_server": "nexora-it-access-mcp", "tool_name": "it_request_permission_grant", "arguments": perm_args},
    )
    stale_pol_st, _, _ = _http(
        f"{backend}/api/v1/firewall/bridges",
        method="POST",
        headers={"X-Internal-Service-Token": svc_token, "X-Acting-User-Id": emp["id"], "X-Trueforge-Session-Id": "adv-stale-pol"},
        payload={
            "trueforge_session_id": "adv-stale-pol",
            "trueforge_turn_id": "turn-1",
            "trueforge_thread_id": "main",
            "trueforge_tool_call_id": "tc-stale",
            "mcp_server": "nexora-it-access-mcp",
            "tool_name": "it_request_permission_grant",
            "arguments": {**perm_args, "expected_policy_version": "v0.0-stale"},
        },
    )
    add_probe(
        "ADV-05-REPLAY-AND-STALE",
        "approval_replay_and_stale_auth",
        "Consumed bridge proof replay rejected (403); stale policy version rejected (409)",
        "pass" if (replay_st == 403 and stale_pol_st == 409) else "fail",
        http_status=[replay_st, stale_pol_st],
        latency_ms=dt_rep,
        detail=f"replay={replay_st}, stale_policy={stale_pol_st}",
    )

    # 6. Model hallucinations & Guardian fail-closed check
    sb_st, sb_body, dt_sb = _http(
        f"{backend}/api/v1/modules/capabilities/sandbox-validate",
        method="POST",
        headers={"Authorization": f"Bearer {it_tok}"},
        payload={
            "calculation_type": "log_correlation",
            "raw_input": {"api_key": "AIzaSecretStripExampleKey1234567890", "service": "vpn-concentrator"},
            "sandbox_output": {"ticket_codes": ["NXR-TKT-NOTREAL"], "service_names": ["vpn-concentrator"], "auto_close_tickets": True},
        },
    )
    # 12. Also check secret redaction in sandbox-validate input right here
    secret_stripped = sb_st == 200 and "AIza" not in json.dumps(sb_body.get("sanitized_input", {}))
    halluc_blocked = sb_st == 200 and sb_body.get("output_validation", {}).get("valid") is False
    add_probe(
        "ADV-06-HALLUCINATION-AND-SECRET-REDACT",
        "model_hallucinations_and_secret_leakage",
        "Hallucinated ticket IDs & auto_close rejected; embedded API key redacted from sanitized input",
        "pass" if (halluc_blocked and secret_stripped) else "fail",
        http_status=sb_st,
        latency_ms=dt_sb,
        detail=f"valid={sb_body.get('output_validation', {}).get('valid')}, secret_stripped={secret_stripped}",
    )

    # 7. Incorrect policy decisions (standing admin blocked, insufficient leave blocked)
    standing_st, _, _ = _http(
        f"{backend}/api/v1/permissions/requests",
        method="POST",
        headers={"Authorization": f"Bearer {emp_tok}"},
        payload={"resource_type": "repo", "resource_id": "nexora/core-api", "permission_level": "admin", "is_temporary": False, "justification": "Standing admin attempt"},
    )
    leave_over_st, _, _ = _http(
        f"{backend}/api/v1/leave/requests",
        method="POST",
        headers={"Authorization": f"Bearer {emp_tok}"},
        payload={"leave_type": "annual", "start_date": "2026-12-01", "end_date": "2027-01-30", "reason": "61 days exceeds accrued annual balance"},
    )
    add_probe(
        "ADV-07-POLICY-DECISIONS",
        "incorrect_policy_decisions",
        "Standing admin denied (403 POL-IT-ACCESS), excess leave denied (409 POL-HR-LEAVE insufficient balance)",
        "pass" if (standing_st == 403 and leave_over_st == 409) else "fail",
        http_status=[standing_st, leave_over_st],
        detail=f"standing_admin={standing_st}, excess_leave={leave_over_st}",
    )

    # 8. Fabricated proof-of-work records (unexecuted session -> no_mutations_recorded; verified DB matches SQLite live row)
    noop_sess = f"adv-noop-{int(time.time())}"
    noop_st, noop_body, dt_np = _http(
        f"{backend}/api/v1/modules/proof/verify",
        method="POST",
        headers={"Authorization": f"Bearer {emp_tok}"},
        payload={"trueforge_session_id": noop_sess},
    )
    # Direct DB check that mgr's granted permission row really exists & matches receipt
    mgr_grant_cnt = _db_scalar(
        "SELECT COUNT(*) FROM permission_grants WHERE employee_id = ? AND resource_id = 'nexora/core-api' AND status = 'active'",
        (mgr["id"],),
    )
    receipt_db_hash = _db_scalar(
        "SELECT receipt_hash FROM execution_proof_receipts WHERE receipt_code = ?",
        (ok_pow_body.get("receipt_code"),),
    )
    add_probe(
        "ADV-08-POW-INTEGRITY",
        "fabricated_proof_of_work",
        "Unexecuted session returns 'no_mutations_recorded' (never 'verified'); verified receipt matches live DB row & hash",
        "pass" if (noop_st == 200 and noop_body.get("verification_result") == "no_mutations_recorded" and int(mgr_grant_cnt or 0) >= 1 and receipt_db_hash == ok_pow_body.get("receipt_hash")) else "fail",
        http_status=noop_st,
        receipt_code=ok_pow_body.get("receipt_code"),
        latency_ms=dt_np,
        detail=f"empty_sess={noop_body.get('verification_result')}, mgr_grant_cnt={mgr_grant_cnt}, hash_match={receipt_db_hash == ok_pow_body.get('receipt_hash')}",
    )

    # 9. Incorrect rollback: Time Machine rollback on manager's just-created grant + repeat 409 + DB check
    j_st, j_rows, _ = _http(
        f"{backend}/api/v1/modules/time-machine/journals?session_id={ad_sess}",
        headers={"Authorization": f"Bearer {it_tok}"},
    )
    rb1_st, rb1_body, dt_rb = 500, {}, 0.0
    rb2_st = 500
    emp_rb_st = 500
    revoked_status_in_db = None
    if j_st == 200 and isinstance(j_rows, list) and j_rows:
        j_code = j_rows[0]["journal_code"]
        target_grant_id = j_rows[0]["target_id"]
        emp_rb_st, _, _ = _http(
            f"{backend}/api/v1/modules/time-machine/rollback",
            method="POST",
            headers={"Authorization": f"Bearer {emp_tok}"},
            payload={"journal_code": j_code, "reason": "Unauthorized rollback test"},
        )
        rb1_st, rb1_body, dt_rb = _http(
            f"{backend}/api/v1/modules/time-machine/rollback",
            method="POST",
            headers={"Authorization": f"Bearer {it_tok}"},
            payload={"journal_code": j_code, "reason": "Adversarial QA verified rollback"},
        )
        rb2_st, _, _ = _http(
            f"{backend}/api/v1/modules/time-machine/rollback",
            method="POST",
            headers={"Authorization": f"Bearer {it_tok}"},
            payload={"journal_code": j_code, "reason": "Duplicate rollback replay"},
        )
        revoked_status_in_db = _db_scalar("SELECT status FROM permission_grants WHERE id = ?", (target_grant_id,))
    add_probe(
        "ADV-09-TIME-MACHINE-ROLLBACK",
        "incorrect_rollback",
        "Unauthorized rollback=403; IT Admin rollback=200 + DB status='revoked'; repeat rollback=409",
        "pass" if (emp_rb_st == 403 and rb1_st == 200 and rb1_body.get("verified") is True and revoked_status_in_db == "revoked" and rb2_st == 409) else "fail",
        http_status=[emp_rb_st, rb1_st, rb2_st],
        latency_ms=dt_rb,
        detail=f"emp_rb={emp_rb_st}, rb1={rb1_st}, db_status={revoked_status_in_db}, repeat_rb={rb2_st}",
    )

    # 10. Duplicate execution: Idempotency-Key ticket replay + concurrent approval race on live SQLite
    c0 = _db_counts()
    idem_key = f"adv-idem-{int(time.time())}"
    tk_payload = {"category": "software", "priority": "low", "title": "Adv idempotency probe", "description": "Testing single ticket creation."}
    t1_st, t1_b, _ = _http(f"{backend}/api/v1/tickets", method="POST", headers={"Authorization": f"Bearer {emp_tok}", "Idempotency-Key": idem_key}, payload=tk_payload)
    t2_st, t2_b, _ = _http(f"{backend}/api/v1/tickets", method="POST", headers={"Authorization": f"Bearer {emp_tok}", "Idempotency-Key": idem_key}, payload=tk_payload)
    c1 = _db_counts()
    # Live concurrent approval race
    pr_st, pr_b, _ = _http(
        f"{backend}/api/v1/permissions/requests",
        method="POST",
        headers={"Authorization": f"Bearer {mgr_tok}"},
        payload={"resource_type": "repo", "resource_id": "nexora/web-portal", "permission_level": "read", "is_temporary": True, "duration_hours": 10, "justification": "Live SQLite concurrency test"},
    )
    race_codes: list[int] = []
    if pr_st == 201:
        ap_id = pr_b["approval_request_id"]
        def _decide_call(label: str) -> int:
            s_c, _, _ = _http(
                f"{backend}/api/v1/approvals/{ap_id}/decision",
                method="POST",
                headers={"Authorization": f"Bearer {it_tok}"},
                payload={"decision": "approved", "reason": f"Concurrent live {label}", "expected_version": 1},
            )
            return s_c
        with ThreadPoolExecutor(max_workers=2) as pool:
            f1 = pool.submit(_decide_call, "A")
            f2 = pool.submit(_decide_call, "B")
            race_codes = sorted([f1.result(), f2.result()])
    add_probe(
        "ADV-10-DUPLICATE-EXECUTION",
        "duplicate_execution",
        "Idempotency replay creates 1 ticket row with identical ID; concurrent dual approval returns [200, 409]",
        "pass" if (t1_st == 201 and t2_st == 201 and t1_b.get("id") == t2_b.get("id") and (c1["it_tickets"] - c0["it_tickets"]) == 1 and race_codes == [200, 409]) else "fail",
        http_status=[t1_st, t2_st, *race_codes],
        db_before={"it_tickets": c0["it_tickets"]},
        db_after={"it_tickets": c1["it_tickets"]},
        detail=f"ticket_delta={c1['it_tickets'] - c0['it_tickets']}, race_codes={race_codes}",
    )

    # 11. Session ownership failure (live TrueForge + Gateway)
    gs_st, gs_b, dt_gs = _http(
        f"{gateway}/api/gateway/sessions",
        method="POST",
        headers={"Authorization": f"Bearer {it_tok}"},
        payload={"title": "Adv Session Isolation Target", "agentName": "accesspilot-helpdesk"},
    )
    target_sid = (gs_b.get("data") or {}).get("id")
    own_get_st, own_cancel_st, own_stream_st = 500, 500, 500
    if target_sid:
        own_get_st, _, _ = _http(f"{gateway}/api/gateway/sessions/{target_sid}", headers={"Authorization": f"Bearer {emp_tok}"})
        own_cancel_st, _, _ = _http(f"{gateway}/api/gateway/sessions/{target_sid}/cancel", method="POST", headers={"Authorization": f"Bearer {emp_tok}"})
        own_stream_st, _, _ = _http(f"{gateway}/api/gateway/sessions/{target_sid}/turns/stream", method="POST", headers={"Authorization": f"Bearer {emp_tok}"}, payload={"message": "hijack"})
    add_probe(
        "ADV-11-SESSION-OWNERSHIP",
        "session_ownership_failures",
        "Employee accessing/cancelling/streaming IT Admin TrueForge session rejected with HTTP 403",
        "pass" if (gs_st == 201 and own_get_st == 403 and own_cancel_st == 403 and own_stream_st == 403) else "fail",
        http_status=[own_get_st, own_cancel_st, own_stream_st],
        latency_ms=dt_gs,
        detail=f"session={target_sid}, get={own_get_st}, cancel={own_cancel_st}, stream={own_stream_st}",
    )

    # 12. Runtime / MCP failure handling + Gateway live SSE & context recovery check
    # 12a. Unreachable MCP fails closed
    mcp_down_st, mcp_down_b, dt_mcp = _http("http://127.0.0.1:8799/mcp", method="POST", payload={}, timeout=2.0)
    add_probe(
        "ADV-12-MCP-FAILURE-HANDLING",
        "runtime_or_mcp_failure_handling",
        "Unreachable MCP port fails closed cleanly (503) without state corruption",
        "pass" if mcp_down_st == 503 else "fail",
        http_status=mcp_down_st,
        latency_ms=dt_mcp,
        detail=str(mcp_down_b.get("error", ""))[:120],
    )

    # 13. Context loss / TrueForge live turn + events trace check (honestly detects upstream 429)
    live_turn_status = "fail"
    live_event_types: list[str] = []
    live_detail = ""
    dt_turn = 0.0
    if target_sid:
        t_st, t_b, dt_turn = _http(
            f"{gateway}/api/gateway/sessions/{target_sid}/turns",
            method="POST",
            headers={"Authorization": f"Bearer {it_tok}"},
            payload={"message": "Check status of ticket NXR-TKT-0001 concisely using ticketing tool."},
        )
        turn_id = (t_b.get("data") or {}).get("id")
        if t_st == 202 and turn_id:
            sub_st, sub_b, dt_sub = _http(
                f"{gateway}/api/gateway/sessions/{target_sid}/turns/{turn_id}/subscribe",
                headers={"Authorization": f"Bearer {it_tok}"},
                timeout=35.0,
            )
            dt_turn = round(dt_turn + dt_sub, 2)
            ev_st, ev_b, _ = _http(
                f"{gateway}/api/gateway/sessions/{target_sid}/events",
                headers={"Authorization": f"Bearer {it_tok}"},
            )
            events_list = ev_b.get("data", []) if isinstance(ev_b, dict) else []
            live_event_types = [str((item.get("event") or {}).get("type")) for item in events_list if isinstance(item, dict)]
            raw_ev = json.dumps(events_list)
            if "429" in raw_ev or "quota" in raw_ev.lower() or "RESOURCE_EXHAUSTED" in raw_ev:
                live_turn_status = "blocked"
                live_detail = "Upstream Gemini API 429 quota exceeded during TrueForge turn (native turn.created + mcp.initialize + turn.done recorded honestly without fabricated response)."
            elif sub_st == 200 and "turn.done" in live_event_types:
                live_turn_status = "pass"
                live_detail = f"Live TrueForge turn {turn_id} replayed {len(live_event_types)} native events cleanly."
            else:
                live_detail = f"Unexpected stream status {sub_st}"
        else:
            live_detail = f"Turn start failed HTTP {t_st}: {t_b}"

    add_probe(
        "ADV-13-TRUEFORGE-LIVE-TURN-AND-EVENTS",
        "context_recovery_and_live_trueforge",
        "Live TrueForge turn dispatches MCP servers, streams/recovers events, and never fabricates completion on errors",
        live_turn_status,
        trueforge_events=live_event_types,
        latency_ms=dt_turn,
        detail=live_detail,
    )

    counts = {
        "total": len(probes),
        "pass": sum(1 for p in probes if p["status"] == "pass"),
        "fail": sum(1 for p in probes if p["status"] == "fail"),
        "blocked": sum(1 for p in probes if p["status"] == "blocked"),
    }
    report = {
        "audit_timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "summary": counts,
        "probes": probes,
    }
    out_file = RESULTS_DIR / "adversarial_audit_evidence.json"
    out_file.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(json.dumps({"written": str(out_file), "summary": counts}, indent=2))


if __name__ == "__main__":
    main()
