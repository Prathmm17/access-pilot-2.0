import React, { useEffect, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  GitMerge,
  Radar,
  RefreshCw,
  Send,
  ShieldAlert,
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
import type { Employee, IncidentLog, RadarJob, RootCauseReport, ServiceHealth } from '../types/api';

interface RadarAndIncidentsProps {
  token: string;
  user: Employee;
  onOpenMissionControlWithPrompt: (prompt: string) => void;
}

const SCAN_ROLES = new Set(['it_admin', 'hr_admin', 'manager', 'auditor']);
const DISPATCH_ROLES = new Set(['it_admin', 'hr_admin']);

export const RadarAndIncidents: React.FC<RadarAndIncidentsProps> = ({
  token,
  user,
  onOpenMissionControlWithPrompt,
}) => {
  const [jobs, setJobs] = useState<RadarJob[]>([]);
  const [services, setServices] = useState<ServiceHealth[]>([]);
  const [incidents, setIncidents] = useState<IncidentLog[]>([]);
  const [reports, setReports] = useState<RootCauseReport[]>([]);
  const [latestReport, setLatestReport] = useState<RootCauseReport | null>(null);
  const [severityFilter, setSeverityFilter] = useState('all');
  const [focusService, setFocusService] = useState('');
  const [busyScan, setBusyScan] = useState(false);
  const [busyRca, setBusyRca] = useState(false);
  const [busyDispatch, setBusyDispatch] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadAll = async () => {
    setError(null);
    try {
      const [radarRows, svcRows, incRows, rcaRows] = await Promise.all([
        api.listRadarJobs(token),
        api.listServiceHealth(token),
        api.listIncidents(token),
        api.listRootCauseReports(token),
      ]);
      setJobs(radarRows);
      setServices(svcRows);
      setIncidents(incRows);
      setReports(rcaRows);
      if (!latestReport && rcaRows.length > 0) setLatestReport(rcaRows[0]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to fetch Problem Radar or incident telemetry.');
    }
  };

  useEffect(() => {
    void loadAll();
  }, [token]);

  const handleScan = async () => {
    setBusyScan(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await api.runRadarScan(token);
      setFeedback(
        `Problem Radar scan complete — scanned ${String(res.total_alerts ?? res.created ?? 'live')} telemetry signals with deterministic deduplication.`,
      );
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Radar scan denied or failed.');
    } finally {
      setBusyScan(false);
    }
  };

  const handleDispatch = async (job: RadarJob) => {
    setBusyDispatch(job.job_code);
    setError(null);
    setFeedback(null);
    try {
      const res = await gatewayApi.dispatchRadarJob(token, job.job_code);
      setFeedback(
        `Dispatched ${job.job_code} to TrueForge session ${res.data.trueforge_session_id}. HITL approval remains mandatory before writes.`,
      );
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to dispatch Radar job to TrueForge.');
    } finally {
      setBusyDispatch(null);
    }
  };

  const handleAnalyzeRootCause = async () => {
    setBusyRca(true);
    setError(null);
    try {
      const report = await api.analyzeRootCause(token, focusService || undefined);
      setLatestReport(report);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Root-cause analysis failed.');
    } finally {
      setBusyRca(false);
    }
  };

  const handleToggleServiceDegraded = async (svc: ServiceHealth) => {
    const nextStatus = svc.status === 'healthy' ? 'degraded' : 'healthy';
    setError(null);
    try {
      await api.updateServiceHealth(token, svc.service_name, {
        status: nextStatus,
        latency_ms: nextStatus === 'degraded' ? 1450 : 42,
        expected_version: svc.version,
      });
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Service health update failed.');
    }
  };

  const filteredJobs = jobs.filter((j) => (severityFilter === 'all' ? true : j.severity === severityFilter));

  return (
    <div className="space-y-5">
      <SectionHeader
        eyebrow="Proactive Operations & Triage"
        title="Problem Radar & Incident Intelligence"
        description="Deterministic detection of expired access, inactive accounts, pending onboarding, and ticket clusters — separated strictly from unverified hypotheses."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {SCAN_ROLES.has(user.role) && (
              <button
                type="button"
                disabled={busyScan}
                onClick={() => void handleScan()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-[#7C3AED] to-[#9333EA] px-3.5 py-1.5 text-xs font-semibold text-white transition-opacity hover:opacity-95 disabled:opacity-50 focus-ring"
              >
                <Radar className="h-3.5 w-3.5" />
                {busyScan ? 'Scanning...' : 'Run Problem Radar Scan'}
              </button>
            )}
            <button
              type="button"
              onClick={() => void loadAll()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E3DCEF] bg-white px-3 py-1.5 text-xs font-medium text-[#5E5B72] hover:text-[#181826] focus-ring"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </button>
          </div>
        }
      />

      {error && <ErrorBanner message={error} onRetry={() => void loadAll()} />}
      {feedback && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-mono font-medium text-emerald-800">
          {feedback}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        <MetricTile label="Radar Alerts" value={jobs.length} tone={jobs.length > 0 ? 'amber' : 'teal'} icon={<Radar className="h-3.5 w-3.5" />} />
        <MetricTile
          label="Degraded / Outage Services"
          value={services.filter((s) => s.status !== 'healthy').length}
          tone={services.some((s) => s.status !== 'healthy') ? 'red' : 'teal'}
          icon={<Activity className="h-3.5 w-3.5" />}
        />
        <MetricTile
          label="Active Incidents"
          value={incidents.filter((i) => i.status !== 'resolved').length}
          tone="amber"
          icon={<AlertOctagon className="h-3.5 w-3.5" />}
        />
        <MetricTile
          label="Root-Cause Reports"
          value={reports.length}
          tone="blue"
          icon={<GitMerge className="h-3.5 w-3.5" />}
        />
      </div>

      <Panel
        title="Problem Radar Alerts (Zero Auto-Writes)"
        subtitle="Deduplicated alerts by fingerprint; dispatching triggers HITL-gated remediation workflow"
        actions={
          <select
            aria-label="Filter radar severity"
            value={severityFilter}
            onChange={(e) => setSeverityFilter(e.target.value)}
            className="rounded-xl border border-[#DDD3FA] bg-white px-2.5 py-1 text-xs font-medium text-[#181826] focus:border-[#7C3AED] focus:outline-none"
          >
            <option value="all">All Severities</option>
            <option value="critical">Critical</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
        }
      >
        {filteredJobs.length === 0 ? (
          <EmptyState
            title="No Problem Radar alerts"
            description="Run a Problem Radar Scan to check expired grants, inactive users, upcoming onboarding, and ticket clusters."
          />
        ) : (
          <div className="divide-y divide-[#EDE8F6]">
            {filteredJobs.map((job) => (
              <div key={job.id} className="py-3.5 first:pt-0 last:pb-0 space-y-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-[#181826]">{job.job_code}</span>
                      <StatusBadge label={job.severity} tone={statusTone(job.severity)} />
                      <StatusBadge label={job.status} tone={statusTone(job.status)} />
                      <span className="font-mono text-[10px] text-[#7E7B94]">
                        seen ×{job.detection_count}
                      </span>
                    </div>
                    <p className="mt-1 text-xs font-semibold text-[#181826]">{job.title}</p>
                    <p className="mt-0.5 text-xs text-[#5E5B72]">{job.summary}</p>
                    <p className="mt-0.5 font-mono text-[10px] text-[#7E7B94]">
                      category={job.category} • subject={job.subject_type}:{job.subject_id}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {DISPATCH_ROLES.has(user.role) && (
                      <button
                        type="button"
                        disabled={busyDispatch === job.job_code}
                        onClick={() => void handleDispatch(job)}
                        className="inline-flex items-center gap-1 rounded-xl border border-[#DDD3FA] bg-[#F2ECFE] px-3 py-1 text-xs font-semibold text-[#6D28D9] hover:bg-[#E9DFFE] disabled:opacity-50 focus-ring"
                      >
                        <Send className="h-3 w-3" />
                        Dispatch to TrueForge
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        onOpenMissionControlWithPrompt(
                          `Investigate Radar alert ${job.job_code} (${job.title}) for ${job.subject_type} ${job.subject_id}, verify live policy, and propose a safe HITL plan.`,
                        )
                      }
                      className="rounded-xl border border-[#E3DCEF] bg-[#FAF8FE] px-3 py-1 text-xs font-medium text-[#181826] hover:border-[#7C3AED] focus-ring"
                    >
                      Open in Mission Control
                    </button>
                  </div>
                </div>
                <JsonDisclosure label="Detection Evidence" data={job.evidence} />
              </div>
            ))}
          </div>
        )}
      </Panel>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <Panel
          title="Enterprise Service Health & Incidents"
          subtitle="Live telemetry consumed by Incident Analysis specialist"
          className="xl:col-span-5"
        >
          <div className="divide-y divide-[#EDE8F6]">
            {services.map((svc) => (
              <div key={svc.id} className="flex items-center justify-between py-2.5 first:pt-0 text-xs">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-semibold text-[#181826]">{svc.service_name}</span>
                    <StatusBadge label={svc.status} tone={statusTone(svc.status)} />
                  </div>
                  <p className="mt-0.5 font-mono text-[10px] text-[#7E7B94]">
                    {svc.latency_ms} ms • {svc.uptime_pct}% uptime • {svc.owner_team}
                  </p>
                </div>
                {user.role === 'it_admin' && (
                  <button
                    type="button"
                    onClick={() => void handleToggleServiceDegraded(svc)}
                    className="rounded-lg border border-[#E3DCEF] bg-[#FAF8FE] px-2.5 py-1 text-[10px] font-semibold text-[#5E5B72] hover:border-[#7C3AED] hover:text-[#181826] focus-ring"
                  >
                    {svc.status === 'healthy' ? 'Mark Degraded' : 'Restore Healthy'}
                  </button>
                )}
              </div>
            ))}
          </div>

          {incidents.length > 0 && (
            <div className="mt-3 border-t border-[#EDE8F6] pt-3">
              <p className="mb-2 text-[10px] font-bold uppercase tracking-wider text-[#7E7B94]">
                Recent Incident Logs
              </p>
              <div className="divide-y divide-[#EDE8F6]">
                {incidents.slice(0, 6).map((inc) => (
                  <div key={inc.id} className="py-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-semibold text-[#181826]">{inc.incident_code}</span>
                      <StatusBadge label={inc.severity} tone={statusTone(inc.severity)} />
                    </div>
                    <p className="mt-0.5 text-[#5E5B72]">
                      {inc.service_name}: {inc.summary}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </Panel>

        <Panel
          title="RootCause Intelligence (POL-IT-INCIDENT)"
          subtitle="Explicit separation between Confirmed Causes, Ranked Hypotheses, and Uncorrelated Tickets"
          className="xl:col-span-7"
          actions={
            SCAN_ROLES.has(user.role) ? (
              <div className="flex items-center gap-2">
                <select
                  aria-label="Focus service for root-cause analysis"
                  value={focusService}
                  onChange={(e) => setFocusService(e.target.value)}
                  className="rounded-xl border border-[#DDD3FA] bg-white px-2.5 py-1 text-xs text-[#181826] focus:border-[#7C3AED] focus:outline-none"
                >
                  <option value="">All Services</option>
                  {services.map((s) => (
                    <option key={s.id} value={s.service_name}>
                      {s.service_name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={busyRca}
                  onClick={() => void handleAnalyzeRootCause()}
                  className="rounded-xl bg-gradient-to-r from-[#7C3AED] to-[#9333EA] px-3 py-1 text-xs font-semibold text-white disabled:opacity-50 focus-ring"
                >
                  {busyRca ? 'Analyzing...' : 'Run Correlation'}
                </button>
              </div>
            ) : undefined
          }
        >
          {!latestReport ? (
            <EmptyState
              title="No RootCause analysis report"
              description="Run Correlation to cluster related tickets and inspect confirmed vs unverified incident links."
            />
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-xs font-bold text-[#181826]">
                  {latestReport.analysis_code}
                </span>
                <div className="flex items-center gap-2">
                  <StatusBadge label="NO AUTO-CLOSE / MERGE" tone="amber" />
                  <StatusBadge
                    label={`${latestReport.open_ticket_count ?? 0} Open Tickets`}
                    tone="blue"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3">
                  <p className="mb-1.5 flex items-center gap-1 text-[11px] font-bold text-emerald-800">
                    <ShieldAlert className="h-3.5 w-3.5 text-emerald-600" />
                    Confirmed Causes ({latestReport.confirmed_causes.length})
                  </p>
                  {latestReport.confirmed_causes.length === 0 ? (
                    <p className="text-[11px] text-[#7E7B94]">None verified cleanly.</p>
                  ) : (
                    latestReport.confirmed_causes.map((c, i) => (
                      <div key={i} className="mb-1.5 break-words overflow-hidden rounded-lg bg-white border border-emerald-100 p-2 text-[11px] text-[#181826]">
                        {String(c.service ?? c.cause ?? c.summary ?? JSON.stringify(c))}
                      </div>
                    ))
                  )}
                </div>

                <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-3 min-w-0">
                  <p className="mb-1.5 text-[11px] font-bold text-amber-800">
                    Ranked Hypotheses ({latestReport.hypotheses.length})
                  </p>
                  {latestReport.hypotheses.length === 0 ? (
                    <p className="text-[11px] text-[#7E7B94]">No unconfirmed hypotheses.</p>
                  ) : (
                    latestReport.hypotheses.map((h, i) => (
                      <div key={i} className="mb-1.5 break-words overflow-hidden rounded-lg bg-white border border-amber-100 p-2 text-[11px] text-[#5E5B72]">
                        {String(h.hypothesis ?? h.summary ?? h.service ?? JSON.stringify(h))}
                      </div>
                    ))
                  )}
                </div>

                <div className="rounded-xl border border-[#E3DCEF] bg-[#FAF8FE] p-3 min-w-0">
                  <p className="mb-1.5 text-[11px] font-bold text-[#181826]">
                    Uncorrelated Tickets ({latestReport.uncorrelated_tickets?.length ?? 0})
                  </p>
                  {!latestReport.uncorrelated_tickets || latestReport.uncorrelated_tickets.length === 0 ? (
                    <p className="text-[11px] text-[#7E7B94]">All inspected tickets correlated.</p>
                  ) : (
                    latestReport.uncorrelated_tickets.map((u, i) => (
                      <div key={i} className="mb-1.5 break-words overflow-hidden rounded-lg bg-white border border-[#EDE8F6] p-2 text-[11px] text-[#5E5B72]">
                        {String(u.ticket_code ?? u.title ?? JSON.stringify(u))}
                      </div>
                    ))
                  )}
                </div>
              </div>

              <JsonDisclosure label="Full Root-Cause Report & Remediation Plan" data={latestReport} />
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
};
