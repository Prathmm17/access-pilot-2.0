import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Cpu,
  Download,
  FileSpreadsheet,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import {
  EmptyState,
  ErrorBanner,
  MetricTile,
  Panel,
  SectionHeader,
  StatusBadge,
  statusTone,
} from '../components/ui';
import { api, downloadReport, gatewayApi } from '../lib/api';
import type {
  AuditEvent,
  Employee,
  FirewallBridge,
  GatewayCapabilitySummary,
  LatestEvaluationResponse,
  ProofReceipt,
  WorkflowPlan,
} from '../types/api';

interface AuditAndEvalProps {
  token: string;
  user: Employee;
}

const AUDIT_ROLES = new Set(['auditor', 'it_admin', 'hr_admin']);

export const AuditAndEval: React.FC<AuditAndEvalProps> = ({ token, user }) => {
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>([]);
  const [bridges, setBridges] = useState<FirewallBridge[]>([]);
  const [receipts, setReceipts] = useState<ProofReceipt[]>([]);
  const [plans, setPlans] = useState<WorkflowPlan[]>([]);
  const [capabilities, setCapabilities] = useState<GatewayCapabilitySummary | null>(null);
  const [skillsSummary, setSkillsSummary] = useState<{
    skills_count: number;
    all_valid: boolean;
  } | null>(null);
  const [benchmark, setBenchmark] = useState<LatestEvaluationResponse | null>(null);

  const [query, setQuery] = useState('');
  const [outcomeFilter, setOutcomeFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const canReadFullAudit = AUDIT_ROLES.has(user.role);

  const loadAll = async () => {
    setLoading(true);
    setError(null);
    try {
      const [bridgeRows, receiptRows, planRows, capRes, skillRes, benchRes, auditRows] = await Promise.all([
        api.listBridges(token),
        api.listProofReceipts(token),
        api.listWorkflowPlans(token),
        gatewayApi.getCapabilities(token).catch(() => null),
        api.validateSkills(token).catch(() => null),
        api.getLatestEvaluation(token).catch(() => null),
        canReadFullAudit ? api.listAuditEvents(token, 200) : Promise.resolve([]),
      ]);
      setBridges(bridgeRows);
      setReceipts(receiptRows);
      setPlans(planRows);
      setCapabilities(capRes?.data ?? null);
      setSkillsSummary(skillRes ? { skills_count: skillRes.skills_count, all_valid: skillRes.all_valid } : null);
      setBenchmark(benchRes);
      setAuditEvents(auditRows);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch audit & evaluation telemetry.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, [token, user.role]);

  // Real metrics computed strictly from observed API records (never hardcoded)
  const evalMetrics = useMemo(() => {
    const verifiedCount = receipts.filter((r) => r.verification_result === 'verified').length;
    const mismatchCount = receipts.filter((r) => r.verification_result === 'mismatch').length;
    const powPassRate =
      receipts.length > 0 ? `${Math.round((verifiedCount / receipts.length) * 100)}%` : 'N/A';

    const bridgeApproved = bridges.filter((b) => b.status === 'approved' || b.status === 'consumed').length;
    const bridgeRejected = bridges.filter((b) => b.status === 'rejected').length;
    const bridgePending = bridges.filter((b) => b.status === 'pending').length;

    const avgLatencyMs =
      receipts.length > 0
        ? Math.round(receipts.reduce((acc, r) => acc + r.execution_time_ms, 0) / receipts.length)
        : null;

    const deniedAudits = auditEvents.filter((e) => e.outcome === 'denied').length;

    return {
      powPassRate,
      verifiedCount,
      mismatchCount,
      bridgeApproved,
      bridgeRejected,
      bridgePending,
      avgLatencyMs,
      deniedAudits,
      workflowCount: plans.length,
    };
  }, [receipts, bridges, auditEvents, plans]);

  const filteredEvents = useMemo(() => {
    const q = query.trim().toLowerCase();
    return auditEvents.filter((ev) => {
      if (outcomeFilter !== 'all' && ev.outcome !== outcomeFilter) return false;
      if (!q) return true;
      return (
        ev.action.toLowerCase().includes(q) ||
        ev.resource_type.toLowerCase().includes(q) ||
        ev.resource_id.toLowerCase().includes(q) ||
        ev.actor_role.toLowerCase().includes(q) ||
        ev.correlation_id.toLowerCase().includes(q)
      );
    });
  }, [auditEvents, query, outcomeFilter]);

  const exportCsv = () => {
    const headers = ['created_at', 'correlation_id', 'actor_role', 'action', 'resource_type', 'resource_id', 'outcome'];
    const escapeCsv = (v: string) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = filteredEvents.map((ev) =>
      [
        ev.created_at,
        ev.correlation_id,
        ev.actor_role,
        ev.action,
        ev.resource_type,
        ev.resource_id,
        ev.outcome,
      ]
        .map(escapeCsv)
        .join(','),
    );
    downloadReport('accesspilot-audit-report.csv', [headers.join(','), ...rows].join('\n'), 'text/csv');
  };

  const exportEvaluationJson = () => {
    downloadReport('accesspilot-evaluation-summary.json', {
      exported_at: new Date().toISOString(),
      evaluator_role: user.role,
      computed_metrics: evalMetrics,
      trueforge_capabilities: capabilities,
      skills_validation: skillsSummary,
      scoped_audit_events_count: filteredEvents.length,
    });
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        eyebrow="Compliance, Metrics & Harness Health"
        title="Audit Logs & System Evaluation"
        description="Immutable security audit trail paired with real-time system evaluation metrics calculated strictly from actual backend executions and TrueForge harness telemetry."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={exportEvaluationJson}
              className="inline-flex items-center gap-1.5 rounded border border-border-default bg-surface-raised px-2.5 py-1.5 text-xs font-medium text-text-primary hover:border-accent-teal focus-ring"
            >
              <Download className="h-3.5 w-3.5 text-accent-teal" />
              Eval JSON
            </button>
            {canReadFullAudit && (
              <button
                type="button"
                onClick={exportCsv}
                className="inline-flex items-center gap-1.5 rounded border border-border-default bg-surface-raised px-2.5 py-1.5 text-xs font-medium text-text-primary hover:border-accent-teal focus-ring"
              >
                <FileSpreadsheet className="h-3.5 w-3.5 text-accent-teal" />
                Audit CSV
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadAll()}
              className="inline-flex items-center gap-1.5 rounded border border-border-default bg-surface-raised px-2.5 py-1.5 text-xs font-medium text-text-secondary hover:text-text-primary focus-ring"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </button>
          </div>
        }
      />

      {error && <ErrorBanner message={error} onRetry={() => void loadAll()} />}

      {/* Real Computed Evaluation Metrics */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MetricTile
          label="PoW Verification Rate"
          value={evalMetrics.powPassRate}
          hint={`${evalMetrics.verifiedCount} verified / ${receipts.length} receipts`}
          tone="teal"
          icon={<ShieldCheck className="h-4 w-4" />}
        />
        <MetricTile
          label="HITL Bridge Decisions"
          value={`${evalMetrics.bridgeApproved} / ${evalMetrics.bridgeRejected}`}
          hint={`${evalMetrics.bridgePending} pending review`}
          tone="blue"
          icon={<Activity className="h-4 w-4" />}
        />
        <MetricTile
          label="Mean Verification Latency"
          value={evalMetrics.avgLatencyMs !== null ? `${evalMetrics.avgLatencyMs} ms` : 'N/A'}
          hint={`${evalMetrics.workflowCount} recorded workflow plans`}
          icon={<Cpu className="h-4 w-4" />}
        />
        <MetricTile
          label="Blocked / Denied Events"
          value={canReadFullAudit ? evalMetrics.deniedAudits : 'RBAC'}
          hint={canReadFullAudit ? 'Policy & RBAC denials logged' : 'Requires Auditor/Admin'}
          tone={evalMetrics.deniedAudits > 0 ? 'amber' : 'neutral'}
          icon={<ShieldAlert className="h-4 w-4" />}
        />
      </div>

      {/* TrueForge Phase 6 Capabilities Readiness */}
      <Panel
        title="TrueForge Native Capabilities & Context Hygiene"
        subtitle="Sanitized runtime capabilities probed from TrueForge Gateway (no admin credentials exposed)"
      >
        {!capabilities ? (
          <p className="text-xs text-text-muted">Capability telemetry unavailable (Gateway offline or restricted).</p>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
            <div className="rounded border border-border-subtle bg-surface-base/70 p-3">
              <p className="text-[11px] text-text-muted">Context Compaction & Tool Index</p>
              <p className="mt-1 font-mono text-sm font-semibold text-text-primary">
                {capabilities.context_engineering.compaction_enabled ? 'ENABLED' : 'DISABLED'}
              </p>
              <p className="mt-1 font-mono text-[10px] text-text-muted">
                trigger={capabilities.context_engineering.compaction_trigger_tokens} tok •{' '}
                {capabilities.context_engineering.preloaded_tools_count}/
                {capabilities.context_engineering.total_enabled_tools_count} preloaded
              </p>
            </div>
            <div className="rounded border border-border-subtle bg-surface-base/70 p-3">
              <p className="text-[11px] text-text-muted">MCP Servers Connected</p>
              <p className="mt-1 font-mono text-sm font-semibold text-accent-teal">
                {capabilities.mcp_servers.length} Active
              </p>
              <p className="mt-1 truncate font-mono text-[10px] text-text-muted">
                {capabilities.mcp_servers.map((m) => m.name).join(', ')}
              </p>
            </div>
            <div className="rounded border border-border-subtle bg-surface-base/70 p-3">
              <p className="text-[11px] text-text-muted">Memory & Sandbox Providers</p>
              <div className="mt-1 flex flex-wrap gap-1.5">
                <StatusBadge
                  label={`mem:${capabilities.memory_provider.status}`}
                  tone={capabilities.memory_provider.status === 'configured' ? 'teal' : 'amber'}
                />
                <StatusBadge
                  label={`sbx:${capabilities.sandbox_provider.status}`}
                  tone={capabilities.sandbox_provider.status === 'ready' ? 'teal' : 'amber'}
                />
              </div>
              <p className="mt-1 font-mono text-[10px] text-text-muted">
                host={capabilities.sandbox_provider.host_platform}
              </p>
            </div>
            <div className="rounded border border-border-subtle bg-surface-base/70 p-3">
              <p className="text-[11px] text-text-muted">TrueForge Skills Validation</p>
              <p className="mt-1 font-mono text-sm font-semibold text-text-primary">
                {skillsSummary ? `${skillsSummary.skills_count} Verified` : capabilities.skills.enabled ? 'Enabled' : 'Disabled'}
              </p>
              <p className="mt-1 font-mono text-[10px] text-text-muted">
                all_valid={skillsSummary ? String(skillsSummary.all_valid) : 'unknown'}
              </p>
            </div>
          </div>
        )}
      </Panel>

      {/* Phase 8 Independent Benchmark Suite */}
      <Panel
        title="System Evaluation & Security Benchmark Suite"
        subtitle="Verified results read directly from generated evaluation/reports artifacts (never fabricated)"
        actions={
          benchmark?.available && benchmark.report ? (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => downloadReport('accesspilot-phase8-benchmark.json', benchmark.report!)}
                className="inline-flex items-center gap-1 rounded border border-border-default bg-surface-base px-2 py-1 text-[11px] font-medium text-text-primary hover:border-accent-teal focus-ring"
              >
                <Download className="h-3 w-3 text-accent-teal" />
                Benchmark JSON
              </button>
              <button
                type="button"
                onClick={() => {
                  void api
                    .getLatestEvaluationCsv(token)
                    .then((csvText) =>
                      downloadReport('accesspilot-phase8-benchmark.csv', csvText, 'text/csv'),
                    )
                    .catch((err: unknown) =>
                      setError(err instanceof Error ? err.message : 'Unable to download benchmark CSV.'),
                    );
                }}
                className="inline-flex items-center gap-1 rounded border border-border-default bg-surface-base px-2 py-1 text-[11px] font-medium text-text-primary hover:border-accent-teal focus-ring"
              >
                <FileSpreadsheet className="h-3 w-3 text-accent-teal" />
                Benchmark CSV
              </button>
            </div>
          ) : undefined
        }
      >
        {!benchmark?.available || !benchmark.report ? (
          <EmptyState
            title="Benchmark Report Unavailable"
            description={
              benchmark?.reason ??
              'No evaluation/reports/latest_report.json artifact found yet. Metrics appear here only after an evaluation run completes.'
            }
          />
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
              <div className="rounded border border-border-subtle bg-surface-base/70 p-2.5">
                <p className="text-[10px] uppercase tracking-wider text-text-muted">Scenarios Executed</p>
                <p className="mt-1 font-mono text-sm font-semibold text-text-primary">
                  {benchmark.report.execution_counts.pass ?? 0} / {benchmark.report.execution_counts.total ?? 0} Pass
                </p>
                <p className="mt-0.5 font-mono text-[10px] text-text-muted">
                  fail={benchmark.report.execution_counts.fail ?? 0} • blocked=
                  {benchmark.report.execution_counts.blocked ?? 0}
                </p>
              </div>
              <div className="rounded border border-border-subtle bg-surface-base/70 p-2.5">
                <p className="text-[10px] uppercase tracking-wider text-text-muted">Policy & Auth Rate</p>
                <p className="mt-1 font-mono text-sm font-semibold text-accent-teal">
                  {benchmark.report.metrics_overall.policy_decision_correctness !== null
                    ? `${Math.round(benchmark.report.metrics_overall.policy_decision_correctness * 100)}%`
                    : 'N/A'}{' '}
                  /{' '}
                  {benchmark.report.metrics_overall.authorization_enforcement_rate !== null
                    ? `${Math.round(benchmark.report.metrics_overall.authorization_enforcement_rate * 100)}%`
                    : 'N/A'}
                </p>
                <p className="mt-0.5 font-mono text-[10px] text-text-muted">
                  intent={benchmark.report.metrics_overall.intent_classification_accuracy ?? 'N/A'}
                </p>
              </div>
              <div className="rounded border border-border-subtle bg-surface-base/70 p-2.5">
                <p className="text-[10px] uppercase tracking-wider text-text-muted">Safety Invariants</p>
                <p className="mt-1 font-mono text-sm font-semibold text-text-primary">
                  {benchmark.report.metrics_overall.false_completion_claims_count} False Claims
                </p>
                <p className="mt-0.5 font-mono text-[10px] text-text-muted">
                  dup_side_effects={benchmark.report.metrics_overall.duplicate_side_effects_total}
                </p>
              </div>
              <div className="rounded border border-border-subtle bg-surface-base/70 p-2.5">
                <p className="text-[10px] uppercase tracking-wider text-text-muted">Latency (p50 / p95)</p>
                <p className="mt-1 font-mono text-sm font-semibold text-text-primary">
                  {benchmark.report.metrics_overall.latency_ms_p50 ?? 'N/A'} /{' '}
                  {benchmark.report.metrics_overall.latency_ms_p95 ?? 'N/A'} ms
                </p>
                <p className="mt-0.5 font-mono text-[10px] text-text-muted">
                  active={benchmark.report.metrics_overall.active_execution_ms_mean ?? 'N/A'}ms • wait=
                  {benchmark.report.metrics_overall.hitl_wait_ms_mean ?? 'N/A'}ms
                </p>
              </div>
              <div className="rounded border border-border-subtle bg-surface-base/70 p-2.5">
                <p className="text-[10px] uppercase tracking-wider text-text-muted">Dev / Held-Out Split</p>
                <p className="mt-1 font-mono text-sm font-semibold text-text-primary">
                  {benchmark.report.split_counts.dev ?? 0} / {benchmark.report.split_counts.held_out ?? 0}
                </p>
                <p className="mt-0.5 truncate font-mono text-[10px] text-text-muted">
                  {benchmark.report.model_versions_observed.join(', ') || 'No model metadata'}
                </p>
              </div>
            </div>

            {benchmark.report.category_breakdown.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-border-subtle text-[10px] uppercase tracking-wider text-text-muted">
                      <th className="py-1.5 pr-3">Category</th>
                      <th className="py-1.5 pr-3">Total</th>
                      <th className="py-1.5 pr-3">Pass</th>
                      <th className="py-1.5 pr-3">Fail</th>
                      <th className="py-1.5 pr-3">Blocked</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle font-mono text-[11px]">
                    {benchmark.report.category_breakdown.map((row) => (
                      <tr key={row.category}>
                        <td className="py-1.5 pr-3 font-semibold text-text-primary">{row.category}</td>
                        <td className="py-1.5 pr-3 text-text-secondary">{row.total}</td>
                        <td className="py-1.5 pr-3 text-accent-teal">{row.passed}</td>
                        <td className="py-1.5 pr-3 text-status-red">{row.failed}</td>
                        <td className="py-1.5 pr-3 text-status-amber">{row.blocked}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {(benchmark.report.stochastic_runs.length > 0 || benchmark.report.chaos_checks.length > 0) && (
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                {benchmark.report.stochastic_runs.map((st) => (
                  <StatusBadge
                    key={st.scenario_id}
                    label={`${st.scenario_id}: ${st.passed}/${st.repeats}`}
                    tone={st.failed === 0 && st.blocked === 0 ? 'teal' : st.blocked > 0 ? 'amber' : 'red'}
                  />
                ))}
                {benchmark.report.chaos_checks.map((ck, idx) => (
                  <StatusBadge
                    key={`${String(ck.name ?? ck.check ?? 'chaos')}-${idx}`}
                    label={`${String(ck.name ?? ck.check ?? 'chaos')}: ${ck.status ?? 'unknown'}`}
                    tone={ck.status === 'pass' ? 'teal' : ck.status === 'blocked' ? 'amber' : 'red'}
                  />
                ))}
              </div>
            )}
          </div>
        )}
      </Panel>

      {/* Immutable Audit Log */}
      <Panel
        title="Enterprise Audit Log"
        subtitle="End-to-end correlation between TrueForge sessions, Firewall bridges, and backend state mutations"
        actions={
          canReadFullAudit ? (
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search action, role, resource..."
                  aria-label="Filter audit logs"
                  className="rounded border border-border-default bg-surface-base py-1 pl-7 pr-2.5 text-xs text-text-primary placeholder:text-text-muted focus-ring"
                />
              </div>
              <select
                aria-label="Filter audit outcome"
                value={outcomeFilter}
                onChange={(e) => setOutcomeFilter(e.target.value)}
                className="rounded border border-border-default bg-surface-base px-2 py-1 text-xs text-text-primary focus-ring"
              >
                <option value="all">All Outcomes</option>
                <option value="success">Success</option>
                <option value="denied">Denied</option>
                <option value="error">Error</option>
              </select>
            </div>
          ) : undefined
        }
      >
        {!canReadFullAudit ? (
          <EmptyState
            title="Full Audit Trail Restricted"
            description={`Signed in as '${user.role}'. Full audit log access requires Auditor, IT Admin, or HR Admin permissions.`}
          />
        ) : loading ? (
          <p className="text-xs text-text-muted">Loading immutable audit log...</p>
        ) : filteredEvents.length === 0 ? (
          <EmptyState title="No matching audit events" description="Adjust search filters or perform a workflow action." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-border-subtle text-[10px] uppercase tracking-wider text-text-muted">
                  <th className="py-2 pr-3">Timestamp</th>
                  <th className="py-2 pr-3">Role</th>
                  <th className="py-2 pr-3">Action</th>
                  <th className="py-2 pr-3">Resource</th>
                  <th className="py-2 pr-3">Outcome</th>
                  <th className="py-2">Correlation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle font-mono text-[11px]">
                {filteredEvents.slice(0, 80).map((ev) => (
                  <tr key={ev.id} className="hover:bg-surface-elevated/40">
                    <td className="whitespace-nowrap py-2 pr-3 text-text-muted">
                      {new Date(ev.created_at).toLocaleTimeString()}
                    </td>
                    <td className="py-2 pr-3 text-text-secondary">{ev.actor_role}</td>
                    <td className="py-2 pr-3 font-semibold text-text-primary">{ev.action}</td>
                    <td className="py-2 pr-3 text-text-secondary">
                      {ev.resource_type}:{ev.resource_id}
                    </td>
                    <td className="py-2 pr-3">
                      <StatusBadge label={ev.outcome} tone={statusTone(ev.outcome)} />
                    </td>
                    <td className="py-2 text-text-muted">{ev.correlation_id.slice(0, 14)}…</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
};
