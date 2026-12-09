import { Bot, CalendarDays, KeyRound, Play, ShieldCheck, Ticket as TicketIcon } from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import { EmptyState, ErrorBanner, Panel, SectionHeader, StatusBadge } from '../components/ui';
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
  onLaunchAgentPrompt,
}: {
  token: string;
  user: Employee;
  onLaunchAgentPrompt: (prompt: string) => void;
}) {
  const [subTab, setSubTab] = useState<'access' | 'leave' | 'ticket'>('access');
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

  // Access form
  const [resType, setResType] = useState<'repo' | 'slack_channel' | 'dashboard'>('repo');
  const [resId, setResId] = useState('nexora/core-api');
  const [permLevel, setPermLevel] = useState<'read' | 'write' | 'admin'>('read');
  const [isTemp, setIsTemp] = useState(true);
  const [durationHours, setDurationHours] = useState(12);
  const [justification, setJustification] = useState('Temporary scoped engineering audit access.');
  const [shadowSim, setShadowSim] = useState<ShadowSimulation | null>(null);
  const [guardianRev, setGuardianRev] = useState<GuardianReview | null>(null);
  const [busyAction, setBusyAction] = useState(false);

  // Leave form
  const [leaveType, setLeaveType] = useState<'annual' | 'sick' | 'casual'>('annual');
  const [startDate, setStartDate] = useState('2026-12-21');
  const [endDate, setEndDate] = useState('2026-12-22');
  const [leaveReason, setLeaveReason] = useState('Planned year-end time off.');

  // Ticket form
  const [tCat, setTCat] = useState('vpn_network');
  const [tPrio, setTPrio] = useState('medium');
  const [tTitle, setTTitle] = useState('');
  const [tDesc, setTDesc] = useState('');
  const [ticketDraftKey, setTicketDraftKey] = useState(() => `ui-tkt-${crypto.randomUUID().slice(0, 12)}`);
  const submitLockRef = useRef(false);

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
    <div className="space-y-6">
      <SectionHeader
        eyebrow="Employee Request Center"
        title="Access, Leave & Support Requests"
        description="Submit governed requests directly to the Nexora Policy Backend or hand off to the autonomous TrueForge agent with Shadow preflight and HITL checkpoints."
        actions={
          <div className="flex items-center gap-1 bg-[#0B0F17] p-1 border border-[#1E293B] rounded">
            {(['access', 'leave', 'ticket'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setSubTab(tab)}
                className={`px-3 py-1 text-xs font-medium rounded transition-colors ${
                  subTab === tab
                    ? 'bg-[#161E2E] text-teal-300 border border-[#2B394F]'
                    : 'text-slate-400 hover:text-slate-200'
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
        <div className="px-4 py-2.5 bg-teal-950/50 border border-teal-800 rounded text-xs font-mono text-teal-200">
          {notice}
        </div>
      )}

      {subTab === 'access' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <Panel
            className="lg:col-span-6"
            title="Request Enterprise Resource Access"
            subtitle="POL-IT-ACCESS least-privilege enforcement & Shadow preflight"
          >
            <form onSubmit={submitAccessRequest} className="space-y-3.5 text-sm">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-mono text-slate-400 mb-1">Resource Type</label>
                  <select
                    value={resType}
                    onChange={(e) => {
                      const next = e.target.value as 'repo' | 'slack_channel' | 'dashboard';
                      setResType(next);
                      if (next === 'repo' && repos[0]) setResId(repos[0].slug);
                      if (next === 'slack_channel' && channels[0]) setResId(channels[0].channel_name);
                      if (next === 'dashboard' && dashboards[0]) setResId(dashboards[0].slug);
                    }}
                    className="w-full px-3 py-2 bg-[#0B0F17] border border-[#2B394F] rounded text-slate-100 text-xs"
                  >
                    <option value="repo">Git Repository</option>
                    <option value="slack_channel">Slack Channel</option>
                    <option value="dashboard">Internal Dashboard</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-mono text-slate-400 mb-1">Target Resource</label>
                  <select
                    value={resId}
                    onChange={(e) => setResId(e.target.value)}
                    className="w-full px-3 py-2 bg-[#0B0F17] border border-[#2B394F] rounded text-slate-100 text-xs font-mono"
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
                  <label className="block text-xs font-mono text-slate-400 mb-1">Level</label>
                  <select
                    value={permLevel}
                    onChange={(e) => setPermLevel(e.target.value as 'read' | 'write' | 'admin')}
                    className="w-full px-3 py-2 bg-[#0B0F17] border border-[#2B394F] rounded text-slate-100 text-xs"
                  >
                    <option value="read">read</option>
                    <option value="write">write</option>
                    <option value="admin">admin</option>
                  </select>
                </div>
                <label className="flex items-center gap-2 text-xs text-slate-300 pb-2">
                  <input
                    type="checkbox"
                    checked={isTemp}
                    onChange={(e) => setIsTemp(e.target.checked)}
                    className="rounded border-[#2B394F] bg-[#0B0F17] text-teal-500"
                  />
                  Temporary Access
                </label>
                {isTemp && (
                  <div>
                    <label className="block text-xs font-mono text-slate-400 mb-1">Hours</label>
                    <input
                      type="number"
                      min={1}
                      max={720}
                      value={durationHours}
                      onChange={(e) => setDurationHours(Number(e.target.value))}
                      className="w-full px-3 py-2 bg-[#0B0F17] border border-[#2B394F] rounded text-slate-100 text-xs font-mono"
                    />
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs font-mono text-slate-400 mb-1">Business Justification</label>
                <textarea
                  rows={2}
                  required
                  value={justification}
                  onChange={(e) => setJustification(e.target.value)}
                  className="w-full px-3 py-2 bg-[#0B0F17] border border-[#2B394F] rounded text-slate-100 text-xs"
                />
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  disabled={busyAction}
                  onClick={() => void runShadowAndGuardian()}
                  className="px-3 py-2 text-xs font-medium bg-[#161E2E] hover:bg-[#1E293B] border border-[#2B394F] rounded text-slate-200 flex items-center gap-1.5"
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-teal-400" />
                  Run Shadow + Guardian Preflight
                </button>
                <button
                  type="submit"
                  disabled={busyAction}
                  className="px-3 py-2 text-xs font-semibold bg-teal-600 hover:bg-teal-500 text-slate-950 rounded flex items-center gap-1.5"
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
                  className="px-3 py-2 text-xs font-medium bg-sky-950/60 hover:bg-sky-900/70 border border-sky-800 text-sky-200 rounded flex items-center gap-1.5"
                >
                  <Bot className="w-3.5 h-3.5" />
                  Launch in TrueForge Agent
                </button>
              </div>
            </form>

            {(shadowSim || guardianRev) && (
              <div className="mt-4 pt-4 border-t border-[#1E293B] space-y-2 text-xs">
                {shadowSim && (
                  <div className="p-3 bg-[#0E141F] border border-[#1E293B] rounded space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-slate-300">{shadowSim.simulation_id}</span>
                      <StatusBadge
                        label={`Risk: ${shadowSim.privilege_escalation_risk ?? shadowSim.risk_level ?? 'unknown'} (${shadowSim.risk_score})`}
                      />
                    </div>
                    {shadowSim.policy_violations.length > 0 && (
                      <p className="text-red-300">
                        Violations: {shadowSim.policy_violations.map((v) => v.reason).join('; ')}
                      </p>
                    )}
                    {shadowSim.safer_alternatives.length > 0 && (
                      <p className="text-teal-300 font-mono text-[11px]">
                        Safer alternative: {JSON.stringify(shadowSim.safer_alternatives[0])}
                      </p>
                    )}
                  </div>
                )}
                {guardianRev && (
                  <div className="p-3 bg-[#0E141F] border border-[#1E293B] rounded space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-slate-300">
                        {guardianRev.review_code} · {guardianRev.trueforge_agent_name}
                      </span>
                      <StatusBadge label={guardianRev.recommendation} />
                    </div>
                    <p className="text-slate-400">{guardianRev.reasons.join(' ')}</p>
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
              <p className="text-xs text-slate-400">Loading grants...</p>
            ) : grants.length === 0 ? (
              <EmptyState title="No permission grants" description="No active or historical grants found." />
            ) : (
              <div className="space-y-2 max-h-[430px] overflow-y-auto pr-1">
                {grants.map((g) => (
                  <div
                    key={g.id}
                    className="p-3 bg-[#0E141F] border border-[#1E293B] rounded flex items-start justify-between gap-3"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-mono font-medium text-slate-100">
                          {g.resource_type}:{g.resource_id}
                        </span>
                        <StatusBadge label={g.permission_level} tone="blue" />
                      </div>
                      <p className="text-[11px] text-slate-400 mt-1">{g.justification}</p>
                      <p className="text-[11px] font-mono text-slate-500 mt-1">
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
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <Panel
            className="lg:col-span-5"
            title="Submit Leave Request"
            subtitle="Validated deterministically against POL-HR-LEAVE balances"
          >
            <form onSubmit={submitLeaveForm} className="space-y-3.5 text-xs">
              <div>
                <label className="block font-mono text-slate-400 mb-1">Leave Type</label>
                <select
                  value={leaveType}
                  onChange={(e) => setLeaveType(e.target.value as 'annual' | 'sick' | 'casual')}
                  className="w-full px-3 py-2 bg-[#0B0F17] border border-[#2B394F] rounded text-slate-100"
                >
                  <option value="annual">annual</option>
                  <option value="sick">sick</option>
                  <option value="casual">casual</option>
                </select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-mono text-slate-400 mb-1">Start Date</label>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="w-full px-3 py-2 bg-[#0B0F17] border border-[#2B394F] rounded text-slate-100 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-mono text-slate-400 mb-1">End Date</label>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="w-full px-3 py-2 bg-[#0B0F17] border border-[#2B394F] rounded text-slate-100 font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block font-mono text-slate-400 mb-1">Reason</label>
                <textarea
                  rows={2}
                  required
                  value={leaveReason}
                  onChange={(e) => setLeaveReason(e.target.value)}
                  className="w-full px-3 py-2 bg-[#0B0F17] border border-[#2B394F] rounded text-slate-100"
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  disabled={busyAction}
                  className="px-3 py-2 bg-teal-600 hover:bg-teal-500 text-slate-950 font-semibold rounded flex items-center gap-1.5"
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
                  className="px-3 py-2 bg-sky-950/60 hover:bg-sky-900/70 border border-sky-800 text-sky-200 rounded flex items-center gap-1.5"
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
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
              {balances.map((b) => (
                <div key={b.id} className="p-3 bg-[#0E141F] border border-[#1E293B] rounded">
                  <div className="text-[11px] font-mono uppercase text-slate-400">
                    {b.leave_type} ({b.year})
                  </div>
                  <div className="text-lg font-semibold text-slate-100 tabular-nums mt-1">
                    {b.remaining_days}d left
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono">
                    Used {b.used_days} · Pending {b.pending_days}
                  </div>
                </div>
              ))}
            </div>
            {leaveReqs.length === 0 ? (
              <EmptyState title="No leave requests" description="Submitted leave requests appear here." />
            ) : (
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {leaveReqs.map((lr) => (
                  <div
                    key={lr.id}
                    className="p-2.5 bg-[#0E141F] border border-[#1E293B] rounded flex items-center justify-between text-xs"
                  >
                    <div>
                      <span className="font-mono text-slate-200">
                        {lr.leave_type.toUpperCase()} · {lr.start_date} → {lr.end_date} ({lr.days_requested}d)
                      </span>
                      <p className="text-slate-400 text-[11px]">{lr.reason}</p>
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
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <Panel
            className="lg:col-span-5"
            title="Create IT Helpdesk Ticket"
            subtitle="Idempotency-key protected submission"
          >
            <form onSubmit={submitTicketForm} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-mono text-slate-400 mb-1">Category</label>
                  <select
                    value={tCat}
                    onChange={(e) => setTCat(e.target.value)}
                    className="w-full px-3 py-2 bg-[#0B0F17] border border-[#2B394F] rounded text-slate-100"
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
                  <label className="block font-mono text-slate-400 mb-1">Priority</label>
                  <select
                    value={tPrio}
                    onChange={(e) => setTPrio(e.target.value)}
                    className="w-full px-3 py-2 bg-[#0B0F17] border border-[#2B394F] rounded text-slate-100"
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
                <label className="block font-mono text-slate-400 mb-1">Title</label>
                <input
                  type="text"
                  required
                  minLength={4}
                  value={tTitle}
                  onChange={(e) => setTTitle(e.target.value)}
                  placeholder="Concise summary of issue..."
                  className="w-full px-3 py-2 bg-[#0B0F17] border border-[#2B394F] rounded text-slate-100"
                />
              </div>
              <div>
                <label className="block font-mono text-slate-400 mb-1">Description</label>
                <textarea
                  rows={3}
                  required
                  minLength={5}
                  value={tDesc}
                  onChange={(e) => setTDesc(e.target.value)}
                  placeholder="Include symptoms, error codes, or affected service..."
                  className="w-full px-3 py-2 bg-[#0B0F17] border border-[#2B394F] rounded text-slate-100"
                />
              </div>
              <button
                type="submit"
                disabled={busyAction}
                className="px-3 py-2 bg-teal-600 hover:bg-teal-500 text-slate-950 font-semibold rounded flex items-center gap-1.5"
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
            {tickets.length === 0 ? (
              <EmptyState title="No tickets visible" description="Submitted tickets will appear here." />
            ) : (
              <div className="space-y-2 max-h-80 overflow-y-auto">
                {tickets.map((t) => (
                  <div
                    key={t.id}
                    className="p-3 bg-[#0E141F] border border-[#1E293B] rounded flex items-start justify-between gap-3 text-xs"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-teal-300">{t.ticket_code}</span>
                        <span className="font-medium text-slate-100">{t.title}</span>
                      </div>
                      <p className="text-slate-400 text-[11px] mt-1">{t.description}</p>
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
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
