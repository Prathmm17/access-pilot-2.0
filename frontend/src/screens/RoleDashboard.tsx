import {
  Activity,
  AlertOctagon,
  CheckCircle2,
  Cpu,
  FileCheck2,
  KeyRound,
  Radar,
  ShieldAlert,
  Ticket as TicketIcon,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  ErrorBanner,
  MetricTile,
  Panel,
  SectionHeader,
  StatusBadge,
} from '../components/ui';
import { ApiError, api, gatewayApi } from '../lib/api';
import type {
  ApprovalRequest,
  Employee,
  FirewallBridge,
  GatewayCapabilitySummary,
  LeaveBalance,
  PermissionGrant,
  ProofReceipt,
  RadarJob,
  ServiceHealth,
  Ticket,
  WorkflowPlan,
} from '../types/api';

export function RoleDashboard({
  token,
  user,
  onNavigate,
}: {
  token: string;
  user: Employee;
  onNavigate: (tab: string) => void;
}) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [grants, setGrants] = useState<PermissionGrant[]>([]);
  const [balances, setBalances] = useState<LeaveBalance[]>([]);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [approvals, setApprovals] = useState<ApprovalRequest[]>([]);
  const [bridges, setBridges] = useState<FirewallBridge[]>([]);
  const [services, setServices] = useState<ServiceHealth[]>([]);
  const [radarJobs, setRadarJobs] = useState<RadarJob[]>([]);
  const [receipts, setReceipts] = useState<ProofReceipt[]>([]);
  const [plans, setPlans] = useState<WorkflowPlan[]>([]);
  const [caps, setCaps] = useState<GatewayCapabilitySummary | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const canSeeRadar = ['it_admin', 'hr_admin', 'manager', 'auditor'].includes(user.role);
      const [g, b, t, a, br, srv, pr, pl, rj, gCaps] = await Promise.all([
        api.listPermissions(token),
        api.listLeaveBalances(token),
        api.listTickets(token),
        api.listApprovals(token),
        api.listBridges(token),
        api.listServiceHealth(token),
        api.listProofReceipts(token),
        api.listWorkflowPlans(token),
        canSeeRadar ? api.listRadarJobs(token).catch(() => []) : Promise.resolve([]),
        gatewayApi.getCapabilities(token).then((r) => r.data).catch(() => null),
      ]);
      setGrants(g);
      setBalances(b);
      setTickets(t);
      setApprovals(a);
      setBridges(br);
      setServices(srv);
      setReceipts(pr);
      setPlans(pl);
      setRadarJobs(rj);
      setCaps(gCaps);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load dashboard telemetry.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [token, user.id]);

  const activeGrants = grants.filter((g) => g.status === 'active').length;
  const openTickets = tickets.filter((t) => ['open', 'in_progress', 'pending_approval'].includes(t.status)).length;
  const pendingBridges = bridges.filter((b) => b.status === 'pending').length;
  const pendingDomainApprovals = approvals.filter((a) => a.status === 'pending').length;
  const degradedServices = services.filter((s) => s.status !== 'healthy');
  const verifiedReceipts = receipts.filter((r) => r.verification_result === 'verified').length;
  const mismatchReceipts = receipts.filter((r) => r.verification_result === 'mismatch').length;
  const annualRemaining = balances.find((b) => b.leave_type === 'annual')?.remaining_days ?? 0;

  return (
    <div className="space-y-6">
      <SectionHeader
        eyebrow={`${user.role.replace('_', ' ')} Workspace · ${user.employee_code}`}
        title={`Welcome back, ${user.full_name}`}
        description={`${user.title} · ${user.location}. All metrics below reflect live database records and runtime capability telemetry scoped to your authorization role.`}
        actions={
          <button
            type="button"
            onClick={() => void load()}
            className="px-3 py-1.5 text-xs font-mono bg-[#161E2E] hover:bg-[#1E293B] border border-[#2B394F] rounded text-slate-200"
          >
            {loading ? 'Refreshing...' : 'Refresh Telemetry'}
          </button>
        }
      />

      {error && <ErrorBanner message={error} onRetry={() => void load()} />}

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <MetricTile
          label="Active Permissions"
          value={activeGrants}
          hint={`${grants.length} total scoped grant records`}
          tone="teal"
          icon={<KeyRound className="w-4 h-4 text-teal-400" />}
        />
        <MetricTile
          label="Open Support Tickets"
          value={openTickets}
          hint={`${tickets.length} visible tickets (${annualRemaining}d annual PTO left)`}
          tone={openTickets > 5 ? 'amber' : 'neutral'}
          icon={<TicketIcon className="w-4 h-4 text-slate-400" />}
        />
        <MetricTile
          label="HITL Pending Queue"
          value={pendingBridges + pendingDomainApprovals}
          hint={`${pendingBridges} TrueForge bridges · ${pendingDomainApprovals} domain approvals`}
          tone={pendingBridges > 0 ? 'amber' : 'teal'}
          icon={<ShieldAlert className="w-4 h-4 text-amber-400" />}
        />
        <MetricTile
          label="Infrastructure Health"
          value={`${services.length - degradedServices.length}/${services.length} Healthy`}
          hint={
            degradedServices.length > 0
              ? `Degraded: ${degradedServices.map((s) => s.service_name).join(', ')}`
              : 'All monitored services operational'
          }
          tone={degradedServices.length > 0 ? 'red' : 'teal'}
          icon={<Activity className="w-4 h-4 text-teal-400" />}
        />
      </div>

      {/* Role-Specific Operational Focus */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <Panel
          className="lg:col-span-7"
          title="Role Dispatch & Workflow Activity"
          subtitle="Recent multi-agent execution plans authorized for your account"
          actions={
            <button
              type="button"
              onClick={() => onNavigate('mission')}
              className="px-2.5 py-1 text-xs font-medium bg-teal-600 hover:bg-teal-500 text-slate-950 rounded"
            >
              Open Live Mission Control
            </button>
          }
        >
          {plans.length === 0 ? (
            <p className="text-xs text-slate-400">
              No persisted execution plans yet. Start a request in the Employee Request Center or Live Mission Control.
            </p>
          ) : (
            <div className="divide-y divide-[#1E293B]">
              {plans.slice(0, 6).map((plan) => (
                <div key={plan.plan_code} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono text-teal-300">{plan.plan_code}</span>
                      <StatusBadge label={plan.workflow_state || plan.status} />
                    </div>
                    <p className="text-xs text-slate-300 truncate mt-0.5">{plan.goal}</p>
                    <p className="text-[11px] font-mono text-slate-500 mt-0.5">
                      Steps {plan.current_step}/{plan.total_steps} · Specialists:{' '}
                      {plan.specialists_used.length > 0 ? plan.specialists_used.join(', ') : 'orchestrator-only'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('graph')}
                    className="shrink-0 px-2.5 py-1 text-xs font-mono bg-[#161E2E] hover:bg-[#1E293B] border border-[#2B394F] rounded text-slate-300"
                  >
                    Inspect Graph
                  </button>
                </div>
              ))}
            </div>
          )}
        </Panel>

        <Panel
          className="lg:col-span-5"
          title="TrueForge Harness Capability Telemetry"
          subtitle="Live capability status reported by server-side Gateway (/api/gateway/capabilities)"
        >
          {!caps ? (
            <p className="text-xs text-amber-300">
              TrueForge Gateway unreachable or offline. Start AccessPilot Gateway and runtime services for live telemetry.
            </p>
          ) : (
            <div className="space-y-2.5 text-xs">
              <div className="flex items-center justify-between py-1 border-b border-[#1E293B]">
                <span className="text-slate-400 flex items-center gap-1.5">
                  <Cpu className="w-3.5 h-3.5 text-teal-400" /> Deferred MCP Discovery
                </span>
                <span className="font-mono text-slate-200">
                  {caps.context_engineering.preloaded_tools_count}/{caps.context_engineering.total_enabled_tools_count} preloaded
                </span>
              </div>
              <div className="flex items-center justify-between py-1 border-b border-[#1E293B]">
                <span className="text-slate-400">Context Compaction</span>
                <StatusBadge
                  label={`${caps.context_engineering.compaction_trigger_tokens} tok`}
                  tone={caps.context_engineering.compaction_enabled ? 'teal' : 'neutral'}
                />
              </div>
              <div className="flex items-center justify-between py-1 border-b border-[#1E293B]">
                <span className="text-slate-400">Native Memory (Zep)</span>
                <StatusBadge label={caps.memory_provider.status} />
              </div>
              <div className="flex items-center justify-between py-1 border-b border-[#1E293B]">
                <span className="text-slate-400">Sandbox Execution</span>
                <StatusBadge label={caps.sandbox_provider.status} />
              </div>
              <div className="flex items-center justify-between py-1">
                <span className="text-slate-400">Sandbox Skill Mounting</span>
                <StatusBadge label={caps.skills.enabled ? 'ACTIVE' : 'BLOCKED'} />
              </div>
            </div>
          )}
        </Panel>
      </div>

      {/* Verification & Radar Quick Row */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Panel title="Proof of Work Verification" subtitle="Independent DB receipt checks">
          <div className="flex items-center justify-between">
            <div className="space-y-1 text-xs">
              <div className="flex items-center gap-2 text-teal-300 font-mono">
                <CheckCircle2 className="w-4 h-4" />
                <span>{verifiedReceipts} Verified Receipts</span>
              </div>
              <div className="flex items-center gap-2 text-red-300 font-mono">
                <AlertOctagon className="w-4 h-4" />
                <span>{mismatchReceipts} Mismatches Blocked</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('timemachine')}
              className="px-2.5 py-1 text-xs bg-[#161E2E] hover:bg-[#1E293B] border border-[#2B394F] rounded text-slate-200 flex items-center gap-1"
            >
              <FileCheck2 className="w-3.5 h-3.5" /> Receipts
            </button>
          </div>
        </Panel>

        <Panel title="Problem Radar Queue" subtitle="Proactive risk scanner findings">
          <div className="flex items-center justify-between">
            <div className="text-xs text-slate-300 font-mono">
              {['it_admin', 'hr_admin', 'manager', 'auditor'].includes(user.role)
                ? `${radarJobs.filter((j) => j.status === 'open').length} open alerts (${radarJobs.length} total)`
                : 'Restricted to Manager / Admin / Auditor'}
            </div>
            {['it_admin', 'hr_admin', 'manager', 'auditor'].includes(user.role) && (
              <button
                type="button"
                onClick={() => onNavigate('radar')}
                className="px-2.5 py-1 text-xs bg-[#161E2E] hover:bg-[#1E293B] border border-[#2B394F] rounded text-slate-200 flex items-center gap-1"
              >
                <Radar className="w-3.5 h-3.5 text-amber-400" /> Radar
              </button>
            )}
          </div>
        </Panel>

        <Panel title="Quick Role Actions" subtitle={`Tailored for ${user.role}`}>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onNavigate('requests')}
              className="px-2.5 py-1.5 text-xs bg-[#161E2E] hover:bg-[#1E293B] border border-[#2B394F] rounded text-slate-200"
            >
              Submit Request
            </button>
            {['manager', 'hr_admin', 'it_admin'].includes(user.role) && (
              <button
                type="button"
                onClick={() => onNavigate('approvals')}
                className="px-2.5 py-1.5 text-xs bg-amber-950/60 hover:bg-amber-900/70 border border-amber-800 rounded text-amber-200"
              >
                Review Approvals ({pendingBridges + pendingDomainApprovals})
              </button>
            )}
            {['it_admin', 'hr_admin', 'auditor'].includes(user.role) && (
              <button
                type="button"
                onClick={() => onNavigate('audit')}
                className="px-2.5 py-1.5 text-xs bg-[#161E2E] hover:bg-[#1E293B] border border-[#2B394F] rounded text-slate-200"
              >
                Audit Dashboard
              </button>
            )}
          </div>
        </Panel>
      </div>
    </div>
  );
}
