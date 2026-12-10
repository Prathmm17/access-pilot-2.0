import {
  Activity,
  AlertOctagon,
  CheckCircle2,
  Cpu,
  FileCheck2,
  KeyRound,
  Radar,
  RefreshCw,
  ShieldAlert,
  Ticket as TicketIcon,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  ErrorBanner,
  MetricTile,
  Panel,
  SectionHeader,
  SkeletonList,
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
    <div className="space-y-5">
      <SectionHeader
        eyebrow={`${user.role.replace('_', ' ')} Workspace · ${user.employee_code}`}
        title={`Welcome back, ${user.full_name}`}
        description={`${user.title} · ${user.location}. Live database records and TrueForge capability telemetry scoped cleanly to your role.`}
        actions={
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E3DCEF] bg-white px-3 py-1.5 text-xs font-semibold text-[#181826] transition-colors hover:border-[#7C3AED]/45 focus-ring"
          >
            <RefreshCw className={`h-3.5 w-3.5 text-[#7C3AED] ${loading ? 'animate-spin' : ''}`} />
            {loading ? 'Refreshing...' : 'Refresh Telemetry'}
          </button>
        }
      />

      {error && <ErrorBanner message={error} onRetry={() => void load()} />}

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        <MetricTile
          label="Active Permissions"
          value={activeGrants}
          hint={`${grants.length} total scoped grant records`}
          tone="teal"
          icon={<KeyRound className="w-3.5 h-3.5" />}
        />
        <MetricTile
          label="Open Support Tickets"
          value={openTickets}
          hint={`${tickets.length} visible tickets (${annualRemaining}d annual PTO left)`}
          tone={openTickets > 5 ? 'amber' : 'neutral'}
          icon={<TicketIcon className="w-3.5 h-3.5" />}
        />
        <MetricTile
          label="HITL Pending Queue"
          value={pendingBridges + pendingDomainApprovals}
          hint={`${pendingBridges} TrueForge bridges · ${pendingDomainApprovals} domain approvals`}
          tone={pendingBridges > 0 ? 'amber' : 'teal'}
          icon={<ShieldAlert className="w-3.5 h-3.5" />}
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
          icon={<Activity className="w-3.5 h-3.5" />}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <Panel
          className="lg:col-span-7"
          title="Role Dispatch & Workflow Activity"
          subtitle="Recent multi-agent execution plans authorized for your account"
          actions={
            <button
              type="button"
              onClick={() => onNavigate('mission')}
              className="rounded-xl bg-gradient-to-r from-[#7C3AED] to-[#9333EA] px-3 py-1.5 text-xs font-semibold text-white transition-opacity hover:opacity-95 focus-ring"
            >
              Open Live Mission Control
            </button>
          }
        >
          {loading ? (
            <SkeletonList rows={4} />
          ) : plans.length === 0 ? (
            <p className="text-xs text-[#68667A]">
              No persisted execution plans yet. Start a request in Request Center or Mission Control.
            </p>
          ) : (
            <div className="divide-y divide-[#EDE8F6]">
              {plans.slice(0, 6).map((plan) => (
                <div key={plan.plan_code} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono font-semibold text-[#6D28D9]">{plan.plan_code}</span>
                      <StatusBadge label={plan.workflow_state || plan.status} />
                    </div>
                    <p className="text-xs font-medium text-[#181826] truncate mt-0.5">{plan.goal}</p>
                    <p className="text-[11px] font-mono text-[#7E7B94] mt-0.5">
                      Steps {plan.current_step}/{plan.total_steps} · Specialists:{' '}
                      {plan.specialists_used.length > 0 ? plan.specialists_used.join(', ') : 'orchestrator-only'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('graph')}
                    className="shrink-0 rounded-xl border border-[#E3DCEF] bg-[#FAF8FE] px-2.5 py-1 text-[11px] font-mono font-medium text-[#181826] hover:border-[#7C3AED] focus-ring"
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
          subtitle="Live capability status reported by server-side Gateway"
        >
          {!caps ? (
            <p className="text-xs text-amber-700 font-medium">
              TrueForge Gateway unreachable or offline. Start Gateway and TrueForge runtime for live telemetry.
            </p>
          ) : (
            <div className="divide-y divide-[#EDE8F6] text-xs">
              <div className="flex items-center justify-between py-2.5">
                <span className="text-[#5E5B72] flex items-center gap-1.5">
                  <Cpu className="w-3.5 h-3.5 text-[#7C3AED]" /> Deferred MCP Discovery
                </span>
                <span className="font-mono font-semibold text-[#181826]">
                  {caps.context_engineering.preloaded_tools_count}/{caps.context_engineering.total_enabled_tools_count} preloaded
                </span>
              </div>
              <div className="flex items-center justify-between py-2.5">
                <span className="text-[#5E5B72]">Context Compaction</span>
                <StatusBadge
                  label={`${caps.context_engineering.compaction_trigger_tokens} tok`}
                  tone={caps.context_engineering.compaction_enabled ? 'teal' : 'neutral'}
                />
              </div>
              <div className="flex items-center justify-between py-2.5">
                <span className="text-[#5E5B72]">Native Memory (Zep)</span>
                <StatusBadge label={caps.memory_provider.status} />
              </div>
              <div className="flex items-center justify-between py-2.5">
                <span className="text-[#5E5B72]">Sandbox Execution</span>
                <StatusBadge label={caps.sandbox_provider.status} />
              </div>
              <div className="flex items-center justify-between py-2.5">
                <span className="text-[#5E5B72]">Sandbox Skill Mounting</span>
                <StatusBadge label={caps.skills.enabled ? 'ACTIVE' : 'BLOCKED'} />
              </div>
            </div>
          )}
        </Panel>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Panel title="Proof of Work Verification" subtitle="Independent DB receipt checks">
          <div className="flex items-center justify-between">
            <div className="space-y-1.5 text-xs">
              <div className="flex items-center gap-2 text-emerald-700 font-mono font-semibold">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                <span>{verifiedReceipts} Verified Receipts</span>
              </div>
              <div className="flex items-center gap-2 text-rose-700 font-mono font-semibold">
                <AlertOctagon className="w-4 h-4 text-rose-600" />
                <span>{mismatchReceipts} Mismatches Blocked</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('timemachine')}
              className="inline-flex items-center gap-1 rounded-xl border border-[#E3DCEF] bg-[#FAF8FE] px-3 py-1.5 text-xs font-medium text-[#181826] hover:border-[#7C3AED] focus-ring"
            >
              <FileCheck2 className="w-3.5 h-3.5 text-[#7C3AED]" /> Receipts
            </button>
          </div>
        </Panel>

        <Panel title="Problem Radar Queue" subtitle="Proactive risk scanner findings">
          <div className="flex items-center justify-between gap-2">
            <div className="text-xs text-[#5E5B72] font-mono">
              {['it_admin', 'hr_admin', 'manager', 'auditor'].includes(user.role)
                ? `${radarJobs.filter((j) => j.status === 'open').length} open alerts (${radarJobs.length} total)`
                : 'Restricted to Manager / Admin / Auditor'}
            </div>
            {['it_admin', 'hr_admin', 'manager', 'auditor'].includes(user.role) && (
              <button
                type="button"
                onClick={() => onNavigate('radar')}
                className="inline-flex items-center gap-1 rounded-xl border border-[#E3DCEF] bg-[#FAF8FE] px-3 py-1.5 text-xs font-medium text-[#181826] hover:border-[#7C3AED] focus-ring"
              >
                <Radar className="w-3.5 h-3.5 text-amber-600" /> Radar
              </button>
            )}
          </div>
        </Panel>

        <Panel title="Quick Role Actions" subtitle={`Tailored for ${user.role}`}>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onNavigate('requests')}
              className="rounded-xl border border-[#E3DCEF] bg-[#FAF8FE] px-3 py-1.5 text-xs font-medium text-[#181826] hover:border-[#7C3AED] focus-ring"
            >
              Submit Request
            </button>
            {['manager', 'hr_admin', 'it_admin'].includes(user.role) && (
              <button
                type="button"
                onClick={() => onNavigate('approvals')}
                className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 hover:bg-amber-100 focus-ring"
              >
                Review Approvals ({pendingBridges + pendingDomainApprovals})
              </button>
            )}
            {['it_admin', 'hr_admin', 'auditor'].includes(user.role) && (
              <button
                type="button"
                onClick={() => onNavigate('audit')}
                className="rounded-xl border border-[#E3DCEF] bg-[#FAF8FE] px-3 py-1.5 text-xs font-medium text-[#181826] hover:border-[#7C3AED] focus-ring"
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
