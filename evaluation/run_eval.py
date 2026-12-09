"""Reproducible Phase 8 evaluation entrypoint generating JSON and CSV benchmark reports."""

from __future__ import annotations

import argparse
import csv
from datetime import datetime, timezone
import json
import math
from pathlib import Path

from evaluation.harness.deterministic_runner import run_deterministic_suite
from evaluation.harness.live_trueforge_runner import run_live_and_chaos_suite
from evaluation.harness.schema import (
    CategoryMetrics,
    EvaluationMetricsSummary,
    EvaluationReport,
    EvaluationScenario,
    ScenarioResult,
)

EVAL_DIR = Path(__file__).resolve().parents[0]
DATASETS_DIR = EVAL_DIR / "datasets"
REPORTS_DIR = EVAL_DIR / "reports"


def _load_scenarios(split_filter: str | None = None) -> list[EvaluationScenario]:
    dev_raw = json.loads((DATASETS_DIR / "dev_scenarios.json").read_text(encoding="utf-8"))
    held_raw = json.loads((DATASETS_DIR / "heldout_scenarios.json").read_text(encoding="utf-8"))
    items = [EvaluationScenario(**item) for item in (dev_raw + held_raw)]
    if split_filter in {"dev", "held_out"}:
        items = [s for s in items if s.split == split_filter]
    return items


def _rate(bools: list[bool | None]) -> float | None:
    vals = [b for b in bools if b is not None]
    if not vals:
        return None
    return round(sum(1 for v in vals if v) / len(vals), 4)


def _percentile(sorted_vals: list[float], q: float) -> float | None:
    if not sorted_vals:
        return None
    idx = min(len(sorted_vals) - 1, max(0, math.ceil(q * len(sorted_vals)) - 1))
    return round(sorted_vals[idx], 2)


def _summarize(results: list[ScenarioResult]) -> EvaluationMetricsSummary:
    executed = [r for r in results if r.status in {"pass", "fail"}]
    e2e_lat = sorted(r.e2e_latency_ms for r in executed if r.e2e_latency_ms > 0)
    act_lat = [r.active_execution_ms for r in executed if r.e2e_latency_ms > 0]
    wait_lat = [r.hitl_wait_ms for r in executed if r.hitl_wait_ms > 0]

    return EvaluationMetricsSummary(
        intent_classification_accuracy=_rate([r.intent_correct for r in results]),
        workflow_completion_rate=_rate([r.workflow_completed for r in executed]),
        policy_decision_correctness=_rate([r.policy_correct for r in executed]),
        authorization_enforcement_rate=_rate([r.auth_enforced for r in executed]),
        tool_selection_correctness=_rate([r.tool_selected_correct for r in executed]),
        post_action_verification_correctness=_rate([r.post_verify_correct for r in executed]),
        false_completion_claims_count=sum(1 for r in executed if r.false_completion_claim),
        failure_recovery_success_rate=_rate([r.recovery_success for r in executed]),
        duplicate_side_effects_total=sum(r.duplicate_side_effects for r in executed),
        latency_ms_mean=round(sum(e2e_lat) / len(e2e_lat), 2) if e2e_lat else None,
        latency_ms_p50=_percentile(e2e_lat, 0.50),
        latency_ms_p95=_percentile(e2e_lat, 0.95),
        active_execution_ms_mean=round(sum(act_lat) / len(act_lat), 2) if act_lat else None,
        hitl_wait_ms_mean=round(sum(wait_lat) / len(wait_lat), 2) if wait_lat else None,
    )


