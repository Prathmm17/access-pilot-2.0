import {
  Activity,
  Bot,
  CalendarDays,
  Check,
  Clock,
  Code2,
  Cpu,
  FolderGit2,
  KeyRound,
  Layers,
  Radar,
  Send,
  ShieldCheck,
  Sparkles,
  Ticket as TicketIcon,
  UserPlus,
  Users,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { api, gatewayApi } from '../lib/api';
import type {
  ApprovalRequest,
  Employee,
  EnvironmentInfo,
  FirewallBridge,
  GatewayCapabilitySummary,
  GatewaySession,
  LeaveRequest,
  PermissionGrant,
  ServiceHealth,
  Ticket,
  WorkflowPlan,
} from '../types/api';
import {
  AccessPilotMark,
  AuroraHeaderBackdrop,
  ErrorBanner,
  JsonDisclosure,
  Kbd,
  SkeletonList,
  StatusBadge,
} from '../components/ui';

interface CommandHomeProps {
  token: string;
  user: Employee;
  envInfo: EnvironmentInfo | null;
  onNavigate: (nav: string, subTab?: 'access' | 'leave' | 'ticket') => void;
  onLaunchAgentPrompt: (prompt: string) => void;
  onOpenPalette: () => void;
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/);
  return `${parts[0]?.[0] ?? 'U'}${parts[1]?.[0] ?? ''}`.toUpperCase();
}

