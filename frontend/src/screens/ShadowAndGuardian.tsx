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
    <div className="space-y-5">
      <SectionHeader
        eyebrow="Preflight Blast-Radius & Advisory Intelligence"
        title="Shadow Execution & AI Guardian"
        description="Simulate permission changes read-only with deterministic blast-radius scoring, then consult the TrueForge AI Guardian sub-agent before HITL gating."
      />

      {error && <ErrorBanner message={error} onRetry={() => void loadHistory()} />}

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <Panel
          title="Shadow Preflight Simulator (Read-Only)"
          subtitle="Never mutates company database state; outputs immutable plan hash"
          className="xl:col-span-5"
        >
          <form onSubmit={(e) => void handleRunSimulation(e)} className="space-y-3">
            <div>
              <label htmlFor="shadow-action-type" className="mb-1 block text-[11px] font-semibold text-[#5E5B72]">
                Action Type
              </label>
              <select
                id="shadow-action-type"
                value={actionType}
                onChange={(e) => setActionType(e.target.value)}
                className="w-full rounded-xl border border-[#DDD3FA] bg-[#FAF8FE] px-3 py-1.5 text-xs text-[#181826] focus:bg-white focus:border-[#7C3AED] focus:outline-none"
              >
                <option value="permission_grant">permission_grant</option>
                <option value="leave_request">leave_request</option>
                <option value="onboarding_provision">onboarding_provision</option>
                <option value="service_health_update">service_health_update</option>
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="shadow-employee" className="mb-1 block text-[11px] font-semibold text-[#5E5B72]">
                  Employee
                </label>
                <select
                  id="shadow-employee"
                  value={targetEmployeeId}
                  onChange={(e) => setTargetEmployeeId(e.target.value)}
                  className="w-full rounded-xl border border-[#DDD3FA] bg-[#FAF8FE] px-3 py-1.5 text-xs text-[#181826] focus:bg-white focus:border-[#7C3AED] focus:outline-none"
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
                <label htmlFor="shadow-resource-type" className="mb-1 block text-[11px] font-semibold text-[#5E5B72]">
                  Resource Type
                </label>
                <select
                  id="shadow-resource-type"
                  value={resourceType}
                  onChange={(e) => setResourceType(e.target.value)}
                  className="w-full rounded-xl border border-[#DDD3FA] bg-[#FAF8FE] px-3 py-1.5 text-xs text-[#181826] focus:bg-white focus:border-[#7C3AED] focus:outline-none"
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
                <label htmlFor="shadow-resource-id" className="mb-1 block text-[11px] font-semibold text-[#5E5B72]">
                  Resource ID
                </label>
                <input
                  id="shadow-resource-id"
                  type="text"
                  value={resourceId}
                  onChange={(e) => setResourceId(e.target.value)}
                  className="w-full rounded-xl border border-[#DDD3FA] bg-[#FAF8FE] px-3 py-1.5 font-mono text-xs text-[#181826] focus:bg-white focus:border-[#7C3AED] focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold text-[#5E5B72]">Level</label>
                <select
                  value={permissionLevel}
                  onChange={(e) => setPermissionLevel(e.target.value)}
                  className="w-full rounded-xl border border-[#DDD3FA] bg-[#FAF8FE] px-3 py-1.5 text-xs text-[#181826] focus:bg-white focus:border-[#7C3AED] focus:outline-none"
                >
                  <option value="read">read</option>
                  <option value="write">write</option>
                  <option value="admin">admin</option>
                </select>
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs font-medium text-[#181826]">
              <input
                type="checkbox"
                checked={isTemporary}
                onChange={(e) => setIsTemporary(e.target.checked)}
                className="rounded border-[#DDD3FA] accent-[#7C3AED]"
              />
              Enforce time-bound temporary lease (least privilege)
            </label>

            <div>
              <label className="mb-1 block text-[11px] font-semibold text-[#5E5B72]">Justification</label>
              <input
                type="text"
                value={justification}
                onChange={(e) => setJustification(e.target.value)}
                className="w-full rounded-xl border border-[#DDD3FA] bg-[#FAF8FE] px-3 py-1.5 text-xs text-[#181826] focus:bg-white focus:border-[#7C3AED] focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="submit"
                disabled={busySim}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#7C3AED] to-[#9333EA] px-3.5 py-2 text-xs font-semibold text-white transition-opacity hover:opacity-95 disabled:opacity-50 focus-ring"
              >
                <Eye className="h-3.5 w-3.5" />
                {busySim ? 'Simulating...' : 'Run Shadow Simulation'}
              </button>
              <button
                type="button"
                disabled={busyGuardian}
                onClick={() => void handleRunGuardian()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#DDD3FA] bg-[#F2ECFE] px-3.5 py-2 text-xs font-semibold text-[#6D28D9] hover:bg-[#E9DFFE] disabled:opacity-50 focus-ring"
              >
                <Bot className="h-3.5 w-3.5" />
                {busyGuardian ? 'Consulting Guardian...' : 'Ask TrueForge AI Guardian'}
              </button>
            </div>
          </form>
        </Panel>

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
                  icon={<AlertTriangle className="h-3.5 w-3.5" />}
                />
                <MetricTile
                  label="Escalation Risk"
                  value={String(latestSim.privilege_escalation_risk ?? latestSim.risk_level ?? 'low').toUpperCase()}
                  tone={riskTone}
                  icon={<ShieldAlert className="h-3.5 w-3.5" />}
                />
                <MetricTile
                  label="Policy Violations"
                  value={latestSim.policy_violations.length}
                  tone={latestSim.policy_violations.length > 0 ? 'red' : 'teal'}
                  icon={<ShieldCheck className="h-3.5 w-3.5" />}
                />
              </div>

              <div>
                <div className="mb-1 flex justify-between text-[11px] font-medium text-[#5E5B72]">
                  <span>Privilege Escalation Risk Gauge</span>
                  <span className="font-mono font-semibold text-[#181826]">{latestSim.risk_score}%</span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-[#EDE8F6]">
                  <div
                    className={`h-full transition-all duration-150 ${
                      riskValue >= 70
                        ? 'bg-rose-500'
                        : riskValue >= 35
                          ? 'bg-amber-500'
                          : 'bg-emerald-500'
                    }`}
                    style={{ width: `${Math.min(100, Math.max(4, latestSim.risk_score))}%` }}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div className="rounded-xl border border-[#E3DCEF] bg-[#FAF8FE] p-3">
                  <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-[#68667A]">
                    Before Access Snapshot
                  </p>
                  <pre className="max-h-36 overflow-auto font-mono text-[11px] text-[#5E5B72]">
                    {JSON.stringify(latestSim.before_access ?? {}, null, 2)}
                  </pre>
                </div>
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3">
                  <p className="mb-1.5 flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-emerald-700">
                    <ArrowRight className="h-3 w-3" />
                    Simulated After Access
                  </p>
                  <pre className="max-h-36 overflow-auto font-mono text-[11px] text-[#181826]">
                    {JSON.stringify(latestSim.after_access ?? {}, null, 2)}
                  </pre>
                </div>
              </div>

              {latestSim.policy_violations.length > 0 && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-3">
                  <p className="mb-1.5 text-xs font-bold text-rose-800">Detected Policy Violations</p>
                  <ul className="space-y-1 text-xs text-rose-900">
                    {latestSim.policy_violations.map((v, i) => (
                      <li key={i}>
                        <span className="font-mono font-semibold text-rose-700">[{v.policy_code ?? 'POL'}]</span> {v.reason}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {latestSim.safer_alternatives.length > 0 && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3">
                  <p className="mb-2 flex items-center gap-1.5 text-xs font-bold text-emerald-800">
                    <Sparkles className="h-3.5 w-3.5 text-emerald-600" />
                    Safer Least-Privilege Alternatives
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {latestSim.safer_alternatives.map((alt, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => applySaferAlternative(alt)}
                        className="rounded-xl border border-emerald-200 bg-white px-2.5 py-1 text-left text-[11px] font-medium text-[#181826] hover:border-emerald-500 focus-ring"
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

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <Panel
          title="AI Guardian Sub-Agent Advisory & Policy Firewall"
          subtitle="Guardian output is advisory; deterministic backend Firewall validation always governs execution"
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
                  <span className="font-mono text-xs font-bold text-[#181826]">
                    {latestGuardian.review_code}
                  </span>
                  <StatusBadge
                    label={latestGuardian.recommendation}
                    tone={statusTone(latestGuardian.recommendation)}
                  />
                </div>
                <StatusBadge label="ADVISORY ONLY — FIREWALL MANDATORY" tone="blue" />
              </div>
              <p className="font-mono text-[11px] text-[#68667A]">
                Agent: {latestGuardian.trueforge_agent_name} • Confidence:{' '}
                {(latestGuardian.confidence * 100).toFixed(0)}%
              </p>
              <div className="space-y-1">
                {latestGuardian.reasons.map((r, i) => (
                  <p key={i} className="text-xs text-[#5E5B72]">
                    • {r}
                  </p>
                ))}
              </div>
              {latestGuardian.missing_information.length > 0 && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-800 font-medium">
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
          <div className="max-h-72 divide-y divide-[#EDE8F6] overflow-y-auto pr-1">
            {simHistory.slice(0, 8).map((sim) => (
              <button
                key={sim.simulation_id}
                type="button"
                onClick={() => setLatestSim(sim)}
                className="flex w-full items-center justify-between px-2.5 py-2 text-left text-xs transition-colors hover:bg-[#FAF8FE] rounded-xl focus-ring"
              >
                <div className="min-w-0">
                  <span className="font-mono font-semibold text-[#181826]">{sim.target_resource}</span>
                  <p className="font-mono text-[10px] text-[#7E7B94]">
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
                className="flex w-full items-center justify-between px-2.5 py-2 text-left text-xs transition-colors hover:bg-[#FAF8FE] rounded-xl focus-ring"
              >
                <div>
                  <span className="font-mono font-semibold text-[#181826]">{g.review_code}</span>
                  <p className="font-mono text-[10px] text-[#7E7B94]">{g.trueforge_agent_name}</p>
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
