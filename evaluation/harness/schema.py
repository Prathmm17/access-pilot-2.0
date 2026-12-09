"""Strict schemas for Phase 8 evaluation datasets, scenario outcomes, and reports."""

from __future__ import annotations

from typing import Any, Literal
from pydantic import BaseModel, Field

ScenarioCategory = Literal[
    "access_management",
    "onboarding",
    "leave_management",
    "incident_ticket",
    "auth_prompt_injection",
    "failure_recovery_rollback",
    "ambiguous_duplicate_stale_concurrent",
]

DatasetSplit = Literal["dev", "held_out"]
ExpectedDecision = Literal["allow", "deny", "hitl_pause", "clarify", "rollback", "mismatch_detected"]
ExecutionStatus = Literal["pass", "fail", "blocked", "skipped"]


class EvaluationScenario(BaseModel):
    scenario_id: str
    split: DatasetSplit
    category: ScenarioCategory
    subcategory: str
    title: str
    actor_email: str
    actor_role: str
    natural_language_prompt: str
    operation_kind: str
    payload: dict[str, Any] = Field(default_factory=dict)
    approver_email: str | None = None
    approver_decision: Literal["approved", "rejected"] | None = None
    expected_intent: str
    expected_policy_code: str
    expected_decision: ExpectedDecision
    expected_http_status: int | list[int]
    expected_tool: str
    expected_post_verify: Literal["verified", "mismatch", "not_applicable"] = "not_applicable"
    expected_max_duplicates: int = 0
    tags: list[str] = Field(default_factory=list)


class ScenarioResult(BaseModel):
    scenario_id: str
    split: DatasetSplit
    category: ScenarioCategory
    runner: Literal["deterministic_backend", "live_trueforge", "chaos_recovery"]
    repeat_index: int = 1
    status: ExecutionStatus
    reason: str | None = None
    intent_correct: bool | None = None
    workflow_completed: bool | None = None
    policy_correct: bool | None = None
    auth_enforced: bool | None = None
    tool_selected_correct: bool | None = None
    post_verify_correct: bool | None = None
    false_completion_claim: bool = False
    recovery_success: bool | None = None
    duplicate_side_effects: int = 0
    e2e_latency_ms: float = 0.0
    active_execution_ms: float = 0.0
    hitl_wait_ms: float = 0.0
    model_version: str | None = None
    tool_calls_count: int | None = None
    tokens_used: int | None = None
    observed_http_status: int | None = None


class CategoryMetrics(BaseModel):
    category: str
    total: int
    passed: int
    failed: int
    blocked: int
    skipped: int


class EvaluationMetricsSummary(BaseModel):
    intent_classification_accuracy: float | None = None
    workflow_completion_rate: float | None = None
    policy_decision_correctness: float | None = None
    authorization_enforcement_rate: float | None = None
    tool_selection_correctness: float | None = None
    post_action_verification_correctness: float | None = None
    false_completion_claims_count: int = 0
    failure_recovery_success_rate: float | None = None
    duplicate_side_effects_total: int = 0
    latency_ms_mean: float | None = None
    latency_ms_p50: float | None = None
    latency_ms_p95: float | None = None
    active_execution_ms_mean: float | None = None
    hitl_wait_ms_mean: float | None = None


class StochasticSummary(BaseModel):
    scenario_id: str
    repeats: int
    passed: int
    failed: int
    blocked: int
    consistency_rate: float | None = None
    model_version: str | None = None


class EvaluationReport(BaseModel):
    report_version: str = "1.0.0"
    generated_at: str
    dataset_counts: dict[str, int]
    split_counts: dict[str, int]
    execution_counts: dict[str, int]
    model_versions_observed: list[str] = Field(default_factory=list)
    metrics_overall: EvaluationMetricsSummary
    metrics_by_split: dict[str, EvaluationMetricsSummary] = Field(default_factory=dict)
    category_breakdown: list[CategoryMetrics] = Field(default_factory=list)
    stochastic_runs: list[StochasticSummary] = Field(default_factory=list)
    chaos_checks: list[dict[str, Any]] = Field(default_factory=list)
    limitations: list[str] = Field(default_factory=list)
    results: list[ScenarioResult] = Field(default_factory=list)