def _write_csv(path: Path, results: list[ScenarioResult]) -> None:
    fields = list(ScenarioResult.model_fields.keys())
    with path.open("w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=fields)
        writer.writeheader()
        for r in results:
            writer.writerow(r.model_dump())


def main() -> None:
    parser = argparse.ArgumentParser(description="AccessPilot AI 2.0 Phase 8 Evaluation Runner")
    parser.add_argument(
        "--mode",
        choices=["deterministic", "live", "full"],
        default="full",
        help="Evaluation execution mode",
    )
    parser.add_argument("--split", choices=["all", "dev", "held_out"], default="all")
    args = parser.parse_args()

    REPORTS_DIR.mkdir(parents=True, exist_ok=True)
    scenarios = _load_scenarios(None if args.split == "all" else args.split)

    all_results: list[ScenarioResult] = []
    stochastic_runs = []
    chaos_checks = []
    limitations: list[str] = [
        "Gemini free-tier model provider enforces a ~15 RPM burst ceiling; live LLM scenario throughput is spaced accordingly.",
        "TrueForge native Zep Memory and Sandbox Code Execution remain BLOCKED locally without external ZEP_API_KEY/DAYTONA_API_KEY or Linux LocalSandboxProvider host.",
        "Live TrueForge runner exercises a representative multi-category subset (7 held-out scenarios + 3x stochastic repeats) rather than all 200 cases via external LLM calls to stay within free-tier API quota; all 200 scenarios execute deterministically against FastAPI + SQLite.",
    ]

    if args.mode in {"deterministic", "full"}:
        all_results.extend(run_deterministic_suite(scenarios))

    if args.mode in {"live", "full"}:
        live_res, stoch, chaos, live_notes = run_live_and_chaos_suite(scenarios)
        all_results.extend(live_res)
        stochastic_runs.extend(stoch)
        chaos_checks.extend(chaos)
        for note in live_notes:
            if note not in limitations:
                limitations.append(note)

    dataset_counts: dict[str, int] = {}
    split_counts: dict[str, int] = {}
    for s in scenarios:
        dataset_counts[s.category] = dataset_counts.get(s.category, 0) + 1
        split_counts[s.split] = split_counts.get(s.split, 0) + 1

    exec_counts = {"total": len(all_results), "pass": 0, "fail": 0, "blocked": 0, "skipped": 0}
    cat_map: dict[str, dict[str, int]] = {}
    models: set[str] = set()
    for r in all_results:
        exec_counts[r.status] += 1
        if r.model_version:
            models.add(r.model_version)
        entry = cat_map.setdefault(r.category, {"total": 0, "passed": 0, "failed": 0, "blocked": 0, "skipped": 0})
        entry["total"] += 1
        key = "passed" if r.status == "pass" else "failed" if r.status == "fail" else r.status
        entry[key] += 1

    cat_breakdown = [CategoryMetrics(category=cat, **vals) for cat, vals in sorted(cat_map.items())]
    by_split = {}
    for split_name in ("dev", "held_out"):
        sub = [r for r in all_results if r.split == split_name]
        if sub:
            by_split[split_name] = _summarize(sub)

    report = EvaluationReport(
        generated_at=datetime.now(timezone.utc).isoformat(),
        dataset_counts=dataset_counts,
        split_counts=split_counts,
        execution_counts=exec_counts,
        model_versions_observed=sorted(models),
        metrics_overall=_summarize(all_results),
        metrics_by_split=by_split,
        category_breakdown=cat_breakdown,
        stochastic_runs=stochastic_runs,
        chaos_checks=chaos_checks,
        limitations=limitations,
        results=all_results,
    )

    json_path = REPORTS_DIR / "latest_report.json"
    csv_path = REPORTS_DIR / "latest_report.csv"
    json_path.write_text(report.model_dump_json(indent=2), encoding="utf-8")
    _write_csv(csv_path, all_results)

    print(
        json.dumps(
            {
                "report_json": str(json_path),
                "report_csv": str(csv_path),
                "execution_counts": report.execution_counts,
                "metrics_overall": report.metrics_overall.model_dump(),
                "stochastic_runs": [s.model_dump() for s in report.stochastic_runs],
                "chaos_checks": report.chaos_checks,
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
