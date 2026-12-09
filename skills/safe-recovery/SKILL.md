---
name: safe-recovery
description: Time Machine journal inspection, conflict-aware compensating rollback planning, HITL-gated rollback execution, and irreversible action handling after partial failures.
version: 1.0.0
owner: AccessPilot AI — Team CTRL FREAKS
category: reliability-recovery
required_mcp_tools:
  - tm_inspect_action_journal
  - tm_propose_rollback
  - tm_execute_rollback
  - proof_verify_execution
  - workflow_get_execution_status
  - ticketing_create_ticket
hitl_tools:
  - tm_execute_rollback
inputs:
  - session_id (TrueForge session identifier) or plan_code or journal_code
  - reason (explicit compensating rollback justification, >= 5 chars)
outputs:
  - compensable_actions
  - non_compensable_actions
  - concurrent_conflicts
  - compensated_journal_status
  - verified_restored_state
---

# Safe Recovery Skill (Time Machine)

## Purpose & Activation Triggers

Use whenever a multi-step enterprise workflow experiences a partial failure, injected outage, post-action anomaly, or explicit administrator rollback request after one or more mutations succeeded.

## Input Requirements

- Target `session_id`, `plan_code`, or specific `journal_code` (`TMJ-*`).
- Authorized `it_admin` or `hr_admin` actor identity (`requester_id != approver_id` required for rollback execution).

## Procedural Guidance

1. Read immutable action history via `tm_inspect_action_journal`.
2. Call `tm_propose_rollback` to classify entries cleanly into:
   - `compensable_actions` (safe before/after inversion supported),
   - `non_compensable_actions` (irreversible, e.g. `ticketing_create_ticket`),
   - `concurrent_conflicts` (target row `version` changed externally after action completion).
3. Present the exact compensation plan and before-state restoration expectations before acting.
4. For each approved compensable journal entry, invoke HITL-gated `tm_execute_rollback(journal_code=..., reason=...)` — pausing for distinct human administrator approval.
5. Verify restored DB state (`verified: true`) and refresh Proof of Work if applicable.
6. For any `non_compensable_actions`, explain why automatic deletion/rollback is forbidden and create an audit follow-up note/ticket if needed.

## Failure Handling

- **Concurrent Modification (`409 rollback_blocked`):** Abort automatic compensation immediately so newer administrative changes are never overwritten.
- **Already Compensated (`409`):** Return idempotent conflict notice without repeating side effects.
- **HITL Denial:** Keep target domain record and `ActionJournalEntry` (`applied`) untouched.

## Safety Boundaries

- Zero silent or unilateral rollbacks: `tm_execute_rollback` is strictly `destructive` and requires explicit human approval (`it_admin` approver).
- Never roll back another employee's session from an unprivileged `employee` role (`403 Forbidden`).

## Expected Outputs

Structured Time Machine recovery summary listing `journal_code`, classification (`compensated` / `irreversible` / `rollback_blocked`), HITL approver bridge ID, and independently verified target DB status.
