import {
  Activity,
  ArrowRight,
  CalendarDays,
  ChevronRight,
  Cpu,
  KeyRound,
  Radar,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Ticket as TicketIcon,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { api, gatewayApi } from '../lib/api';
import type {
  ApprovalRequest,
  Employee,
  EnvironmentInfo,
  FirewallBridge,
  GatewayCapabilitySummary,
  LeaveBalance,
  PermissionGrant,
  ProofReceipt,
  ServiceHealth,
  Ticket,
} from '../types/api';
import {
  AccessPilotMark,
  CollapsibleSection,
  ErrorBanner,
  Kbd,
  MetricTile,
  SkeletonList,
  StatusBadge,
  statusTone,
} from '../components/ui';

interface CommandHomeProps {
  token: string;
  user: Employee;
  envInfo: EnvironmentInfo | null;
  onNavigate: (nav: string, subTab?: 'access' | 'leave' | 'ticket') => void;
  onLaunchAgentPrompt: (prompt: string) => void;
  onOpenPalette: () => void;
}

export const CommandHome: React.FC<CommandHomeProps> = ({
  token,
  user,
  envInfo,
  onNavigate,
  onLaunchAgentPrompt,
  onOpenPalette,
}) => {
  const [commandInput, setCommandInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [grants, setGrants] = useState<PermissionGrant[]>([]);
  const [approvals, setApprovals] = useState<ApprovalRequest[]>([]);
  const [bridges, setBridges] = useState<FirewallBridge[]>([]);
  const [balances, setBalances] = useState<LeaveBalance[]>([]);
  const [services, setServices] = useState<ServiceHealth[]>([]);
  const [receipts, setReceipts] = useState<ProofReceipt[]>([]);
  const [caps, setCaps] = useState<GatewayCapabilitySummary | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [tk, gr, ap, br, bl, srv, rc, gCaps] = await Promise.all([
        api.listTickets(token),
        api.listPermissions(token),
        api.listApprovals(token),
        api.listBridges(token),
        api.listLeaveBalances(token),
        api.listServiceHealth(token),
        api.listProofReceipts(token),
        gatewayApi.getCapabilities(token).then((r) => r.data).catch(() => null),
      ]);
      setTickets(tk);
      setGrants(gr);
      setApprovals(ap);
      setBridges(br);
      setBalances(bl);
      setServices(srv);
      setReceipts(rc);
      setCaps(gCaps);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sync workspace telemetry.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [token, user.id]);

  const handleDispatch = (e: React.FormEvent) => {
    e.preventDefault();
    const text = commandInput.trim();
    if (!text) return;
    onLaunchAgentPrompt(text);
  };

  const pendingBridges = bridges.filter((b) => b.status === 'pending');
  const pendingDomain = approvals.filter((a) => a.status === 'pending');
  const totalPending = pendingBridges.length + pendingDomain.length;
  const activeGrants = grants.filter((g) => g.status === 'active').length;
  const openTickets = tickets.filter((t) => ['open', 'in_progress', 'pending_approval'].includes(t.status)).length;
  const annualLeft = balances.find((b) => b.leave_type === 'annual')?.remaining_days ?? 0;
  const degradedServices = services.filter((s) => s.status !== 'healthy');
  const verifiedReceipts = receipts.filter((r) => r.verification_result === 'verified').length;

  const isReviewer = ['manager', 'hr_admin', 'it_admin'].includes(user.role);
  const canRadar = ['it_admin', 'hr_admin', 'manager', 'auditor'].includes(user.role);
  const canAudit = ['auditor', 'it_admin', 'hr_admin'].includes(user.role);

  const quickActions = [
    {
      label: 'Request Access',
      hint: 'Repo / Slack / Dashboard',
      icon: <KeyRound className="h-3.5 w-3.5 text-[#FF625D]" />,
      onClick: () => onNavigate('requests', 'access'),
    },
    {
      label: 'Submit Leave',
      hint: `${annualLeft}d annual available`,
      icon: <CalendarDays className="h-3.5 w-3.5 text-emerald-400" />,
      onClick: () => onNavigate('requests', 'leave'),
    },
    {
      label: 'Report IT Issue',
      hint: 'Idempotent ticket',
      icon: <TicketIcon className="h-3.5 w-3.5 text-sky-400" />,
      onClick: () => onNavigate('requests', 'ticket'),
    },
    ...(isReviewer
      ? [
          {
            label: `Review Approvals (${totalPending})`,
            hint: 'TrueForge HITL & domain queue',
            icon: <ShieldCheck className="h-3.5 w-3.5 text-amber-400" />,
            onClick: () => onNavigate('approvals'),
          },
        ]
      : []),
    ...(canRadar
      ? [
          {
            label: 'Problem Radar',
            hint: 'Alerts & incident correlation',
            icon: <Radar className="h-3.5 w-3.5 text-amber-400" />,
            onClick: () => onNavigate('radar'),
          },
        ]
      : []),
    ...(canAudit
      ? [
          {
            label: 'Audit & Eval',
            hint: 'Benchmarks & logs',
            icon: <Activity className="h-3.5 w-3.5 text-[#929299]" />,
            onClick: () => onNavigate('audit'),
          },
        ]
      : []),
  ];

  const recentRequests = [
    ...tickets.slice(0, 3).map((t) => ({
      id: t.ticket_code,
      title: t.title,
      kind: 'Ticket',
      status: t.status,
      meta: t.priority,
    })),
    ...grants.slice(0, 3).map((g) => ({
      id: `${g.resource_type}:${g.resource_id}`,
      title: `${g.permission_level.toUpperCase()} access (${g.is_temporary ? 'temporary' : 'standing'})`,
      kind: 'Grant',
      status: g.status,
      meta: g.resource_type,
    })),
  ].slice(0, 5);

  return (
    <div className="mx-auto max-w-4xl space-y-6 py-4 sm:py-8">
      {/* Minimal Header & Context Greeting */}
      <div className="flex flex-col items-center text-center">
        <div className="inline-flex items-center gap-2 rounded-full border border-[#303034] bg-[#1D1D21] px-3 py-1 text-[11px] text-[#929299]">
          <AccessPilotMark className="h-3.5 w-3.5" />
          <span>{envInfo?.company ?? 'Nexora Technologies'}</span>
          <span className="text-[#303034]">•</span>
          <span className="font-mono text-[#F5F5F5]">{user.role}</span>
        </div>

        <h1 className="mt-4 text-2xl sm:text-3xl font-semibold tracking-tight text-[#F5F5F5]">
          Welcome back, {user.full_name}
        </h1>
        <p className="mt-1.5 text-[13px] text-[#929299]">
          {user.title} · {user.location} — Ask the TrueForge orchestrator or jump anywhere with{' '}
          <Kbd>Ctrl</Kbd> <Kbd>K</Kbd>
        </p>
      </div>

      {/* Centered AI Command Launcher */}
      <form
        onSubmit={handleDispatch}
        className="rounded-xl border border-[#303034] bg-[#1D1D21] p-2 shadow-raycast transition-colors duration-150 focus-within:border-[#FF625D]"
      >
        <div className="flex items-center gap-2 px-2 py-1">
          <Terminal className="h-4 w-4 shrink-0 text-[#FF625D]" />
          <input
            type="text"
            value={commandInput}
            onChange={(e) => setCommandInput(e.target.value)}
            placeholder="Describe an IT access, HR leave, onboarding, or incident task for AccessPilot AI..."
            aria-label="Ask AccessPilot AI command bar"
            className="flex-1 bg-transparent py-2 text-sm text-[#F5F5F5] placeholder:text-[#6E6E77] focus:outline-none"
          />
          <button
            type="button"
            onClick={onOpenPalette}
            className="hidden sm:inline-flex items-center gap-1.5 rounded-md border border-[#303034] bg-[#252529] px-2 py-1 text-[11px] text-[#929299] hover:text-[#F5F5F5] transition-colors duration-150 focus-ring"
          >
            <Search className="h-3 w-3" />
            <span>Commands</span>
            <Kbd>Ctrl K</Kbd>
          </button>
          <button
            type="submit"
            disabled={!commandInput.trim()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#FF625D] px-3.5 py-2 text-xs font-semibold text-white transition-opacity duration-150 hover:opacity-95 disabled:opacity-40 focus-ring"
          >
            <span>Run AI</span>
            <Send className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Starter Prompts */}
        <div className="mt-1 flex flex-wrap items-center gap-1.5 border-t border-[#303034]/80 px-2 pt-2 pb-1 text-[11px]">
          <span className="text-[#6E6E77] mr-1">Try:</span>
          {[
            'Check my leave balance and open IT tickets',
            'Request temporary 8h read access to nexora/core-api',
            'Analyze current service health alerts',
          ].map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => setCommandInput(preset)}
              className="rounded-md border border-[#303034] bg-[#111113] px-2 py-0.5 text-[#929299] hover:border-[#424248] hover:text-[#F5F5F5] transition-colors duration-150 focus-ring"
            >
              {preset}
            </button>
          ))}
        </div>
      </form>

      {error && <ErrorBanner message={error} onRetry={() => void load()} />}

      {/* Role-Aware Quick Actions */}
      <div className="space-y-2">
        <div className="flex items-center justify-between px-1">
          <span className="text-[11px] font-medium uppercase tracking-wider text-[#6E6E77]">
            Quick Actions
          </span>
          <button
            type="button"
            onClick={() => onNavigate('mission')}
            className="inline-flex items-center gap-1 text-[11px] text-[#929299] hover:text-[#F5F5F5] transition-colors focus-ring rounded px-1"
          >
            <span>Open AI Conversation Workspace</span>
            <ArrowRight className="h-3 w-3" />
          </button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {quickActions.map((act) => (
            <button
              key={act.label}
              type="button"
              onClick={act.onClick}
              className="group flex items-center justify-between gap-3 rounded-lg border border-[#303034] bg-[#1D1D21] px-3.5 py-2.5 text-left transition-all duration-150 hover:border-[#424248] hover:bg-[#252529] focus-ring"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[#303034] bg-[#111113]">
                  {act.icon}
                </span>
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-[#F5F5F5]">{act.label}</p>
                  <p className="truncate text-[11px] text-[#929299]">{act.hint}</p>
                </div>
              </div>
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#6E6E77] transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-[#F5F5F5]" />
            </button>
          ))}
        </div>
      </div>

      {/* Compact Recent Activity + Pending Approvals */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-lg border border-[#303034] bg-[#1D1D21] overflow-hidden">
          <div className="flex items-center justify-between border-b border-[#303034] px-4 py-2.5">
            <span className="text-xs font-semibold text-[#F5F5F5]">Recent Requests</span>
            <button
              type="button"
              onClick={() => onNavigate('requests')}
              className="text-[11px] text-[#929299] hover:text-[#FF625D] transition-colors focus-ring rounded px-1"
            >
              View all
            </button>
          </div>
          <div className="p-2">
            {loading ? (
              <div className="p-2">
                <SkeletonList rows={3} />
              </div>
            ) : recentRequests.length === 0 ? (
              <p className="py-6 text-center text-xs text-[#929299]">No scoped requests recorded yet.</p>
            ) : (
              <div className="divide-y divide-[#26262B]">
                {recentRequests.map((item, idx) => (
                  <button
                    key={`${item.id}-${idx}`}
                    type="button"
                    onClick={() => onNavigate('requests')}
                    className="flex w-full items-center justify-between gap-3 rounded-md px-2.5 py-2 text-left transition-colors duration-100 hover:bg-[#252529] focus-ring"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-[#F5F5F5]">{item.title}</p>
                      <p className="truncate font-mono text-[10px] text-[#929299]">
                        {item.kind} · {item.id}
                      </p>
                    </div>
                    <StatusBadge label={item.status} tone={statusTone(item.status)} />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        <div className="rounded-lg border border-[#303034] bg-[#1D1D21] overflow-hidden">
          <div className="flex items-center justify-between border-b border-[#303034] px-4 py-2.5">
            <span className="text-xs font-semibold text-[#F5F5F5]">Pending Approvals</span>
            <button
              type="button"
              onClick={() => onNavigate('approvals')}
              className="text-[11px] text-[#929299] hover:text-[#FF625D] transition-colors focus-ring rounded px-1"
            >
              Open queue
            </button>
          </div>
          <div className="p-2">
            {loading ? (
              <div className="p-2">
                <SkeletonList rows={3} />
              </div>
            ) : totalPending === 0 ? (
              <p className="py-6 text-center text-xs text-[#929299]">
                Approval queue is clear ({bridges.length + approvals.length} historical items).
              </p>
            ) : (
              <div className="divide-y divide-[#26262B]">
                {pendingBridges.slice(0, 3).map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => onNavigate('approvals')}
                    className="flex w-full items-center justify-between gap-3 rounded-md px-2.5 py-2 text-left transition-colors duration-100 hover:bg-[#252529] focus-ring"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-mono text-xs font-medium text-[#F5F5F5]">
                        {b.mcp_server}.{b.tool_name}
                      </p>
                      <p className="truncate text-[11px] text-[#929299]">
                        Requires {b.required_role} · {b.policy_code}
                      </p>
                    </div>
                    <StatusBadge label="HITL PAUSE" tone="amber" />
                  </button>
                ))}
                {pendingDomain.slice(0, 3).map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => onNavigate('approvals')}
                    className="flex w-full items-center justify-between gap-3 rounded-md px-2.5 py-2 text-left transition-colors duration-100 hover:bg-[#252529] focus-ring"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-mono text-xs font-medium text-[#F5F5F5]">
                        {a.target_type} ({a.target_id.slice(0, 8)}…)
                      </p>
                      <p className="truncate text-[11px] text-[#929299]">
                        Requires {a.required_role}
                      </p>
                    </div>
                    <StatusBadge label="PENDING" tone="amber" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Compact Runtime Status + Expandable Technical Telemetry */}
      <CollapsibleSection
        title="Live Runtime Status & Enterprise Telemetry"
        subtitle="TrueForge Gateway, MCP tools, and scoped metrics"
        rightMeta={
          <div className="flex items-center gap-2">
            <StatusBadge
              label={caps?.trueforge_reachable ? 'TRUEFORGE ONLINE' : 'GATEWAY CHECK'}
              tone={caps?.trueforge_reachable ? 'teal' : 'amber'}
            />
            {caps && (
              <span className="hidden sm:inline font-mono text-[11px] text-[#929299]">
                {caps.mcp_servers.length} MCPs · {caps.context_engineering.preloaded_tools_count}/
                {caps.context_engineering.total_enabled_tools_count} preloaded
              </span>
            )}
          </div>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <MetricTile
              label="Active Permissions"
              value={activeGrants}
              hint={`${grants.length} total scoped`}
              tone="teal"
              icon={<KeyRound className="h-3.5 w-3.5" />}
            />
            <MetricTile
              label="Open Tickets"
              value={openTickets}
              hint={`${annualLeft}d annual PTO left`}
              tone={openTickets > 5 ? 'amber' : 'neutral'}
              icon={<TicketIcon className="h-3.5 w-3.5" />}
            />
            <MetricTile
              label="Service Health"
              value={`${services.length - degradedServices.length}/${services.length}`}
              hint={degradedServices.length > 0 ? 'Degraded services present' : 'All healthy'}
              tone={degradedServices.length > 0 ? 'red' : 'teal'}
              icon={<Activity className="h-3.5 w-3.5" />}
            />
            <MetricTile
              label="Verified PoW Receipts"
              value={verifiedReceipts}
              hint={`${receipts.length} total receipts`}
              tone="teal"
              icon={<ShieldAlert className="h-3.5 w-3.5" />}
            />
          </div>

          {!caps ? (
            <p className="text-xs text-amber-300">
              TrueForge Gateway unreachable or offline. Genuine capability telemetry appears once Gateway (:8080) responds.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
              <div className="flex items-center justify-between rounded-md border border-[#303034] bg-[#111113] px-3 py-2">
                <span className="text-[#929299] flex items-center gap-1.5">
                  <Cpu className="h-3.5 w-3.5 text-[#FF625D]" /> Compaction
                </span>
                <span className="font-mono text-[#F5F5F5]">
                  {caps.context_engineering.compaction_trigger_tokens} tok
                </span>
              </div>
              <div className="flex items-center justify-between rounded-md border border-[#303034] bg-[#111113] px-3 py-2">
                <span className="text-[#929299]">Memory (Zep)</span>
                <StatusBadge label={caps.memory_provider.status} />
              </div>
              <div className="flex items-center justify-between rounded-md border border-[#303034] bg-[#111113] px-3 py-2">
                <span className="text-[#929299]">Sandbox (Daytona)</span>
                <StatusBadge label={caps.sandbox_provider.status} />
              </div>
            </div>
          )}
        </div>
      </CollapsibleSection>
    </div>
  );
};
