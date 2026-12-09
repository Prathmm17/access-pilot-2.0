import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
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
import { api, gatewayApi } from '../lib/api';
import type { ApprovalRequest, Employee, FirewallBridge } from '../types/api';

interface ApprovalCenterProps {
  token: string;
  user: Employee;
}

export const ApprovalCenter: React.FC<ApprovalCenterProps> = ({ token, user }) => {
  const [bridges, setBridges] = useState<FirewallBridge[]>([]);
  const [approvals, setApprovals] = useState<ApprovalRequest[]>([]);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'decided'>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const decisionLockRef = useRef<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAll = async () => {
    setLoading(true);
    setError(null);
    try {
      const [bridgeRows, approvalRows] = await Promise.all([
        api.listBridges(token),
        api.listApprovals(token),
      ]);
      setBridges(bridgeRows);
      setApprovals(approvalRows);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load approval queue.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, [token]);

  const handleBridgeDecision = async (bridge: FirewallBridge, decision: 'approved' | 'rejected') => {
    if (decisionLockRef.current.has(bridge.id)) return;
    decisionLockRef.current.add(bridge.id);
    setBusyId(bridge.id);
    setError(null);
    setFeedback(null);
    try {
      const reason =
        reasons[bridge.id]?.trim() ||
        `${decision === 'approved' ? 'Approved' : 'Denied'} by ${user.employee_code} (${user.role}) in Approval Center.`;
      await gatewayApi.decideBridge(token, bridge.id, {
        decision,
        reason,
        expected_version: bridge.version,
      });
      setFeedback(`Firewall Bridge ${bridge.id} ${decision} and forwarded to TrueForge runtime.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to decide Firewall Bridge.');
    } finally {
      decisionLockRef.current.delete(bridge.id);
      setBusyId(null);
    }
  };

  const handleDomainDecision = async (req: ApprovalRequest, decision: 'approved' | 'rejected') => {
    if (decisionLockRef.current.has(req.id)) return;
    decisionLockRef.current.add(req.id);
    setBusyId(req.id);
    setError(null);
    setFeedback(null);
    try {
      const reason =
        reasons[req.id]?.trim() ||
        `${decision === 'approved' ? 'Approved' : 'Rejected'} by ${user.employee_code} (${user.role}).`;
      await api.decideApproval(token, req.id, {
        decision,
        reason,
        expected_version: req.version,
      });
      setFeedback(`Domain approval ${req.id} marked ${decision}.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to decide domain approval.');
    } finally {
      decisionLockRef.current.delete(req.id);
      setBusyId(null);
    }
  };

  const filteredBridges = bridges.filter((b) =>
    statusFilter === 'all' ? true : statusFilter === 'pending' ? b.status === 'pending' : b.status !== 'pending',
  );
  const filteredApprovals = approvals.filter((a) =>
    statusFilter === 'all' ? true : statusFilter === 'pending' ? a.status === 'pending' : a.status !== 'pending',
  );

  const pendingBridgeCount = bridges.filter((b) => b.status === 'pending').length;
  const pendingApprovalCount = approvals.filter((a) => a.status === 'pending').length;
  const decidedCount =
    bridges.filter((b) => b.status !== 'pending').length +
    approvals.filter((a) => a.status !== 'pending').length;

  return (
    <div className="space-y-6">
      <SectionHeader
        eyebrow="Human-in-the-Loop Governance"
        title="Human Approval Center"
        description="Authorize or reject sensitive TrueForge MCP tool bridges and enterprise domain requests. Self-approval and unauthorized roles are cryptographically & RBAC enforced."
        actions={
          <div className="flex items-center gap-2">
            <select
              aria-label="Filter approval status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | 'pending' | 'decided')}
              className="rounded border border-border-default bg-surface-raised px-2.5 py-1.5 text-xs text-text-primary focus-ring"
            >
              <option value="all">All Records</option>
              <option value="pending">Pending Only</option>
              <option value="decided">Decided / Consumed</option>
            </select>
            <button
              type="button"
              onClick={() => void loadAll()}
              className="inline-flex items-center gap-1.5 rounded border border-border-default bg-surface-raised px-3 py-1.5 text-xs font-medium text-text-secondary hover:text-text-primary focus-ring"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </button>
          </div>
        }
      />

      {error && <ErrorBanner message={error} onRetry={() => void loadAll()} />}
      {feedback && (
        <div className="rounded border border-accent-teal/40 bg-accent-teal/10 px-4 py-2.5 text-xs text-accent-teal">
          {feedback}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MetricTile
          label="TrueForge HITL Bridges Pending"
          value={pendingBridgeCount}
          tone={pendingBridgeCount > 0 ? 'amber' : 'teal'}
          icon={<ShieldAlert className="h-4 w-4" />}
        />
        <MetricTile
          label="Domain Approvals Pending"
          value={pendingApprovalCount}
          tone={pendingApprovalCount > 0 ? 'amber' : 'neutral'}
          icon={<Clock className="h-4 w-4" />}
        />
        <MetricTile
          label="Decided / Enforced"
          value={decidedCount}
          tone="teal"
          icon={<ShieldCheck className="h-4 w-4" />}
        />
        <MetricTile
          label="Active Reviewer Role"
          value={user.role.toUpperCase()}
          hint={user.employee_code}
          icon={<Lock className="h-4 w-4" />}
        />
      </div>

      {/* Native TrueForge Firewall Bridges */}
      <Panel
        title="Native TrueForge Tool Approval Bridges"
        subtitle="Paused MCP tool executions bound to session ID, parameter SHA-256 hash, policy version, and single-use consumption"
      >
        {loading ? (
          <p className="text-xs text-text-muted">Loading TrueForge bridges...</p>
        ) : filteredBridges.length === 0 ? (
          <EmptyState
            title="No TrueForge approval bridges match filter"
            description="Sensitive MCP writes triggered through Mission Control pause here until reviewed."
          />
        ) : (
          <div className="space-y-3">
            {filteredBridges.map((bridge) => {
              const isSelf = bridge.requester_id === user.id;
              const wrongRole = user.role !== bridge.required_role;
              const isPending = bridge.status === 'pending';
              const canAct = isPending && !isSelf && !wrongRole;

              return (
                <div
                  key={bridge.id}
                  className="rounded border border-border-default bg-surface-base/70 p-3.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-text-primary">
                          {bridge.mcp_server}.{bridge.tool_name}
                        </span>
                        <StatusBadge label={bridge.status} tone={statusTone(bridge.status)} />
                        <StatusBadge label={`REQUIRED: ${bridge.required_role}`} tone="blue" />
                      </div>
                      <p className="mt-1 text-xs text-text-secondary">
                        Target:{' '}
                        <span className="font-mono text-text-primary">
                          {bridge.resource_type}:{bridge.resource_id}
                        </span>{' '}
                        • Policy <span className="font-mono text-accent-teal">{bridge.policy_code}</span> ({bridge.policy_version})
                      </p>
                      <p className="mt-1 font-mono text-[11px] text-text-muted">
                        op={bridge.operation_id} • params_hash={bridge.params_hash.slice(0, 16)}… • expires{' '}
                        {new Date(bridge.expires_at).toLocaleString()}
                      </p>
                    </div>
                  </div>

                  {isPending && (
                    <div className="mt-3 flex flex-col gap-2 border-t border-border-subtle pt-3 sm:flex-row sm:items-center">
                      <input
                        type="text"
                        value={reasons[bridge.id] ?? ''}
                        onChange={(e) => setReasons((prev) => ({ ...prev, [bridge.id]: e.target.value }))}
                        placeholder="Reviewer audit justification (optional)..."
                        aria-label={`Justification for ${bridge.tool_name}`}
                        disabled={!canAct}
                        className="flex-1 rounded border border-border-default bg-surface-panel px-2.5 py-1.5 text-xs text-text-primary placeholder:text-text-muted disabled:opacity-50 focus-ring"
                      />
                      {canAct ? (
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={busyId === bridge.id}
                            onClick={() => void handleBridgeDecision(bridge, 'approved')}
                            className="inline-flex items-center gap-1 rounded bg-accent-teal px-3 py-1.5 text-xs font-semibold text-surface-base disabled:opacity-50 focus-ring"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Approve & Resume
                          </button>
                          <button
                            type="button"
                            disabled={busyId === bridge.id}
                            onClick={() => void handleBridgeDecision(bridge, 'rejected')}
                            className="inline-flex items-center gap-1 rounded border border-status-red/50 bg-status-red/15 px-3 py-1.5 text-xs font-semibold text-status-red disabled:opacity-50 focus-ring"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            Reject
                          </button>
                        </div>
                      ) : (
                        <div className="flex items-center gap-1.5 text-[11px] font-medium text-status-amber">
                          <Lock className="h-3.5 w-3.5" />
                          {isSelf
                            ? 'Self-approval forbidden by Policy Firewall'
                            : `Disabled: requires ${bridge.required_role} authority`}
                        </div>
                      )}
                    </div>
                  )}

                  {!isPending && bridge.decision_reason && (
                    <p className="mt-2 border-t border-border-subtle pt-2 text-[11px] text-text-muted">
                      Decision Note: <span className="text-text-secondary">{bridge.decision_reason}</span>
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Panel>

      {/* Enterprise Domain Approvals */}
      <Panel
        title="Enterprise Domain Approval Queue"
        subtitle="Direct permission grants, leave approvals, and escalation decisions"
      >
        {filteredApprovals.length === 0 ? (
          <EmptyState title="No domain approvals in view" description="All domain approval records match your current scope." />
        ) : (
          <div className="space-y-2.5">
            {filteredApprovals.map((req) => {
              const isSelf = req.requester_id === user.id;
              const wrongRole = user.role !== req.required_role;
              const isPending = req.status === 'pending';
              const canAct = isPending && !isSelf && !wrongRole;

              return (
                <div
                  key={req.id}
                  className="flex flex-col justify-between gap-3 rounded border border-border-subtle bg-surface-base/60 p-3 sm:flex-row sm:items-center"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-text-primary">
                        {req.target_type} ({req.target_id.slice(0, 8)}…)
                      </span>
                      <StatusBadge label={req.status} tone={statusTone(req.status)} />
                      <StatusBadge label={`Role: ${req.required_role}`} tone="neutral" />
                    </div>
                    <p className="mt-1 font-mono text-[11px] text-text-muted">
                      op={req.operation_id} • v{req.version} • {new Date(req.created_at).toLocaleString()}
                    </p>
                  </div>

                  {isPending ? (
                    canAct ? (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busyId === req.id}
                          onClick={() => void handleDomainDecision(req, 'approved')}
                          className="rounded bg-accent-teal px-2.5 py-1 text-xs font-semibold text-surface-base disabled:opacity-50 focus-ring"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          disabled={busyId === req.id}
                          onClick={() => void handleDomainDecision(req, 'rejected')}
                          className="rounded border border-status-red/50 bg-status-red/15 px-2.5 py-1 text-xs font-semibold text-status-red disabled:opacity-50 focus-ring"
                        >
                          Reject
                        </button>
                      </div>
                    ) : (
                      <span className="text-[11px] text-status-amber">
                        {isSelf ? 'Self-approval blocked' : `Requires ${req.required_role}`}
                      </span>
                    )
                  ) : (
                    <span className="text-xs text-text-muted">
                      {req.decision_reason || 'Completed'}
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Panel>
    </div>
  );
};