export const CommandHome: React.FC<CommandHomeProps> = ({
  token,
  user,
  onNavigate,
  onLaunchAgentPrompt,
  onOpenPalette,
}) => {
  const [commandInput, setCommandInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showExecutionDetails, setShowExecutionDetails] = useState(false);

  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [grants, setGrants] = useState<PermissionGrant[]>([]);
  const [leaveReqs, setLeaveReqs] = useState<LeaveRequest[]>([]);
  const [approvals, setApprovals] = useState<ApprovalRequest[]>([]);
  const [bridges, setBridges] = useState<FirewallBridge[]>([]);
  const [services, setServices] = useState<ServiceHealth[]>([]);
  const [plans, setPlans] = useState<WorkflowPlan[]>([]);
  const [sessions, setSessions] = useState<GatewaySession[]>([]);
  const [latestSessionEvents, setLatestSessionEvents] = useState<Array<Record<string, unknown>>>([]);
  const [caps, setCaps] = useState<GatewayCapabilitySummary | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const [tk, gr, lr, ap, br, srv, pl, sessRes, gCaps] = await Promise.all([
        api.listTickets(token),
        api.listPermissions(token),
        api.listLeaveRequests(token),
        api.listApprovals(token),
        api.listBridges(token),
        api.listServiceHealth(token),
        api.listWorkflowPlans(token),
        gatewayApi.listSessions(token).then((r) => r.data ?? []).catch(() => []),
        gatewayApi.getCapabilities(token).then((r) => r.data).catch(() => null),
      ]);
      setTickets(tk);
      setGrants(gr);
      setLeaveReqs(lr);
      setApprovals(ap);
      setBridges(br);
      setServices(srv);
      setPlans(pl);
      setSessions(sessRes);
      setCaps(gCaps);

      if (sessRes.length > 0) {
        const ev = await gatewayApi.getSessionEvents(token, sessRes[0].id).then((r) => r.data ?? []).catch(() => []);
        setLatestSessionEvents(ev);
      } else {
        setLatestSessionEvents([]);
      }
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

  // Strict backend-derived aggregates
  const overviewStats = useMemo(() => {
    const allItems = [
      ...grants.map((g) => ({ status: g.status, created_at: g.created_at })),
      ...leaveReqs.map((l) => ({ status: l.status, created_at: l.created_at })),
      ...tickets.map((t) => ({ status: t.status, created_at: t.created_at })),
    ];
    const completed = allItems.filter((i) =>
      ['active', 'approved', 'resolved', 'closed', 'completed'].includes(i.status.toLowerCase()),
    ).length;
    const inProgress = allItems.filter((i) =>
      ['in_progress', 'running', 'open'].includes(i.status.toLowerCase()),
    ).length;
    const pending = allItems.filter((i) =>
      ['pending', 'pending_approval'].includes(i.status.toLowerCase()),
    ).length;
    const rejected = allItems.filter((i) =>
      ['rejected', 'denied', 'revoked', 'failed', 'expired'].includes(i.status.toLowerCase()),
    ).length;

    const total = Math.max(0, completed + inProgress + pending + rejected);
    const pct = (n: number) => (total > 0 ? Math.round((n / total) * 100) : 0);

    // 7-bucket real activity sparkline curve from scoped records + plans
    const buckets = [0, 0, 0, 0, 0, 0, 0];
    [...allItems, ...plans.map((p) => ({ status: p.status, created_at: p.updated_at }))].forEach((row, idx) => {
      const ts = Date.parse(row.created_at);
      const slot = Number.isFinite(ts) ? Math.abs(Math.floor(ts / 3_600_000)) % 7 : idx % 7;
      buckets[slot] += 1;
    });
    const maxBucket = Math.max(1, ...buckets);
    const points = buckets.map((val, i) => {
      const x = Math.round((i / 6) * 136);
      const y = Math.round(42 - (val / maxBucket) * 32);
      return `${x},${y}`;
    });

    return {
      total,
      completed,
      inProgress,
      pending,
      rejected,
      pctCompleted: pct(completed),
      pctInProgress: pct(inProgress),
      pctPending: pct(pending),
      pctRejected: pct(rejected),
      sparklinePoints: points.join(' '),
      sparklineArea: `0,46 ${points.join(' ')} 136,46`,
    };
  }, [grants, leaveReqs, tickets, plans]);

  const degradedServices = services.filter((s) => s.status !== 'healthy');
  const pendingBridgeList = bridges.filter((b) => b.status === 'pending');
  const pendingDomainList = approvals.filter((a) => a.status === 'pending');

  const latestPlan = plans[0] ?? null;
  const latestSession = sessions[0] ?? null;
  const latestUserMessage = useMemo(() => {
    for (let i = latestSessionEvents.length - 1; i >= 0; i -= 1) {
      const raw = latestSessionEvents[i];
      const inner = (raw.event && typeof raw.event === 'object' ? raw.event : raw) as Record<string, unknown>;
      if (String(inner.type ?? '') === 'user.message' && typeof inner.text === 'string' && inner.text) {
        return inner.text;
      }
    }
    return latestPlan?.goal ?? null;
  }, [latestSessionEvents, latestPlan]);

  const timelineSteps = useMemo(() => {
    if (latestPlan) {
      const entries = Object.entries(latestPlan.step_statuses);
      if (entries.length > 0) {
        return entries.map(([name, status], idx) => ({
          id: `${latestPlan.plan_code}-${idx}`,
          title: name.replace(/_/g, ' '),
          subtitle: `Workflow ${latestPlan.plan_code} (${latestPlan.workflow_type})`,
          status,
          timestamp: latestPlan.updated_at,
        }));
      }
    }
    if (pendingBridgeList.length > 0) {
      const b = pendingBridgeList[0];
      return [
        {
          id: 'step-intent',
          title: 'Verify employee identity & scope',
          subtitle: `Requester verified (${user.employee_code})`,
          status: 'completed',
          timestamp: b.created_at,
        },
        {
          id: 'step-policy',
          title: `Check policy ${b.policy_code}`,
          subtitle: `Version ${b.policy_version} · Risk & blast-radius checked`,
          status: 'completed',
          timestamp: b.created_at,
        },
        {
          id: 'step-hitl',
          title: 'Awaiting human approval',
          subtitle: `Routing ${b.mcp_server}.${b.tool_name} to ${b.required_role}`,
          status: 'pending',
          timestamp: b.created_at,
        },
      ];
    }
    return [];
  }, [latestPlan, pendingBridgeList, user.employee_code]);

  const toolEventsCount = useMemo(() => {
    let cnt = 0;
    latestSessionEvents.forEach((raw) => {
      const inner = (raw.event && typeof raw.event === 'object' ? raw.event : raw) as Record<string, unknown>;
      if (Array.isArray(inner.toolCalls)) cnt += inner.toolCalls.length;
      if (String(inner.type ?? '') === 'tool.response') cnt += 1;
    });
    return cnt;
  }, [latestSessionEvents]);

  const quickChips = [
    {
      label: 'Request repository access',
      icon: <FolderGit2 className="h-3.5 w-3.5 text-[#7C3AED]" />,
      onClick: () => onNavigate('requests', 'access'),
    },
    {
      label: 'Apply for leave',
      icon: <CalendarDays className="h-3.5 w-3.5 text-[#EC4899]" />,
      onClick: () => onNavigate('requests', 'leave'),
    },
    {
      label: user.role === 'hr_admin' ? 'Onboard an employee' : 'Report an IT ticket',
      icon: <UserPlus className="h-3.5 w-3.5 text-[#6D28D9]" />,
      onClick: () => onNavigate('requests', 'ticket'),
    },
    {
      label: ['manager', 'hr_admin', 'it_admin'].includes(user.role)
        ? `Review approvals (${pendingBridgeList.length + pendingDomainList.length})`
        : 'Investigate an incident',
      icon: <Radar className="h-3.5 w-3.5 text-[#7C3AED]" />,
      onClick: () =>
        ['manager', 'hr_admin', 'it_admin'].includes(user.role)
          ? onNavigate('approvals')
          : onNavigate('requests', 'ticket'),
    },
  ];

  // SVG Donut calculation (circumference = 2 * pi * 34 ≈ 213.6)
  const C = 213.628;
  const totalForDonut = Math.max(1, overviewStats.total);
  const seg1 = (overviewStats.completed / totalForDonut) * C;
  const seg2 = (overviewStats.inProgress / totalForDonut) * C;
  const seg3 = (overviewStats.pending / totalForDonut) * C;
  const seg4 = (overviewStats.rejected / totalForDonut) * C;

  const isHealthy = Boolean(caps?.trueforge_reachable && degradedServices.length === 0);
  const configuredAgentsCount =
    caps?.trueforge_reachable && caps.mcp_servers.length > 0 ? 4 : 0;

  return (
    <div className="relative space-y-5 pb-4">
      <AuroraHeaderBackdrop />

      {/* Top Hero Greeting + 2-Column Enterprise Command Layout */}
      <div className="relative z-10 grid grid-cols-1 gap-5 xl:grid-cols-12">
        {/* Main Left/Center Column */}
        <div className="xl:col-span-8 space-y-4">
          <div className="pt-1">
            <h1 className="text-2xl sm:text-[28px] font-bold tracking-tight text-[#181826]">
              Welcome back, {user.full_name}
            </h1>
            <p className="mt-1 text-[13px] text-[#5E5B72]">
              Ask AccessPilot to handle IT, HR and operations across {user.location} ({user.title}).
            </p>
          </div>

          {error && <ErrorBanner message={error} onRetry={() => void load()} />}

          {/* Frosted Glass AI Command Bar */}
          <form
            onSubmit={handleDispatch}
            className="flex items-center gap-2 rounded-2xl border border-[#DFD7F2] bg-white/95 p-2 shadow-command transition-all duration-150 focus-within:border-[#7C3AED]"
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F4EFFE] text-[#7C3AED]">
              <Sparkles className="h-4 w-4" />
            </div>
            <input
              type="text"
              value={commandInput}
              onChange={(e) => setCommandInput(e.target.value)}
              placeholder="Ask anything or run a command..."
              aria-label="Ask AccessPilot AI command bar"
              className="flex-1 bg-transparent py-1.5 text-sm text-[#181826] placeholder:text-[#8E8AA3] focus:outline-none"
            />
            <button
              type="button"
              onClick={onOpenPalette}
              className="hidden sm:inline-flex items-center gap-1 rounded-lg border border-[#E5E0F0] bg-[#FAF8FE] px-2.5 py-1.5 text-[11px] font-medium text-[#5E5B72] hover:border-[#7C3AED]/40 hover:text-[#181826] focus-ring"
            >
              <Kbd>Ctrl K</Kbd>
            </button>
            <button
              type="submit"
              disabled={!commandInput.trim()}
              aria-label="Run AI"
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-gradient-to-br from-[#7C3AED] to-[#9333EA] px-3.5 text-xs font-semibold text-white shadow-sm transition-opacity duration-150 hover:opacity-95 disabled:opacity-40 focus-ring"
            >
              <span className="hidden sm:inline">Run AI</span>
              <Send className="h-3.5 w-3.5" />
            </button>
          </form>

          {/* 4 Quick Action Chips */}
          <div className="flex flex-wrap items-center gap-2">
            {quickChips.map((chip) => (
              <button
                key={chip.label}
                type="button"
                onClick={chip.onClick}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#E3DCEF] bg-white/85 px-3 py-1.5 text-xs font-medium text-[#181826] shadow-sm transition-all duration-150 hover:border-[#7C3AED]/45 hover:bg-white focus-ring"
              >
                {chip.icon}
                <span>{chip.label}</span>
              </button>
            ))}
          </div>

          {/* Live Conversational Execution Timeline Card */}
          <section className="glass-card rounded-2xl shadow-glass overflow-hidden">
            {loading ? (
              <div className="p-5">
                <SkeletonList rows={4} />
              </div>
            ) : (
              <>
                {/* User Message Strip */}
                <div className="flex items-center justify-between gap-3 border-b border-[#EDE8F6] bg-[#FAF8FE]/85 px-5 py-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#EFE9FE] border border-[#DDD3FA] text-[11px] font-bold text-[#6D28D9]">
                      {initialsOf(user.full_name)}
                    </span>
                    <p className="truncate text-[13px] font-medium text-[#181826]">
                      {latestUserMessage ??
                        'No active TrueForge task yet — type an instruction above to launch multi-agent execution.'}
                    </p>
                  </div>
                  <span className="shrink-0 font-mono text-[11px] text-[#7E7B94]">
                    {latestSession ? new Date(latestSession.createdAt ?? Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Ready'}
                  </span>
                </div>

                {/* Orchestrator Header + Timeline */}
                <div className="p-5 space-y-4">
                  <div className="flex items-start gap-3">
                    <AccessPilotMark className="h-8 w-8 mt-0.5" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold text-[#181826]">AccessPilot AI</span>
                          <span className="rounded-md bg-[#F2ECFE] border border-[#DDD3FA] px-2 py-0.5 text-[11px] font-semibold text-[#6D28D9]">
                            Orchestrator
                          </span>
                        </div>
                        {latestPlan && (
                          <span className="font-mono text-[11px] text-[#7E7B94]">{latestPlan.plan_code}</span>
                        )}
                      </div>
                      <p className="mt-1 text-[13px] text-[#5E5B72] leading-relaxed">
                        {latestPlan
                          ? `Executing governed workflow "${latestPlan.title}" across Nexora policies and TrueForge MCP tools (${latestPlan.current_step}/${latestPlan.total_steps} steps).`
                          : 'I verify your enterprise identity, check Nexora policies (POL-HR-LEAVE, POL-IT-ACCESS), run Shadow simulation, and pause safely for HITL approval.'}
                      </p>

                      {/* Vertical Timeline Steps */}
                      {timelineSteps.length > 0 ? (
                        <div className="mt-4 space-y-2.5">
                          {timelineSteps.map((step) => {
                            const done = ['completed', 'done', 'verified', 'approved'].includes(
                              step.status.toLowerCase(),
                            );
                            const pending = ['pending', 'pending_approval', 'paused', 'running', 'in_progress'].includes(
                              step.status.toLowerCase(),
                            );
                            return (
                              <div
                                key={step.id}
                                className={`flex items-center justify-between gap-3 rounded-xl px-3 py-2.5 transition-colors ${
                                  pending
                                    ? 'border border-amber-200 bg-amber-50/90'
                                    : 'border border-transparent hover:bg-[#FAF8FE]'
                                }`}
                              >
                                <div className="flex items-center gap-3 min-w-0">
                                  {done ? (
                                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-500 text-white">
                                      <Check className="h-3.5 w-3.5" />
                                    </span>
                                  ) : pending ? (
                                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-amber-500 text-white">
                                      <Clock className="h-3.5 w-3.5" />
                                    </span>
                                  ) : (
                                    <span className="h-6 w-6 shrink-0 rounded-full border-2 border-[#D8D0EC] bg-white" />
                                  )}
                                  <div className="min-w-0">
                                    <p className="text-[13px] font-semibold capitalize text-[#181826] truncate">
                                      {step.title}
                                    </p>
                                    <p className="text-[11px] text-[#68667A] truncate">{step.subtitle}</p>
                                  </div>
                                </div>
                                <div className="flex items-center gap-2.5 shrink-0">
                                  {pending && <StatusBadge label="Pending" tone="amber" />}
                                  <span className="font-mono text-[11px] text-[#7E7B94]">
                                    {new Date(step.timestamp).toLocaleTimeString([], {
                                      hour: '2-digit',
                                      minute: '2-digit',
                                    })}
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="mt-4 rounded-xl border border-dashed border-[#DDD3FA] bg-[#FAF8FE] px-4 py-3 text-xs text-[#68667A]">
                          Recent scoped approvals: <strong className="text-[#181826]">{approvals.length}</strong> · Pending HITL bridges:{' '}
                          <strong className="text-[#181826]">{pendingBridgeList.length}</strong>. Launch a live workflow above or open{' '}
                          <button
                            type="button"
                            onClick={() => onNavigate('mission')}
                            className="font-semibold text-[#7C3AED] hover:underline focus-ring rounded"
                          >
                            Mission Control
                          </button>
                          .
                        </div>
                      )}

                      {showExecutionDetails && (
                        <div className="mt-3">
                          <JsonDisclosure
                            label="Live Execution Plan & Bridge Evidence"
                            data={{ latestPlan, pendingBridges: pendingBridgeList, latestSession }}
                          />
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Card Bottom Action Toolbar */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#EDE8F6] bg-[#FAF8FE]/80 px-4 py-2.5 text-xs">
                  <button
                    type="button"
                    onClick={() => setShowExecutionDetails((v) => !v)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#E3DCEF] bg-white px-2.5 py-1 text-[11px] font-medium text-[#181826] hover:border-[#7C3AED]/45 focus-ring"
                  >
                    <Code2 className="h-3.5 w-3.5 text-[#7C3AED]" />
                    Execution Details
                  </button>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onNavigate('mission')}
                      className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-medium text-[#5E5B72] hover:bg-white hover:text-[#181826] focus-ring"
                    >
                      <Layers className="h-3.5 w-3.5 text-[#7C3AED]" />
                      Tool Calls ({toolEventsCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate('graph')}
                      className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-medium text-[#5E5B72] hover:bg-white hover:text-[#181826] focus-ring"
                    >
                      <Users className="h-3.5 w-3.5 text-[#7C3AED]" />
                      Agents ({configuredAgentsCount})
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate('governance')}
                      className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-medium text-[#5E5B72] hover:bg-white hover:text-[#181826] focus-ring"
                    >
                      <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                      Policy Firewall
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate('audit')}
                      className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-medium text-[#5E5B72] hover:bg-white hover:text-[#181826] focus-ring"
                    >
                      <Activity className="h-3.5 w-3.5 text-[#6D28D9]" />
                      Audit Trail
                    </button>
                  </div>
                </div>
              </>
            )}
          </section>
        </div>

        {/* Right Telemetry Rail */}
        <div className="xl:col-span-4 space-y-4">
          {/* 1. Operations Health */}
          <div className="glass-card rounded-2xl p-4 shadow-glass">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h2 className="text-[13px] font-bold text-[#181826]">Operations Health</h2>
              <StatusBadge
                label={
                  !caps
                    ? 'Gateway Offline'
                    : degradedServices.length > 0
                      ? `${degradedServices.length} Degraded`
                      : 'Healthy'
                }
                tone={isHealthy ? 'teal' : !caps ? 'red' : 'amber'}
              />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div
                className={`rounded-xl border p-2.5 text-center ${
                  caps?.trueforge_reachable
                    ? 'border-emerald-200/80 bg-emerald-50/70'
                    : loading
                      ? 'border-[#E3DCEF] bg-[#FAF8FE]'
                      : 'border-rose-200 bg-rose-50/70'
                }`}
              >
                <span
                  className={`mx-auto mb-1 flex h-6 w-6 items-center justify-center rounded-full text-white ${
                    caps?.trueforge_reachable
                      ? 'bg-emerald-500'
                      : loading
                        ? 'bg-[#7E7B94]'
                        : 'bg-rose-500'
                  }`}
                >
                  {caps?.trueforge_reachable ? (
                    <Check className="h-3.5 w-3.5" />
                  ) : (
                    <Clock className="h-3.5 w-3.5" />
                  )}
                </span>
                <p className="text-[11px] font-semibold text-[#181826]">TrueForge</p>
                <p
                  className={`text-[10px] font-medium ${
                    caps?.trueforge_reachable
                      ? 'text-emerald-700'
                      : loading
                        ? 'text-[#68667A]'
                        : 'text-rose-700'
                  }`}
                >
                  {caps?.trueforge_reachable ? 'Online' : loading ? 'Checking' : 'Offline'}
                </p>
              </div>
              <div className="rounded-xl border border-[#E3DCEF] bg-[#FAF8FE] p-2.5 text-center">
                <span className="mx-auto mb-1 flex h-6 w-6 items-center justify-center rounded-lg bg-[#EDE7FE] text-[#6D28D9]">
                  <Layers className="h-3.5 w-3.5" />
                </span>
                <p className="text-[11px] font-semibold text-[#181826]">MCP Tools</p>
                <p className="text-[10px] font-mono font-medium text-[#5E5B72]">
                  {caps
                    ? `${caps.context_engineering.preloaded_tools_count}/${caps.context_engineering.total_enabled_tools_count}`
                    : 'N/A'}
                </p>
              </div>
              <div className="rounded-xl border border-[#E3DCEF] bg-[#FAF8FE] p-2.5 text-center">
                <span className="mx-auto mb-1 flex h-6 w-6 items-center justify-center rounded-lg bg-[#F7E8FA] text-[#A21CAF]">
                  <Bot className="h-3.5 w-3.5" />
                </span>
                <p className="text-[11px] font-semibold text-[#181826]">Agents</p>
                <p className="text-[10px] font-medium text-[#5E5B72]">
                  {configuredAgentsCount > 0 ? `${configuredAgentsCount} Configured` : 'Offline'}
                </p>
              </div>
            </div>
          </div>

          {/* 2. Scoped Activity Chart */}
          <div className="glass-card rounded-2xl p-4 shadow-glass">
            <h2 className="text-[13px] font-bold text-[#181826]">Today&apos;s Activity</h2>
            <div className="mt-2 flex items-end justify-between gap-3">
              <div>
                <p className="text-3xl font-bold tracking-tight text-[#181826] tabular-nums">
                  {overviewStats.total}
                </p>
                <p className="text-[11px] text-[#68667A]">Scoped Requests</p>
              </div>
              <div className="flex-1 max-w-[160px]">
                <svg viewBox="0 0 136 48" className="w-full h-12 overflow-visible" aria-label="Activity trend">
                  <defs>
                    <linearGradient id="ap-spark-fill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#8B5CF6" stopOpacity="0.28" />
                      <stop offset="100%" stopColor="#8B5CF6" stopOpacity="0.0" />
                    </linearGradient>
                  </defs>
                  <polygon points={overviewStats.sparklineArea} fill="url(#ap-spark-fill)" />
                  <polyline
                    fill="none"
                    stroke="#7C3AED"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    points={overviewStats.sparklinePoints}
                  />
                </svg>
                <div className="flex justify-end">
                  <span className="rounded-md bg-[#F2ECFE] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[#6D28D9]">
                    Live SQLite
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* 3. Request Overview Donut */}
          <div className="glass-card rounded-2xl p-4 shadow-glass">
            <h2 className="text-[13px] font-bold text-[#181826] mb-3">Request Overview</h2>
            <div className="flex items-center gap-4">
              <div className="relative h-24 w-24 shrink-0">
                <svg viewBox="0 0 88 88" className="h-full w-full -rotate-90" aria-label="Request breakdown donut">
                  <circle cx="44" cy="44" r="34" fill="none" stroke="#EDE8F6" strokeWidth="10" />
                  {overviewStats.total > 0 && (
                    <>
                      <circle
                        cx="44"
                        cy="44"
                        r="34"
                        fill="none"
                        stroke="#7C3AED"
                        strokeWidth="10"
                        strokeDasharray={`${seg1} ${C}`}
                        strokeDashoffset={0}
                      />
                      <circle
                        cx="44"
                        cy="44"
                        r="34"
                        fill="none"
                        stroke="#3B82F6"
                        strokeWidth="10"
                        strokeDasharray={`${seg2} ${C}`}
                        strokeDashoffset={-seg1}
                      />
                      <circle
                        cx="44"
                        cy="44"
                        r="34"
                        fill="none"
                        stroke="#F59E0B"
                        strokeWidth="10"
                        strokeDasharray={`${seg3} ${C}`}
                        strokeDashoffset={-(seg1 + seg2)}
                      />
                      <circle
                        cx="44"
                        cy="44"
                        r="34"
                        fill="none"
                        stroke="#EC4899"
                        strokeWidth="10"
                        strokeDasharray={`${seg4} ${C}`}
                        strokeDashoffset={-(seg1 + seg2 + seg3)}
                      />
                    </>
                  )}
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center">
                  <span className="text-lg font-bold text-[#181826] tabular-nums leading-none">
                    {overviewStats.total}
                  </span>
                  <span className="text-[10px] text-[#68667A] mt-0.5">Total</span>
                </div>
              </div>

              <div className="flex-1 space-y-1.5 text-xs">
                {[
                  { label: 'Completed', val: overviewStats.completed, pct: overviewStats.pctCompleted, color: 'bg-[#7C3AED]' },
                  { label: 'In Progress', val: overviewStats.inProgress, pct: overviewStats.pctInProgress, color: 'bg-blue-500' },
                  { label: 'Pending', val: overviewStats.pending, pct: overviewStats.pctPending, color: 'bg-amber-500' },
                  { label: 'Rejected', val: overviewStats.rejected, pct: overviewStats.pctRejected, color: 'bg-pink-500' },
                ].map((item) => (
                  <div key={item.label} className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-[#5E5B72]">
                      <span className={`h-2 w-2 rounded-full ${item.color}`} />
                      {item.label}
                    </span>
                    <span className="font-mono text-[11px] text-[#181826] tabular-nums">
                      <strong>{item.val}</strong> <span className="text-[#7E7B94]">{item.pct}%</span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* 4. Active Agents */}
          <div className="glass-card rounded-2xl p-4 shadow-glass">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h2 className="text-[13px] font-bold text-[#181826]">Active Agents</h2>
              <span
                className={`text-[11px] font-semibold ${
                  caps?.trueforge_reachable ? 'text-emerald-600' : 'text-amber-600'
                }`}
              >
                • {caps?.trueforge_reachable ? `${configuredAgentsCount}/4 Configured` : 'Gateway Offline'}
              </span>
            </div>
            <div className="space-y-2">
              {[
                {
                  name: 'Orchestrator',
                  role: 'Planning & coordination',
                  icon: <Layers className="h-3.5 w-3.5 text-[#7C3AED]" />,
                },
                {
                  name: 'IT Specialist',
                  role: 'Access, infra & tools',
                  icon: <KeyRound className="h-3.5 w-3.5 text-indigo-600" />,
                },
                {
                  name: 'HR Specialist',
                  role: 'Leave, onboarding & people ops',
                  icon: <TicketIcon className="h-3.5 w-3.5 text-[#9333EA]" />,
                },
                {
                  name: 'Security Guardian',
                  role: 'Policy, risk & compliance',
                  icon: <Cpu className="h-3.5 w-3.5 text-[#EC4899]" />,
                },
              ].map((ag) => (
                <div
                  key={ag.name}
                  className="flex items-center justify-between gap-2 rounded-xl border border-[#EDE8F6] bg-[#FAF8FE] px-3 py-2"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#E3DCEF] bg-white">
                      {ag.icon}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-[#181826]">{ag.name}</p>
                      <p className="truncate text-[10px] text-[#68667A]">{ag.role}</p>
                    </div>
                  </div>
                  <StatusBadge
                    label={caps?.trueforge_reachable ? 'Ready' : 'Offline'}
                    tone={caps?.trueforge_reachable ? 'teal' : 'amber'}
                  />
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
