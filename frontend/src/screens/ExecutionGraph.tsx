import React, { useEffect, useMemo, useState } from 'react';
import {
  Download,
  FileText,
  GitBranch,
  RefreshCw,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import {
  EmptyState,
  ErrorBanner,
  JsonDisclosure,
  Panel,
  SectionHeader,
  StatusBadge,
  statusTone,
} from '../components/ui';
import { api, downloadReport, gatewayApi } from '../lib/api';
import type {
  ActionJournal,
  FirewallBridge,
  GatewaySession,
  ProofReceipt,
  WorkflowPlan,
} from '../types/api';

interface ExecutionGraphProps {
  token: string;
  initialSessionId?: string;
}

interface GraphNode {
  id: string;
  stage: number;
  label: string;
  kind: string;
  status: string;
  detail: string;
  payload: Record<string, unknown>;
}

const STAGE_TITLES = [
  '1. Intent & Plan',
  '2. Orchestrator / Sub-Agents',
  '3. Workflow & Tools',
  '4. HITL Firewall',
  '5. Proof & Recovery',
];

export const ExecutionGraph: React.FC<ExecutionGraphProps> = ({ token, initialSessionId }) => {
  const [sessions, setSessions] = useState<GatewaySession[]>([]);
  const [plans, setPlans] = useState<WorkflowPlan[]>([]);
  const [bridges, setBridges] = useState<FirewallBridge[]>([]);
  const [receipts, setReceipts] = useState<ProofReceipt[]>([]);
  const [journals, setJournals] = useState<ActionJournal[]>([]);
  const [sessionEvents, setSessionEvents] = useState<Array<Record<string, unknown>>>([]);
  const [selectedSessionId, setSelectedSessionId] = useState<string>(initialSessionId ?? '');
  const [selectedNodeId, setSelectedNodeId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [sessRes, planRows, bridgeRows, receiptRows, journalRows] = await Promise.all([
        gatewayApi.listSessions(token),
        api.listWorkflowPlans(token),
        api.listBridges(token),
        api.listProofReceipts(token),
        api.listTimeMachineJournals(token),
      ]);
      const sessList = sessRes.data ?? [];
      setSessions(sessList);
      setPlans(planRows);
      setBridges(bridgeRows);
      setReceipts(receiptRows);
      setJournals(journalRows);

      const targetSess =
        selectedSessionId ||
        initialSessionId ||
        planRows[0]?.trueforge_session_id ||
        sessList[0]?.id ||
        '';
      setSelectedSessionId(targetSess);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load execution topology.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, [token]);

  useEffect(() => {
    if (!selectedSessionId) {
      setSessionEvents([]);
      return;
    }
    void gatewayApi
      .getSessionEvents(token, selectedSessionId)
      .then((res) => setSessionEvents(res.data ?? []))
      .catch(() => setSessionEvents([]));
  }, [selectedSessionId, token]);

  const nodes = useMemo<GraphNode[]>(() => {
    const out: GraphNode[] = [];
    const matchingPlans = plans.filter((p) => !selectedSessionId || p.trueforge_session_id === selectedSessionId);
    const matchingBridges = bridges.filter(
      (b) => !selectedSessionId || b.trueforge_session_id === selectedSessionId,
    );
    const matchingReceipts = receipts.filter(
      (r) => !selectedSessionId || r.trueforge_session_id === selectedSessionId,
    );
    const matchingJournals = journals.filter(
      (j) => !selectedSessionId || j.trueforge_session_id === selectedSessionId,
    );

    const activePlan = matchingPlans[0];

    out.push({
      id: 'node-intent',
      stage: 0,
      label: activePlan?.title || 'TrueForge Session Intent',
      kind: activePlan?.workflow_type || 'session',
      status: activePlan?.workflow_state || (selectedSessionId ? 'active' : 'idle'),
      detail: activePlan?.goal || `Session ${selectedSessionId || 'unselected'}`,
      payload: {
        session_id: selectedSessionId || null,
        plan_code: activePlan?.plan_code ?? null,
        step_progress: activePlan ? `${activePlan.current_step}/${activePlan.total_steps}` : 'n/a',
      },
    });

    out.push({
      id: 'node-orchestrator',
      stage: 1,
      label: activePlan?.agent_name || 'accesspilot-helpdesk',
      kind: 'orchestrator',
      status: 'active',
      detail: `Coordinates specialist sub-agents and MCP tools.`,
      payload: { specialists_used: activePlan?.specialists_used ?? [] },
    });

    const specialists = new Set<string>(activePlan?.specialists_used ?? []);
    sessionEvents.forEach((raw) => {
      const inner = (raw.event && typeof raw.event === 'object' ? raw.event : raw) as Record<string, unknown>;
      const candidate = inner.agentName ?? inner.subagent;
      if (typeof candidate === 'string' && candidate) specialists.add(candidate);
    });

    Array.from(specialists).forEach((sp, i) => {
      out.push({
        id: `node-subagent-${i}`,
        stage: 1,
        label: sp,
        kind: 'sub-agent',
        status: 'verified',
        detail: 'Native TrueForge specialist child thread',
        payload: { specialist: sp },
      });
    });

    if (activePlan) {
      Object.entries(activePlan.step_statuses).forEach(([stepKey, st], idx) => {
        out.push({
          id: `node-step-${idx}`,
          stage: 2,
          label: stepKey,
          kind: 'workflow_step',
          status: st,
          detail: `Plan ${activePlan.plan_code} step status`,
          payload: { step: stepKey, status: st },
        });
      });
    }

    // Derive real per-tool / per-event nodes from live TrueForge session events
    sessionEvents.forEach((raw, idx) => {
      const inner = (raw.event && typeof raw.event === 'object' ? raw.event : raw) as Record<string, unknown>;
      const evType = String(inner.type ?? inner.event ?? '');
      const toolCalls = Array.isArray(inner.toolCalls)
        ? inner.toolCalls
        : Array.isArray(inner.tool_calls)
          ? inner.tool_calls
          : [];
      toolCalls.forEach((tc, tcIdx) => {
        if (tc && typeof tc === 'object') {
          const obj = tc as Record<string, unknown>;
          const toolName = String(obj.name ?? obj.toolName ?? 'mcp_tool');
          out.push({
            id: `node-ev-call-${idx}-${tcIdx}`,
            stage: 2,
            label: toolName,
            kind: 'tool_call',
            status: 'invoked',
            detail: `Turn ${String(inner.turnId ?? 'live')} proposed ${toolName}`,
            payload: obj,
          });
        }
      });
      if (evType === 'tool.response' || evType === 'tool.result') {
        const toolName = String(inner.toolName ?? inner.tool_name ?? 'tool_result');
        out.push({
          id: `node-ev-resp-${idx}`,
          stage: 2,
          label: `${toolName} result`,
          kind: 'tool_response',
          status: inner.isError === true || inner.error ? 'failed' : 'completed',
          detail: `Bounded MCP response recorded (${evType})`,
          payload: inner,
        });
      }
      if (evType === 'turn.done' || evType === 'turn.completed') {
        out.push({
          id: `node-ev-done-${idx}`,
          stage: 4,
          label: 'Turn Completed',
          kind: 'turn_done',
          status: 'completed',
          detail: `TrueForge turn ${String(inner.turnId ?? '')} completed`,
          payload: inner,
        });
      }
    });

    matchingBridges.forEach((b) => {
      out.push({
        id: `node-bridge-${b.id}`,
        stage: 3,
        label: `${b.mcp_server}.${b.tool_name}`,
        kind: 'hitl_bridge',
        status: b.status,
        detail: `Policy ${b.policy_code} (${b.required_role})`,
        payload: {
          bridge_id: b.id,
          operation_id: b.operation_id,
          resource: `${b.resource_type}:${b.resource_id}`,
          approver_id: b.approver_id,
          consumed_at: b.consumed_at,
        },
      });
    });

    matchingReceipts.forEach((r) => {
      out.push({
        id: `node-proof-${r.receipt_code}`,
        stage: 4,
        label: `Proof ${r.receipt_code}`,
        kind: 'proof_of_work',
        status: r.verification_result,
        detail: `Policy ${r.policy_code} (${r.execution_time_ms} ms)`,
        payload: {
          receipt_hash: r.receipt_hash,
          operation_ids: r.operation_ids,
          errors: r.errors,
        },
      });
    });

    matchingJournals.slice(0, 4).forEach((j) => {
      out.push({
        id: `node-journal-${j.journal_code}`,
        stage: 4,
        label: `${j.action_name} (${j.journal_code})`,
        kind: 'time_machine',
        status: j.status,
        detail: j.is_compensable ? `Compensable via ${j.compensating_action}` : 'Irreversible action',
        payload: { before_state: j.before_state, after_state: j.after_state },
      });
    });

    return out;
  }, [plans, bridges, receipts, journals, sessionEvents, selectedSessionId]);

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) ?? nodes[0] ?? null,
    [nodes, selectedNodeId],
  );

  const exportTraceJson = () => {
    downloadReport(`execution-graph-${selectedSessionId || 'all'}.json`, {
      exported_at: new Date().toISOString(),
      session_id: selectedSessionId || null,
      nodes,
      raw_events_count: sessionEvents.length,
    });
  };

  const exportTraceMarkdown = () => {
    const lines = [
      `# AccessPilot Execution Trace`,
      `- Session: \`${selectedSessionId || 'All Visible'}\``,
      `- Generated: ${new Date().toISOString()}`,
      '',
      '## Nodes',
      ...nodes.map(
        (n) => `- **[Stage ${n.stage + 1}] ${n.label}** (\`${n.kind}\`, status: \`${n.status}\`) — ${n.detail}`,
      ),
    ];
    downloadReport(`execution-trace-${selectedSessionId || 'all'}.md`, lines.join('\n'), 'text/markdown');
  };

  return (
    <div className="space-y-6">
      <SectionHeader
        eyebrow="Operational Lineage"
        title="Interactive Agent Execution Graph"
        description="Inspect multi-stage orchestrator flow, sub-agent delegations, HITL Policy Firewall gates, Proof-of-Work receipts, and rollback telemetry."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={exportTraceJson}
              className="inline-flex items-center gap-1.5 rounded border border-border-default bg-surface-raised px-2.5 py-1.5 text-xs font-medium text-text-primary hover:border-accent-teal focus-ring"
            >
              <Download className="h-3.5 w-3.5 text-accent-teal" />
              Export JSON
            </button>
            <button
              type="button"
              onClick={exportTraceMarkdown}
              className="inline-flex items-center gap-1.5 rounded border border-border-default bg-surface-raised px-2.5 py-1.5 text-xs font-medium text-text-primary hover:border-accent-teal focus-ring"
            >
              <FileText className="h-3.5 w-3.5 text-accent-teal" />
              Export Report (.md)
            </button>
            <button
              type="button"
              onClick={() => void loadData()}
              className="inline-flex items-center gap-1.5 rounded border border-border-default bg-surface-raised px-2.5 py-1.5 text-xs font-medium text-text-secondary hover:text-text-primary focus-ring"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </button>
          </div>
        }
      />

      {error && <ErrorBanner message={error} onRetry={() => void loadData()} />}

      <Panel
        title="Topology Filter"
        subtitle="Filter execution DAG by TrueForge session or view aggregated role-scoped lineage"
      >
        <div className="flex flex-wrap items-center gap-3">
          <select
            aria-label="Filter execution graph by TrueForge session"
            value={selectedSessionId}
            onChange={(e) => setSelectedSessionId(e.target.value)}
            className="min-w-[260px] rounded border border-border-default bg-surface-base px-3 py-1.5 text-xs text-text-primary focus-ring"
          >
            <option value="">All Scoped Sessions & Workflows</option>
            {sessions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.title || 'Session'} — {s.id}
              </option>
            ))}
          </select>
          <span className="font-mono text-xs text-text-muted">
            {nodes.length} topological nodes rendered
          </span>
        </div>
      </Panel>

      {loading ? (
        <p className="text-xs text-text-muted">Building execution graph...</p>
      ) : nodes.length === 0 ? (
        <EmptyState title="No workflow executions found" description="Run an agent task in Mission Control to inspect live topology." />
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          <Panel
            title="Execution DAG"
            subtitle="Click any node to inspect state transitions, policy IDs, and hashes"
            className="xl:col-span-8"
          >
            <div className="grid grid-cols-1 gap-3 md:grid-cols-5">
              {STAGE_TITLES.map((stageTitle, stageIdx) => {
                const stageNodes = nodes.filter((n) => n.stage === stageIdx);
                return (
                  <div
                    key={stageTitle}
                    className="flex flex-col rounded border border-border-subtle bg-surface-base/80 p-2.5"
                  >
                    <p className="mb-2 border-b border-border-subtle pb-1.5 text-[10px] font-semibold uppercase tracking-wider text-text-muted">
                      {stageTitle}
                    </p>
                    <div className="space-y-2">
                      {stageNodes.length === 0 ? (
                        <p className="py-4 text-center text-[11px] text-text-muted">No stage nodes</p>
                      ) : (
                        stageNodes.map((node) => {
                          const active = selectedNode?.id === node.id;
                          return (
                            <button
                              key={node.id}
                              type="button"
                              onClick={() => setSelectedNodeId(node.id)}
                              className={`w-full overflow-hidden rounded border p-2 text-left transition focus-ring ${
                                active
                                  ? 'border-accent-teal bg-surface-elevated'
                                  : 'border-border-default bg-surface-panel hover:border-accent-teal/60'
                              }`}
                            >
                              <div className="flex items-start justify-between gap-1">
                                <span className="line-clamp-2 text-[11px] font-semibold text-text-primary">
                                  {node.label}
                                </span>
                              </div>
                              <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1.5">
                                <span className="truncate font-mono text-[10px] text-text-muted">{node.kind}</span>
                                <StatusBadge label={node.status} tone={statusTone(node.status)} />
                              </div>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </Panel>

          <Panel
            title="Node Telemetry Inspector"
            subtitle="Selected execution artifact"
            className="xl:col-span-4"
          >
            {selectedNode ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {selectedNode.kind === 'hitl_bridge' ? (
                      <ShieldCheck className="h-4 w-4 text-status-amber" />
                    ) : selectedNode.kind === 'proof_of_work' ? (
                      <Sparkles className="h-4 w-4 text-accent-teal" />
                    ) : (
                      <GitBranch className="h-4 w-4 text-accent-teal" />
                    )}
                    <h3 className="text-sm font-semibold text-text-primary">{selectedNode.label}</h3>
                  </div>
                  <StatusBadge label={selectedNode.status} tone={statusTone(selectedNode.status)} />
                </div>
                <p className="text-xs leading-relaxed text-text-secondary">{selectedNode.detail}</p>
                <JsonDisclosure label="Structured Node Metadata" data={selectedNode.payload} />
              </div>
            ) : (
              <EmptyState title="No node selected" description="Select any stage node to inspect details." />
            )}
          </Panel>
        </div>
      )}
    </div>
  );
};
