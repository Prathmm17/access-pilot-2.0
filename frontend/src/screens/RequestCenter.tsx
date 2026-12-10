import { Bot, CalendarDays, KeyRound, Play, ShieldCheck, Ticket as TicketIcon } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import {
  EmptyState,
  ErrorBanner,
  Panel,
  SectionHeader,
  SkeletonList,
  StatusBadge,
} from '../components/ui';
import { ApiError, api, gatewayApi } from '../lib/api';
import type {
  Employee,
  GuardianReview,
  InternalDashboard,
  LeaveBalance,
  LeaveRequest,
  PermissionGrant,
  RepoWorkspace,
  ShadowSimulation,
  SlackChannel,
  Ticket,
} from '../types/api';

export function RequestCenter({
  token,
  user,
  initialSubTab = 'access',
  onLaunchAgentPrompt,
}: {
  token: string;
  user: Employee;
  initialSubTab?: 'access' | 'leave' | 'ticket';
  onLaunchAgentPrompt: (prompt: string) => void;
}) {
  const [subTab, setSubTab] = useState<'access' | 'leave' | 'ticket'>(initialSubTab);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [repos, setRepos] = useState<RepoWorkspace[]>([]);
  const [channels, setChannels] = useState<SlackChannel[]>([]);
  const [dashboards, setDashboards] = useState<InternalDashboard[]>([]);
  const [grants, setGrants] = useState<PermissionGrant[]>([]);
  const [balances, setBalances] = useState<LeaveBalance[]>([]);
  const [leaveReqs, setLeaveReqs] = useState<LeaveRequest[]>([]);
  const [tickets, setTickets] = useState<Ticket[]>([]);

  const [resType, setResType] = useState<'repo' | 'slack_channel' | 'dashboard'>('repo');
  const [resId, setResId] = useState('nexora/core-api');
  const [permLevel, setPermLevel] = useState<'read' | 'write' | 'admin'>('read');
  const [isTemp, setIsTemp] = useState(true);
  const [durationHours, setDurationHours] = useState(12);
  const [justification, setJustification] = useState('Temporary scoped engineering audit access.');
  const [shadowSim, setShadowSim] = useState<ShadowSimulation | null>(null);
  const [guardianRev, setGuardianRev] = useState<GuardianReview | null>(null);
  const [busyAction, setBusyAction] = useState(false);

  const [leaveType, setLeaveType] = useState<'annual' | 'sick' | 'casual'>('annual');
  const [startDate, setStartDate] = useState('2026-12-21');
  const [endDate, setEndDate] = useState('2026-12-22');
  const [leaveReason, setLeaveReason] = useState('Planned year-end time off.');

  const [tCat, setTCat] = useState('vpn_network');
  const [tPrio, setTPrio] = useState('medium');
  const [tTitle, setTTitle] = useState('');
  const [tDesc, setTDesc] = useState('');
  const [ticketDraftKey, setTicketDraftKey] = useState(() => `ui-tkt-${crypto.randomUUID().slice(0, 12)}`);
  const submitLockRef = useRef(false);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  const load = async () => {
    setLoading(true);
    try {
      const [rp, ch, db, gr, bal, lr, tk] = await Promise.all([
        api.listRepos(token),
        api.listChannels(token),
        api.listDashboards(token),
        api.listPermissions(token),
        api.listLeaveBalances(token),
        api.listLeaveRequests(token),
        api.listTickets(token),
      ]);
      setRepos(rp);
      setChannels(ch);
      setDashboards(db);
      setGrants(gr);
      setBalances(bal);
      setLeaveReqs(lr);
      setTickets(tk);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load request catalogs.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [token, user.id]);

  const catalogOptions =
    resType === 'repo'
      ? repos.map((r) => r.slug)
      : resType === 'slack_channel'
        ? channels.map((c) => c.channel_name)
        : dashboards.map((d) => d.slug);

  const runShadowAndGuardian = async () => {
    if (submitLockRef.current) return;
    submitLockRef.current = true;
    setBusyAction(true);
    setError(null);
    setNotice(null);
    const args = {
      resource_type: resType,
      resource_id: resId,
      permission_level: permLevel,
      is_temporary: isTemp,
      ...(isTemp ? { duration_hours: durationHours } : {}),
      justification,
    };
    try {
      const sim = await api.simulateShadow(token, {
        action_type: 'permission_grant',
        arguments: args,
      });
      setShadowSim(sim);
      try {
        const gRes = await gatewayApi.reviewWithGuardian(token, {
          action_type: 'permission_grant',
          arguments: args,
        });
        setGuardianRev(gRes.data.guardian_review);
      } catch {
        setNotice('Shadow simulation completed cleanly (TrueForge Guardian specialist offline or throttled).');
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Shadow simulation failed.');
    } finally {
      submitLockRef.current = false;
      setBusyAction(false);
    }
  };

  const submitAccessRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current) return;
    submitLockRef.current = true;
    setBusyAction(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.requestPermission(token, {
        resource_type: resType,
        resource_id: resId,
        permission_level: permLevel,
        is_temporary: isTemp,
        ...(isTemp ? { duration_hours: durationHours } : { duration_hours: null }),
        justification,
      });
      setNotice(`Created permission request (${res.grant.status}) · Operation ${res.operation_id}`);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Access request rejected by backend policy.');
    } finally {
      submitLockRef.current = false;
      setBusyAction(false);
    }
  };

  const submitLeaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current) return;
    submitLockRef.current = true;
    setBusyAction(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.submitLeave(token, {
        leave_type: leaveType,
        start_date: startDate,
        end_date: endDate,
        reason: leaveReason,
      });
      setNotice(`Leave request submitted (${res.leave_request.days_requested} days) · Approval ${res.approval_request_id}`);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Leave request failed.');
    } finally {
      submitLockRef.current = false;
      setBusyAction(false);
    }
  };

  const submitTicketForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current) return;
    submitLockRef.current = true;
    setBusyAction(true);
    setError(null);
    setNotice(null);
    try {
      const tkt = await api.createTicket(
        token,
        { category: tCat, priority: tPrio, title: tTitle, description: tDesc },
        ticketDraftKey,
      );
      setNotice(`Created ticket ${tkt.ticket_code} (${tkt.status})`);
      setTTitle('');
      setTDesc('');
      setTicketDraftKey(`ui-tkt-${crypto.randomUUID().slice(0, 12)}`);
      await load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Ticket submission failed.');
    } finally {
      submitLockRef.current = false;
      setBusyAction(false);
    }
  };

  return (
    <div className="space-y-5">
      <SectionHeader
        eyebrow="Employee Request Center"
        title="Access, Leave & Support Requests"
        description="Submit governed requests directly to the Nexora Policy Backend or hand off to the TrueForge AI agent with Shadow preflight and HITL checkpoints."
        actions={
          <div className="flex items-center gap-1 rounded-xl border border-[#E3DCEF] bg-[#FAF8FE] p-1">
            {(['access', 'leave', 'ticket'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setSubTab(tab)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-all duration-150 focus-ring ${
                  subTab === tab
                    ? 'bg-white text-[#6D28D9] border border-[#DDD3FA] shadow-sm'
                    : 'text-[#5E5B72] hover:text-[#181826] border border-transparent'
                }`}
              >
                {tab === 'access' ? 'Access Request' : tab === 'leave' ? 'Leave Request' : 'IT Ticket'}
              </button>
            ))}
          </div>
        }
      />

      {error && <ErrorBanner message={error} />}
      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-mono font-medium text-emerald-800">
          {notice}
        </div>
      )}

      {subTab === 'access' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <Panel
            className="lg:col-span-6"
            title="Request Enterprise Resource Access"
            subtitle="POL-IT-ACCESS least-privilege enforcement & Shadow preflight"
          >
            <form onSubmit={submitAccessRequest} className="space-y-3.5 text-sm">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-[#5E5B72] mb-1">Resource Type</label>
                  <select
                    value={resType}
                    onChange={(e) => {
                      const next = e.target.value as 'repo' | 'slack_channel' | 'dashboard';
                      setResType(next);
                      if (next === 'repo' && repos[0]) setResId(repos[0].slug);
                      if (next === 'slack_channel' && channels[0]) setResId(channels[0].channel_name);
                      if (next === 'dashboard' && dashboards[0]) setResId(dashboards[0].slug);
                    }}
                    className="w-full px-3 py-2 bg-[#FAF8FE] border border-[#DDD3FA] rounded-xl text-[#181826] text-xs focus:bg-white focus:border-[#7C3AED] focus:outline-none"
                  >
                    <option value="repo">Git Repository</option>
                    <option value="slack_channel">Slack Channel</option>
                    <option value="dashboard">Internal Dashboard</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-[#5E5B72] mb-1">Target Resource</label>
                  <select
                    value={resId}
                    onChange={(e) => setResId(e.target.value)}
                    className="w-full px-3 py-2 bg-[#FAF8FE] border border-[#DDD3FA] rounded-xl text-[#181826] text-xs font-mono focus:bg-white focus:border-[#7C3AED] focus:outline-none"
                  >
                    {catalogOptions.map((opt) => (
                      <option key={opt} value={opt}>
                        {opt}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <div>
                  <label className="block text-[11px] font-semibold text-[#5E5B72] mb-1">Level</label>
                  <select
                    value={permLevel}
                    onChange={(e) => setPermLevel(e.target.value as 'read' | 'write' | 'admin')}
                    className="w-full px-3 py-2 bg-[#FAF8FE] border border-[#DDD3FA] rounded-xl text-[#181826] text-xs focus:bg-white focus:border-[#7C3AED] focus:outline-none"
                  >
                    <option value="read">read</option>
                    <option value="write">write</option>
                    <option value="admin">admin</option>
                  </select>
                </div>
                <label className="flex items-center gap-2 text-xs font-medium text-[#181826] pb-2">
                  <input
                    type="checkbox"
                    checked={isTemp}
                    onChange={(e) => setIsTemp(e.target.checked)}
                    className="rounded border-[#DDD3FA] accent-[#7C3AED]"
                  />
                  Temporary Access
                </label>
                {isTemp && (
                  <div>
                    <label className="block text-[11px] font-semibold text-[#5E5B72] mb-1">Hours</label>
                    <input
                      type="number"
                      min={1}
                      max={720}
                      value={durationHours}
                      onChange={(e) => setDurationHours(Number(e.target.value))}
                      className="w-full px-3 py-2 bg-[#FAF8FE] border border-[#DDD3FA] rounded-xl text-[#181826] text-xs font-mono focus:bg-white focus:border-[#7C3AED] focus:outline-none"
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#5E5B72] mb-1">Business Justification</label>
                <textarea
                  rows={2}
                  required
                  value={justification}
                  onChange={(e) => setJustification(e.target.value)}
                  className="w-full px-3 py-2 bg-[#FAF8FE] border border-[#DDD3FA] rounded-xl text-[#181826] text-xs focus:bg-white focus:border-[#7C3AED] focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => void runShadowAndGuardian()}
                  className="px-3 py-2 text-xs font-semibold bg-[#FAF8FE] hover:bg-white border border-[#DDD3FA] rounded-xl text-[#181826] flex items-center gap-1.5 transition-colors focus-ring"
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                  Run Shadow + Guardian Preflight
                </button>
                <button
                  type="submit"
                  disabled={busyAction}
                  className="px-3.5 py-2 text-xs font-semibold bg-gradient-to-r from-[#7C3AED] to-[#9333EA] hover:opacity-95 text-white rounded-xl flex items-center gap-1.5 transition-opacity focus-ring"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  Submit Direct Request
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onLaunchAgentPrompt(
                      `Grant me ${isTemp ? `temporary ${durationHours}h ` : 'permanent '}${permLevel} access to ${resType} \`${resId}\` with justification: "${justification}". Simulate impact, verify policies, request HITL approval, and produce Proof of Work.`,
                    )
                  }
                  className="px-3 py-2 text-xs font-semibold bg-[#F2ECFE] hover:bg-[#E9DFFE] border border-[#DDD3FA] text-[#6D28D9] rounded-xl flex items-center gap-1.5 transition-colors focus-ring"
                >
                  <Bot className="w-3.5 h-3.5" />
                  Launch in TrueForge Agent
                </button>
              </div>
            </form>

            {(shadowSim || guardianRev) && (
              <div className="mt-4 pt-4 border-t border-[#EDE8F6] space-y-2.5 text-xs">
                {shadowSim && (
                  <div className="p-3 bg-[#FAF8FE] border border-[#DDD3FA] rounded-xl space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-semibold text-[#181826]">{shadowSim.simulation_id}</span>
                      <StatusBadge
                        label={`Risk: ${shadowSim.privilege_escalation_risk ?? shadowSim.risk_level ?? 'unknown'} (${shadowSim.risk_score})`}
                      />
                    </div>
                    {shadowSim.policy_violations.length > 0 && (
                      <p className="text-rose-700 font-medium">
                        Violations: {shadowSim.policy_violations.map((v) => v.reason).join('; ')}
                      </p>
                    )}
                    {shadowSim.safer_alternatives.length > 0 && (
                      <p className="text-emerald-700 font-mono text-[11px]">
                        Safer alternative: {JSON.stringify(shadowSim.safer_alternatives[0])}
                      </p>
                    )}
                  </div>
                )}
                {guardianRev && (
                  <div className="p-3 bg-[#FAF8FE] border border-[#DDD3FA] rounded-xl space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-semibold text-[#181826]">
                        {guardianRev.review_code} · {guardianRev.trueforge_agent_name}
                      </span>
                      <StatusBadge label={guardianRev.recommendation} />
                    </div>
                    <p className="text-[#5E5B72]">{guardianRev.reasons.join(' ')}</p>
                  </div>
                )}
              </div>
            )}
          </Panel>

          <Panel
            className="lg:col-span-6"
            title="Current Permission Grants"
            subtitle="Live SQLite records scoped to active session"
          >
            {loading ? (
              <SkeletonList rows={4} />
            ) : grants.length === 0 ? (
              <EmptyState title="No permission grants" description="No active or historical grants found." />
            ) : (
              <div className="divide-y divide-[#EDE8F6] max-h-[430px] overflow-y-auto pr-1">
                {grants.map((g) => (
                  <div key={g.id} className="py-3 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-mono font-semibold text-[#181826]">
                          {g.resource_type}:{g.resource_id}
                        </span>
                        <StatusBadge label={g.permission_level} tone="blue" />
                      </div>
                      <p className="text-[11px] text-[#5E5B72] mt-1">{g.justification}</p>
                      <p className="text-[11px] font-mono text-[#7E7B94] mt-0.5">
                        {g.is_temporary && g.expires_at
                          ? `Expires ${new Date(g.expires_at).toLocaleString()}`
                          : 'Standing grant'}{' '}
                        · v{g.version}
                      </p>
                    </div>
                    <StatusBadge label={g.status} />
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>
      )}

      {subTab === 'leave' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <Panel
            className="lg:col-span-5"
            title="Submit Leave Request"
            subtitle="Validated deterministically against POL-HR-LEAVE balances"
          >
            <form onSubmit={submitLeaveForm} className="space-y-3.5 text-xs">
              <div>
                <label className="block font-semibold text-[#5E5B72] mb-1">Leave Type</label>
                <select
                  value={leaveType}
                  onChange={(e) => setLeaveType(e.target.value as 'annual' | 'sick' | 'casual')}
                  className="w-full px-3 py-2 bg-[#FAF8FE] border border-[#DDD3FA] rounded-xl text-[#181826] focus:bg-white focus:border-[#7C3AED] focus:outline-none"
                >
                  <option value="annual">annual</option>
                  <option value="sick">sick</option>
                  <option value="casual">casual</option>
                </select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#5E5B72] mb-1">Start Date</label>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="w-full px-3 py-2 bg-[#FAF8FE] border border-[#DDD3FA] rounded-xl text-[#181826] font-mono focus:bg-white focus:border-[#7C3AED] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[#5E5B72] mb-1">End Date</label>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="w-full px-3 py-2 bg-[#FAF8FE] border border-[#DDD3FA] rounded-xl text-[#181826] font-mono focus:bg-white focus:border-[#7C3AED] focus:outline-none"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold text-[#5E5B72] mb-1">Reason</label>
                <textarea
                  rows={2}
                  required
                  value={leaveReason}
                  onChange={(e) => setLeaveReason(e.target.value)}
                  className="w-full px-3 py-2 bg-[#FAF8FE] border border-[#DDD3FA] rounded-xl text-[#181826] focus:bg-white focus:border-[#7C3AED] focus:outline-none"
                />
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="submit"
                  disabled={busyAction}
                  className="px-3.5 py-2 bg-gradient-to-r from-[#7C3AED] to-[#9333EA] hover:opacity-95 text-white font-semibold rounded-xl flex items-center gap-1.5 focus-ring"
                >
                  <CalendarDays className="w-3.5 h-3.5" /> Submit Leave Request
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onLaunchAgentPrompt(
                      `Check my leave balance and POL-HR-LEAVE policy, simulate and submit a ${leaveType} leave request from ${startDate} to ${endDate} for "${leaveReason}", obtain HITL approval, verify balance update, and generate Proof of Work.`,
                    )
                  }
                  className="px-3 py-2 bg-[#F2ECFE] hover:bg-[#E9DFFE] border border-[#DDD3FA] text-[#6D28D9] font-semibold rounded-xl flex items-center gap-1.5 focus-ring"
                >
                  <Play className="w-3.5 h-3.5" /> Run Autonomous Leave Workflow
                </button>
              </div>
            </form>
          </Panel>

          <Panel
            className="lg:col-span-7"
            title="Leave Balances & Request History"
            subtitle="Authoritative HR leave ledger"
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 mb-4">
              {balances.map((b) => (
                <div key={b.id} className="p-3 bg-[#FAF8FE] border border-[#DDD3FA] rounded-xl">
                  <div className="text-[11px] font-mono font-semibold uppercase text-[#6D28D9]">
                    {b.leave_type} ({b.year})
                  </div>
                  <div className="text-lg font-bold text-[#181826] tabular-nums mt-0.5">
                    {b.remaining_days}d left
                  </div>
                  <div className="text-[11px] text-[#7E7B94] font-mono">
                    Used {b.used_days} · Pending {b.pending_days}
                  </div>
                </div>
              ))}
            </div>
            {leaveReqs.length === 0 ? (
              <EmptyState title="No leave requests" description="Submitted leave requests appear here." />
            ) : (
              <div className="divide-y divide-[#EDE8F6] max-h-64 overflow-y-auto">
                {leaveReqs.map((lr) => (
                  <div key={lr.id} className="py-2.5 flex items-center justify-between text-xs gap-3">
                    <div className="min-w-0">
                      <span className="font-mono font-semibold text-[#181826]">
                        {lr.leave_type.toUpperCase()} · {lr.start_date} → {lr.end_date} ({lr.days_requested}d)
                      </span>
                      <p className="text-[#5E5B72] text-[11px] truncate">{lr.reason}</p>
                    </div>
                    <StatusBadge label={lr.status} />
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>
      )}

      {subTab === 'ticket' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <Panel
            className="lg:col-span-5"
            title="Create IT Helpdesk Ticket"
            subtitle="Idempotency-key protected submission"
          >
            <form onSubmit={submitTicketForm} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[#5E5B72] mb-1">Category</label>
                  <select
                    value={tCat}
                    onChange={(e) => setTCat(e.target.value)}
                    className="w-full px-3 py-2 bg-[#FAF8FE] border border-[#DDD3FA] rounded-xl text-[#181826] focus:bg-white focus:border-[#7C3AED] focus:outline-none"
                  >
                    <option value="vpn_network">vpn_network</option>
                    <option value="mfa_sso">mfa_sso</option>
                    <option value="access">access</option>
                    <option value="software">software</option>
                    <option value="hardware">hardware</option>
                    <option value="hr_ops">hr_ops</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-[#5E5B72] mb-1">Priority</label>
                  <select
                    value={tPrio}
                    onChange={(e) => setTPrio(e.target.value)}
                    className="w-full px-3 py-2 bg-[#FAF8FE] border border-[#DDD3FA] rounded-xl text-[#181826] focus:bg-white focus:border-[#7C3AED] focus:outline-none"
                  >
                    <option value="low">low</option>
                    <option value="medium">medium</option>
                    <option value="high">high</option>
                    {['manager', 'hr_admin', 'it_admin'].includes(user.role) && (
                      <option value="critical">critical</option>
                    )}
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-semibold text-[#5E5B72] mb-1">Title</label>
                <input
                  type="text"
                  required
                  minLength={4}
                  value={tTitle}
                  onChange={(e) => setTTitle(e.target.value)}
                  placeholder="Concise summary of issue..."
                  className="w-full px-3 py-2 bg-[#FAF8FE] border border-[#DDD3FA] rounded-xl text-[#181826] placeholder:text-[#9893AD] focus:bg-white focus:border-[#7C3AED] focus:outline-none"
                />
              </div>
              <div>
                <label className="block font-semibold text-[#5E5B72] mb-1">Description</label>
                <textarea
                  rows={3}
                  required
                  minLength={5}
                  value={tDesc}
                  onChange={(e) => setTDesc(e.target.value)}
                  placeholder="Include symptoms, error codes, or affected service..."
                  className="w-full px-3 py-2 bg-[#FAF8FE] border border-[#DDD3FA] rounded-xl text-[#181826] placeholder:text-[#9893AD] focus:bg-white focus:border-[#7C3AED] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={busyAction}
                className="px-3.5 py-2 bg-gradient-to-r from-[#7C3AED] to-[#9333EA] hover:opacity-95 text-white font-semibold rounded-xl flex items-center gap-1.5 focus-ring"
              >
                <TicketIcon className="w-3.5 h-3.5" /> Submit IT Ticket
              </button>
            </form>
          </Panel>

          <Panel
            className="lg:col-span-7"
            title="Ticket Queue"
            subtitle="Scoped to your role and ownership"
          >
            {loading ? (
              <SkeletonList rows={4} />
            ) : tickets.length === 0 ? (
              <EmptyState title="No tickets visible" description="Submitted tickets will appear here." />
            ) : (
              <div className="divide-y divide-[#EDE8F6] max-h-80 overflow-y-auto">
                {tickets.map((t) => (
                  <div key={t.id} className="py-2.5 flex items-start justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-semibold text-[#6D28D9]">{t.ticket_code}</span>
                        <span className="font-semibold text-[#181826] truncate">{t.title}</span>
                      </div>
                      <p className="text-[#5E5B72] text-[11px] mt-0.5 line-clamp-2">{t.description}</p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <StatusBadge label={t.status} />
                      <StatusBadge label={t.priority} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>
      )}
    </div>
  );
}
