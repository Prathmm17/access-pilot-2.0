import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bot,
  Eye,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  EmptyState,
  ErrorBanner,
  JsonDisclosure,
  MetricTile,
  Panel,
  SectionHeader,
  StatusBadge,
  statusTone,
} from '../components/ui';
import { api, gatewayApi } from '../lib/api';
import type { Employee, GuardianReview, ShadowSimulation } from '../types/api';

interface ShadowAndGuardianProps {
  token: string;
  user: Employee;
}

export const ShadowAndGuardian: React.FC<ShadowAndGuardianProps> = ({ token, user }) => {
  const [actionType, setActionType] = useState('permission_grant');
  const [targetEmployeeId, setTargetEmployeeId] = useState('');
  const [resourceType, setResourceType] = useState('repo');
  const [resourceId, setResourceId] = useState('nexora/core-api');
  const [permissionLevel, setPermissionLevel] = useState('write');
  const [isTemporary, setIsTemporary] = useState(true);
  const [justification, setJustification] = useState('Emergency checkout latency investigation');

  const [latestSim, setLatestSim] = useState<ShadowSimulation | null>(null);
  const [latestGuardian, setLatestGuardian] = useState<GuardianReview | null>(null);
  const [simHistory, setSimHistory] = useState<ShadowSimulation[]>([]);
  const [guardianHistory, setGuardianHistory] = useState<GuardianReview[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [busySim, setBusySim] = useState(false);
  const [busyGuardian, setBusyGuardian] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadHistory = async () => {
    setError(null);
    try {
      const [sims, guardians, empRows] = await Promise.all([
        api.listShadowSimulations(token),
        api.listGuardianReviews(token),
        api.listEmployees(token, 40),
      ]);
      setSimHistory(sims);
      setGuardianHistory(guardians);
      setEmployees(empRows);
      if (empRows.length > 0 && !empRows.some((e) => e.id === targetEmployeeId)) {
        setTargetEmployeeId(empRows[0].id);
      }
      if (!latestSim && sims.length > 0) setLatestSim(sims[0]);
      if (!latestGuardian && guardians.length > 0) setLatestGuardian(guardians[0]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Shadow & Guardian telemetry.');
    }
  };

  useEffect(() => {
    void loadHistory();
  }, [token]);

  const buildArguments = () => ({
    employee_id: targetEmployeeId,
    resource_type: resourceType,
    resource_id: resourceId,
    permission_level: permissionLevel,
    is_temporary: isTemporary,
    justification,
  });

  const handleRunSimulation = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusySim(true);
    setError(null);
    try {
      const sim = await api.simulateShadow(token, {
        action_type: actionType,
        arguments: buildArguments(),
        persist: true,
      });
      setLatestSim(sim);
      await loadHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Shadow simulation failed.');
    } finally {
      setBusySim(false);
    }
  };

  const handleRunGuardian = async () => {
    setBusyGuardian(true);
    setError(null);
    try {
      const res = await gatewayApi.reviewWithGuardian(token, {
        action_type: actionType,
        arguments: buildArguments(),
      });
      setLatestGuardian(res.data.guardian_review);
      if (res.data.guardian_review.simulation) {
        setLatestSim(res.data.guardian_review.simulation);
      }
      await loadHistory();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'TrueForge Guardian consultation failed.');
    } finally {
      setBusyGuardian(false);
    }
  };

  const applySaferAlternative = (alt: Record<string, unknown>) => {
    if (typeof alt.permission_level === 'string') setPermissionLevel(alt.permission_level);
    if (typeof alt.is_temporary === 'boolean') setIsTemporary(alt.is_temporary);
    if (typeof alt.recommended_permission_level === 'string') {
      setPermissionLevel(alt.recommended_permission_level);
    }
  };

  const riskValue = latestSim?.risk_score ?? 0;
  const riskTone = riskValue >= 70 ? 'red' : riskValue >= 35 ? 'amber' : 'teal';

  return (
    <div className="space-y-6">
      <SectionHeader
        eyebrow="Preflight Blast-Radius & Advisory Intelligence"
        title="Shadow Execution & AI Guardian"
        description="Simulate permission changes read-only with deterministic blast-radius scoring, then invoke the TrueForge AI Guardian sub-agent before HITL gating."
      />

      {error && <ErrorBanner message={error} onRetry={() => void loadHistory()} />}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* Simulation Builder */}
        <Panel
          title="Shadow Preflight Simulator (Read-Only)"
          subtitle="Never mutates company database state; outputs immutable plan hash"
          className="xl:col-span-5"
        >
          <form onSubmit={(e) => void handleRunSimulation(e)} className="space-y-3">
            <div>
              <label htmlFor="shadow-action-type" className="mb-1 block text-[11px] font-medium text-text-secondary">Action Type</label>
              <select
                id="shadow-action-type"
                value={actionType}
                onChange={(e) => setActionType(e.target.value)}
                className="w-full rounded border border-border-default bg-surface-base px-2.5 py-1.5 text-xs text-text-primary focus-ring"
              >
                <option value="permission_grant">permission_grant</option>
                <option value="leave_request">leave_request</option>
                <option value="onboarding_provision">onboarding_provision</option>
                <option value="service_health_update">service_health_update</option>
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="shadow-employee" className="mb-1 block text-[11px] font-medium text-text-secondary">Employee</label>
                <select
                  id="shadow-employee"
                  value={targetEmployeeId}
                  onChange={(e) => setTargetEmployeeId(e.target.value)}
                  className="w-full rounded border border-border-default bg-surface-base px-2.5 py-1.5 text-xs text-text-primary focus-ring"
                >
                  {employees.length > 0 ? (
                    employees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.employee_code} ({emp.role})
                      </option>
                    ))
                  ) : (
                    <option value={user.id}>{user.employee_code}</option>
                  )}
                </select>
              </div>
              <div>
                <label htmlFor="shadow-resource-type" className="mb-1 block text-[11px] font-medium text-text-secondary">Resource Type</label>
                <select
                  id="shadow-resource-type"
                  value={resourceType}
                  onChange={(e) => setResourceType(e.target.value)}
                  className="w-full rounded border border-border-default bg-surface-base px-2.5 py-1.5 text-xs text-text-primary focus-ring"
                >
                  <option value="repo">repo</option>
                  <option value="dashboard">dashboard</option>
                  <option value="slack_channel">slack_channel</option>
                  <option value="database">database</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="shadow-resource-id" className="mb-1 block text-[11px] font-medium text-text-secondary">Resource ID</label>
                <input
                  id="shadow-resource-id"
                  type="text"
                  value={resourceId}
                  onChange={(e) => setResourceId(e.target.value)}
                  className="w-full rounded border border-border-default bg-surface-base px-2.5 py-1.5 font-mono text-xs text-text-primary focus-ring"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-text-secondary">Level</label>
                <select
                  value={permissionLevel}
                  onChange={(e) => setPermissionLevel(e.target.value)}
                  className="w-full rounded border border-border-default bg-surface-base px-2.5 py-1.5 text-xs text-text-primary focus-ring"
                >
                  <option value="read">read</option>
                  <option value="write">write</option>
                  <option value="admin">admin</option>
                </select>
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-text-secondary">
              <input
                type="checkbox"
                checked={isTemporary}
                onChange={(e) => setIsTemporary(e.target.checked)}
                className="rounded border-border-default bg-surface-base accent-accent-teal"
              />
              Enforce time-bound temporary lease (least privilege)
            </label>

            <div>
              <label className="mb-1 block text-[11px] font-medium text-text-secondary">Justification</label>
              <input
                type="text"
                value={justification}
                onChange={(e) => setJustification(e.target.value)}
                className="w-full rounded border border-border-default bg-surface-base px-2.5 py-1.5 text-xs text-text-primary focus-ring"
              />
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="submit"
                disabled={busySim}
                className="inline-flex items-center gap-1.5 rounded bg-accent-teal px-3 py-1.5 text-xs font-semibold text-surface-base disabled:opacity-50 focus-ring"
              >
                <Eye className="h-3.5 w-3.5" />
                {busySim ? 'Simulating...' : 'Run Shadow Simulation'}
              </button>
              <button
                type="button"
                disabled={busyGuardian}
                onClick={() => void handleRunGuardian()}
                className="inline-flex items-center gap-1.5 rounded border border-accent-teal/50 bg-accent-teal/10 px-3 py-1.5 text-xs font-semibold text-accent-teal disabled:opacity-50 focus-ring"
              >
                <Bot className="h-3.5 w-3.5" />
                {busyGuardian ? 'Consulting Guardian...' : 'Ask TrueForge AI Guardian'}
              </button>
            </div>
          </form>
        </Panel>

        {/* Shadow Comparison & Risk Output */}
        <Panel
          title="Shadow Diff & Blast-Radius Comparison"
          subtitle={latestSim ? `Plan Hash: ${latestSim.plan_hash}` : 'Run or select a simulation'}
          className="xl:col-span-7"
        >
          {!latestSim ? (
            <EmptyState
              title="No simulation output yet"
              description="Run a read-only Shadow Simulation to preview before/after access and policy violations."
            />
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-3">
                <MetricTile
                  label="Risk Score"
                  value={`${latestSim.risk_score}/100`}
                  tone={riskTone}
                  icon={<AlertTriangle className="h-4 w-4" />}
                />
                <MetricTile
                  label="Escalation Risk"
                  value={String(latestSim.privilege_escalation_risk ?? latestSim.risk_level ?? 'low').toUpperCase()}
                  tone={riskTone}
                  icon={<ShieldAlert className="h-4 w-4" />}
                />
                <MetricTile
                  label="Policy Violations"
                  value={latestSim.policy_violations.length}
                  tone={latestSim.policy_violations.length > 0 ? 'red' : 'teal'}
                  icon={<ShieldCheck className="h-4 w-4" />}
                />
              </div>

              {/* Risk Meter */}
              <div>
                <div className="mb-1 flex justify-between text-[11px] text-text-muted">
                  <span>Privilege Escalation Risk Gauge</span>
                  <span className="font-mono text-text-primary">{latestSim.risk_score}%</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-surface-base">
                  <div
                    className={`h-full transition-all ${
                      riskValue >= 70
                        ? 'bg-status-red'
                        : riskValue >= 35
                          ? 'bg-status-amber'
                          : 'bg-accent-teal'
                    }`}
                    style={{ width: `${Math.min(100, Math.max(4, latestSim.risk_score))}%` }}
                  />
                </div>
              </div>

              {/* Before vs After Diff */}
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="rounded border border-border-subtle bg-surface-base p-2.5">
                  <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-text-muted">
                    Before Access Snapshot
                  </p>
                  <pre className="max-h-36 overflow-auto font-mono text-[11px] text-text-secondary">
                    {JSON.stringify(latestSim.before_access ?? {}, null, 2)}
                  </pre>
                </div>
                <div className="rounded border border-accent-teal/30 bg-surface-base p-2.5">
                  <p className="mb-1.5 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-accent-teal">
                    <ArrowRight className="h-3 w-3" />
                    Simulated After Access
                  </p>
                  <pre className="max-h-36 overflow-auto font-mono text-[11px] text-text-primary">
                    {JSON.stringify(latestSim.after_access ?? {}, null, 2)}
                  </pre>
                </div>
              </div>

              {/* Violations & Safer Alternatives */}
              {latestSim.policy_violations.length > 0 && (
                <div className="rounded border border-status-red/40 bg-status-red/10 p-3">
                  <p className="mb-1.5 text-xs font-semibold text-status-red">Detected Policy Violations</p>
                  <ul className="space-y-1 text-xs text-text-primary">
                    {latestSim.policy_violations.map((v, i) => (
                      <li key={i}>
                        <span className="font-mono text-status-red">[{v.policy_code ?? 'POL'}]</span> {v.reason}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {latestSim.safer_alternatives.length > 0 && (
                <div className="rounded border border-accent-teal/30 bg-accent-teal/5 p-3">
                  <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-accent-teal">
                    <Sparkles className="h-3.5 w-3.5" />
                    Safer Least-Privilege Alternatives
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {latestSim.safer_alternatives.map((alt, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => applySaferAlternative(alt)}
                        className="rounded border border-border-default bg-surface-panel px-2.5 py-1 text-left text-[11px] text-text-primary hover:border-accent-teal focus-ring"
                      >
                        Apply: {String(alt.description ?? alt.suggestion ?? JSON.stringify(alt))}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </Panel>
      </div>

      {/* Guardian Advisory + Firewall History */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <Panel
          title="AI Guardian Sub-Agent Advisory & Policy Firewall"
          subtitle="Guardian output is strictly advisory; deterministic backend Firewall validation always governs execution"
          className="xl:col-span-6"
        >
          {!latestGuardian ? (
            <EmptyState
              title="No Guardian review selected"
              description="Click 'Ask TrueForge AI Guardian' to invoke accesspilot-guardian-agent on the current plan."
            />
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-semibold text-text-primary">
                    {latestGuardian.review_code}
                  </span>
                  <StatusBadge
                    label={latestGuardian.recommendation}
                    tone={statusTone(latestGuardian.recommendation)}
                  />
                </div>
                <StatusBadge label="ADVISORY ONLY — FIREWALL MANDATORY" tone="blue" />
              </div>
              <p className="font-mono text-[11px] text-text-muted">
                Agent: {latestGuardian.trueforge_agent_name} • Confidence:{' '}
                {(latestGuardian.confidence * 100).toFixed(0)}%
              </p>
              <div className="space-y-1">
                {latestGuardian.reasons.map((r, i) => (
                  <p key={i} className="text-xs text-text-secondary">
                    • {r}
                  </p>
                ))}
              </div>
              {latestGuardian.missing_information.length > 0 && (
                <div className="rounded border border-status-amber/30 bg-status-amber/10 p-2.5 text-xs text-status-amber">
                  Missing info: {latestGuardian.missing_information.join(', ')}
                </div>
              )}
              <JsonDisclosure label="Policy Citations & Metadata" data={latestGuardian} />
            </div>
          )}
        </Panel>

        <Panel
          title="Recent Simulations & Guardian Assessments"
          subtitle="Immutable review ledger"
          className="xl:col-span-6"
        >
          <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
            {simHistory.slice(0, 8).map((sim) => (
              <button
                key={sim.simulation_id}
                type="button"
                onClick={() => setLatestSim(sim)}
                className="flex w-full items-center justify-between rounded border border-border-subtle bg-surface-base/60 px-3 py-2 text-left text-xs hover:border-accent-teal focus-ring"
              >
                <div>
                  <span className="font-mono font-semibold text-text-primary">{sim.target_resource}</span>
                  <p className="font-mono text-[10px] text-text-muted">
                    {sim.simulation_id} • {sim.action_type}
                  </p>
                </div>
                <StatusBadge
                  label={`Risk ${sim.risk_score}`}
                  tone={sim.risk_score >= 70 ? 'red' : sim.risk_score >= 35 ? 'amber' : 'teal'}
                />
              </button>
            ))}
            {guardianHistory.slice(0, 6).map((g) => (
              <button
                key={g.review_code}
                type="button"
                onClick={() => setLatestGuardian(g)}
                className="flex w-full items-center justify-between rounded border border-border-subtle bg-surface-base/60 px-3 py-2 text-left text-xs hover:border-accent-teal focus-ring"
              >
                <div>
                  <span className="font-mono font-semibold text-text-primary">{g.review_code}</span>
                  <p className="font-mono text-[10px] text-text-muted">{g.trueforge_agent_name}</p>
                </div>
                <StatusBadge label={g.recommendation} tone={statusTone(g.recommendation)} />
              </button>
            ))}
          </div>
        </Panel>
      </div>
    </div>
  );
};
