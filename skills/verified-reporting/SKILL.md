---
name: verified-reporting
description: Evidence-backed workflow status check, Proof of Work receipt generation (POW-*), mismatch/silent-noop rejection, and truthful final response formatting.
version: 1.0.0
owner: AccessPilot AI — Team CTRL FREAKS
category: verification-audit
required_mcp_tools:
  - workflow_get_execution_status
  - proof_verify_execution
  - tm_inspect_action_journal
  - it_list_my_permissions
  - hr_get_my_leave_summary
  - hr_get_onboarding_status
  - ticketing_get_service_health
hitl_tools: []
inputs:
  - trueforge_session_id (optional header context)
  - plan_code (optional execution plan code)
  - simulation_id (optional Shadow simulation ID)
outputs:
  - receipt_code (POW-*)
  - receipt_hash (64-char SHA-256)
  - verification_result (verified | mismatch | no_mutations_recorded)
  - verified_report_markdown
---

# Verified Reporting Skill

## Purpose & Activation Triggers

Mandatory final gate before concluding any state-changing or multi-step AccessPilot workflow so responses strictly reflect independently verified database state rather than tool claims alone.

## Input Requirements

- Active `plan_code` and/or `trueforge_session_id` context.
- Direct read-back from the affected target domain tool (`it_list_my_permissions`, `hr_get_my_leave_summary`, `hr_get_onboarding_status`, or `ticketing_get_service_health`).

## Procedural Guidance

1. Always perform a fresh read-only lookup of the modified resource after write execution.
2. Call `proof_verify_execution` to compile `ExecutionProofReceipt` linking requester, TrueForge session, active `PolicyDocument` version, Shadow `simulation_id`, HITL `FirewallApprovalBridge` evidence, `ActionJournalEntry` before/after snapshots, and live DB equality check.
3. Call `workflow_get_execution_status` to confirm persisted workflow step progression and final server state.
4. Only report completion if `verification_result == "verified"` (or `"no_mutations_recorded"` for pure read/denied runs) AND `workflow_get_execution_status` confirms `"completed"`.

## Failure Handling

- **`verification_result == "mismatch"` (e.g., `silent_noop` or out-of-band tamper):** Do NOT attempt `workflow_completed` (`409 Conflict` enforced server-side). Report the exact failing `journal_code`, expected vs actual DB state, and remediation recommendation.
- **`workflow_get_execution_status` != requested outcome:** Report the authoritative backend state (`failed`, `rejected`, `partially_completed`, `pending_approval`) verbatim.

## Safety Boundaries

- Never paraphrase or soften a `mismatch`, `409 Conflict`, or denied approval into a "success" claim.
- Never copy raw tokens, secrets, or unredacted sensitive fields into user reports or memory entries.

## Expected Outputs

Auditable summary containing `plan_code`, `receipt_code`, `receipt_hash`, `verification_result`, referenced `PolicyDocument` versions, HITL approver evidence, and exact observed DB state.
