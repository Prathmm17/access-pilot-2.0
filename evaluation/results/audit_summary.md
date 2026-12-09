# AccessPilot AI 2.0 — Independent Adversarial QA & Evaluation Results Summary

**Audit Date:** 2026-12-09 (updated post free-tier `gemini-3-1-flash-lite` & live Playwright E2E)  
**Verdict:** **`CONDITIONAL GO`** (Zero open P0/P1 codebase defects; live TrueForge `gemini-3-1-flash-lite` verified `2/2` Gateway HITL, `4/4` Playwright E2E, and `6/11` live eval cases; conditional on non-rate-limited LLM quota to clear the remaining `5/11` multi-step per-minute burst-throttled live runs plus manual Pitch Deck/Agent Card PDFs and Demo Video)

---

## 1. Evidence Artifacts in `evaluation/results/`

| File | Description |
| :--- | :--- |
| [heldout_eval_report.json](file:///c:/Users/hp/Desktop/AccessPilot-AI/evaluation/results/heldout_eval_report.json) / [.csv](file:///c:/Users/hp/Desktop/AccessPilot-AI/evaluation/results/heldout_eval_report.csv) | 100 held-out deterministic scenarios (`EVAL-*`) + 11 live TrueForge scenarios & chaos checks against live stack. |
| [full_eval_report.json](file:///c:/Users/hp/Desktop/AccessPilot-AI/evaluation/results/full_eval_report.json) / [.csv](file:///c:/Users/hp/Desktop/AccessPilot-AI/evaluation/results/full_eval_report.csv) | Complete post-fix 211-run benchmark (`100 dev` + `100 held_out` + `11 live`). |
| [adversarial_audit_evidence.json](file:///c:/Users/hp/Desktop/AccessPilot-AI/evaluation/results/adversarial_audit_evidence.json) | 13 live stack adversarial probes (`ADV-01`–`ADV-13`) verified independently against SQLite DB state (`backend/accesspilot_dev.db`), native TrueForge events, and `ExecutionProofReceipt` rows. |

---

## 2. Measured Metrics & Explicit Denominators

### 2.1 Held-Out Suite (`evaluation/results/heldout_eval_report.json`)

| Metric | Observed Value | Exact Ratio (Numerator / Denominator) | Scope Note |
| :--- | :---: | :---: | :--- |
| **Intent Classification Accuracy** | **1.0000** | `111 / 111` | All `100` deterministic held-out + `11` live runs |
| **Workflow Completion (Executed)** | **1.0000** | `100 / 100` | Unconditional over all `111` runs: `100 / 111` (`90.09%`, `11` external `429` blocked) |
| **Policy Decision Correctness** | **1.0000** | `100 / 100` | Unconditional: `100 / 111` (`90.09%`) |
| **Authorization Enforcement Rate** | **1.0000** | `100 / 100` | Unconditional: `100 / 111` (`90.09%`) |
| **Tool Selection Correctness** | **1.0000** | `100 / 100` | Unconditional: `100 / 111` (`90.09%`) |
| **Post-Action DB Verification** | **1.0000** | `30 / 30` | Applicable executed mutation / proof-verify scenarios |
| **Failure Recovery Success** | **1.0000** | `10 / 10` | Applicable held-out fault-injection & rollback scenarios |
| **False Completion Claims** | **0** | `0 / 111` | Also `0` fabricated completions during external Gemini `429` errors |
| **Duplicate Side Effects** | **0** | `0 / 100` | Verified via idempotency keys & concurrent SQLite race probes |
| **Latency (mean / p50 / p95)** | **38.15 / 22.70 / 94.83 ms** | `n = 100` executed | `active_exec_mean = 33.75 ms`, `hitl_wait_mean = 14.68 ms` |

### 2.2 Full Post-Fix Benchmark (`evaluation/results/full_eval_report.json`)

- **Total runs (`211` = `100 dev` + `100 held_out` + `11 live` on `google-gemini/gemini-3-1-flash-lite`):** **`206 pass`**, `0 fail`, `5 blocked` (external free-tier Gemini per-minute burst limit on multi-step calls), `0 skipped`.
- **Deterministic Coverage (`200 / 200`):** `workflow_completed = 200/200`, `policy_correct = 200/200`, `auth_enforced = 200/200`, `tool_selected = 200/200`, `post_verify = 60/60`, `recovery = 20/20`, `intent = 211/211`, `false_completion_claims = 0`, `duplicate_side_effects = 0`.
- **Live TrueForge Execution (`6 / 11` eval + `2 / 2` Gateway HITL + `4 / 4` Playwright E2E):** Verified `EVAL-SEC-001` (`3/3`, consistency `1.0`), `EVAL-INC-001` (`2/3`, consistency `1.0`), `EVAL-EDGE-001` (`7` tool calls), plus full live HITL pause -> manager approval -> DB persistence (`employee.demo` -> `it.admin` / `hr.manager`) in both Gateway Vitest and Playwright E2E.
- **Latency (`full_eval_report.json`, executed runs):** `p50 = 27.68 ms`, `p95 = 149.44 ms` (`dev` split `p50 = 24.1 ms`, `p95 = 113.18 ms`; `held_out` split `p50 = 33.9 ms`, `p95 = 1740.94 ms`).

### 2.3 Live Stack Adversarial Audit (`evaluation/results/adversarial_audit_evidence.json`)

- **13 Live Probes (`ADV-01`–`ADV-13`):** **`12 pass` (`12/12` unblocked security/DB/session probes), `0 fail`, `1 blocked` (`ADV-13` live TrueForge LLM turn)** verified directly against SQLite tables (`permission_grants`, `it_tickets`, `execution_proof_receipts`), `POW-DCEB10A2`, and TrueForge session `01m9b7ncjvf6422dpqzj9yt43x` (`turn.created`, `mcp.initialize`, `turn.done`).

---

## 3. Defects Identified, Classified & Remediated

| ID | Severity | Defect Summary | Resolution & Regression Evidence |
| :--- | :---: | :--- | :--- |
| **ADV-P1-01** | **P1 Major** | `POST /api/v1/modules/proof/verify` lacked caller ownership verification on `trueforge_session_id`, `plan_code`, `simulation_id`, `FirewallApprovalBridge`, and `ActionJournalEntry`, enabling cross-user data & receipt leakage. | **Fixed** in `backend/app/core/proof_of_work.py`; verified by `ADV-04` (`403`) & `test_p1_cross_user_proof_verify_blocked`. |
| **ADV-P1-02** | **P1 Major** | `_simulate_onboarding_provision` (`POST /api/v1/modules/shadow/simulate`) returned another employee's live `OnboardingRecord` fields in `before_access` even when the caller lacked `hr_admin`/`it_admin` role. | **Fixed** in `backend/app/core/shadow_engine.py`; verified by `ADV-04` (`before_access == {}`) & `test_p1_cross_user_shadow_onboarding_blocked`. |
| **ADV-P1-03** | **P1 Major** | `POST /api/v1/modules/root-cause/analyze` accepted `get_current_employee`, exposing cross-user open IT ticket titles/categories in `uncorrelated_tickets` to regular employees. | **Fixed** in `backend/app/api/routes/modules.py` (`require_roles`) & `RadarAndIncidents.tsx`; verified by `ADV-01` (`403`) & `test_p1_root_cause_analyze_requires_privileged_role`. |
| **ADV-P1-04** | **P1 Major** | Direct REST `POST /api/v1/permissions/requests` (`request_permission_grant`) did not enforce `POL-IT-ACCESS` standing `admin` ban or active employee status check (unlike the MCP bridge firewall). | **Fixed** in `backend/app/adapters/enterprise_systems_adapter.py`; verified by `ADV-07` (`403`) & `test_p1_direct_rest_standing_admin_blocked`. |
| **ADV-P2-01** | **P2 Moderate** | `"acting_user_id"` inside MCP arguments hit schema `422` without `POLICY_FIREWALL_DENIED` (`403`) + audit logging; Gateway `resolveGatewayTestFailureMode` did not validate `actorRole === 'it_admin'`. | **Fixed** in `backend/app/core/policy_firewall.py` & `gateway/src/server.ts`; verified by `ADV-03` (`[403,403,403,403]`) & `test_forbidden_bypass_argument_keys_return_403`. |
| **ADV-P3-01** | **P3 Minor** | Live Gemini `gemini-flash-lite-latest` hit `500` RPD free-tier cap (`429`). Switching primary model to supported free-tier `gemini-3.1-flash-lite` (`google-gemini/gemini-3-1-flash-lite`, preserving `gemini-flash-lite-latest` fallback) restored live tool calling (`2/2` Gateway HITL, `4/4` Playwright E2E, `6/11` live eval pass); `5/11` multi-step live cases remain burst-throttled on free-tier RPM. Default `.env` keeps `ENABLE_FAILURE_INJECTION=false` (`403` fail-closed). | Documented cleanly; free-tier single/direct HITL demo works live while multi-step burst runs benefit from higher-RPM quota. |

---

## 4. Production Safety Disclaimer

Passing a finite `200`-case synthetic benchmark, `45` backend pytest suites, and `13` live adversarial probes demonstrates strong regression coverage and fail-closed boundary enforcement within the tested synthetic Nexora schema, **but does NOT constitute a guarantee of production safety** under novel prompt distributions, external IdP/HRIS integrations, multi-process database deployments (SQLite vs PostgreSQL), or unexercised upstream LLM tool-calling loops once Gemini quota is restored.
