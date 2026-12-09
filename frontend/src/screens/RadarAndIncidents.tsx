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
    <div className="space-y-6">
      <SectionHeader
        eyebrow="Proactive Operations & Triage"
        title="Problem Radar & Incident Intelligence"
        description="Deterministic detection of expired access, inactive accounts, pending onboarding, and ticket clusters — separated strictly from unverified root-cause hypotheses."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {SCAN_ROLES.has(user.role) && (
              <button
                type="button"
                disabled={busyScan}
                onClick={() => void handleScan()}
                className="inline-flex items-center gap-1.5 rounded bg-accent-teal px-3 py-1.5 text-xs font-semibold text-surface-base disabled:opacity-50 focus-ring"
              >
                <Radar className="h-3.5 w-3.5" />
                {busyScan ? 'Scanning...' : 'Run Problem Radar Scan'}
              </button>
            )}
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
        <div className="rounded border border-accent-teal/40 bg-accent-teal/10 px-4 py-2 text-xs text-accent-teal">
          {feedback}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MetricTile label="Radar Alerts" value={jobs.length} tone={jobs.length > 0 ? 'amber' : 'teal'} icon={<Radar className="h-4 w-4" />} />
        <MetricTile
          label="Degraded / Outage Services"
          value={services.filter((s) => s.status !== 'healthy').length}
          tone={services.some((s) => s.status !== 'healthy') ? 'red' : 'teal'}
          icon={<Activity className="h-4 w-4" />}
        />
        <MetricTile
          label="Active Incidents"
          value={incidents.filter((i) => i.status !== 'resolved').length}
          tone="amber"
          icon={<AlertOctagon className="h-4 w-4" />}
        />
        <MetricTile
          label="Root-Cause Reports"
          value={reports.length}
          tone="blue"
          icon={<GitMerge className="h-4 w-4" />}
        />
      </div>

      {/* Problem Radar */}
      <Panel
        title="Problem Radar Alerts (Zero Auto-Writes)"
        subtitle="Deduplicated alerts by fingerprint; dispatching triggers HITL-gated remediation workflow"
        actions={
          <select
            aria-label="Filter radar severity"
            value={severityFilter}
            onChange={(e) => setSeverityFilter(e.target.value)}
            className="rounded border border-border-default bg-surface-base px-2.5 py-1 text-xs text-text-primary focus-ring"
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
          <div className="space-y-2.5">
            {filteredJobs.map((job) => (
              <div key={job.id} className="rounded border border-border-subtle bg-surface-base/70 p-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-text-primary">{job.job_code}</span>
                      <StatusBadge label={job.severity} tone={statusTone(job.severity)} />
                      <StatusBadge label={job.status} tone={statusTone(job.status)} />
                      <span className="font-mono text-[10px] text-text-muted">
                        seen ×{job.detection_count}
                      </span>
                    </div>
                    <p className="mt-1 text-xs font-medium text-text-primary">{job.title}</p>
                    <p className="mt-0.5 text-xs text-text-secondary">{job.summary}</p>
                    <p className="mt-1 font-mono text-[10px] text-text-muted">
                      category={job.category} • subject={job.subject_type}:{job.subject_id}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {DISPATCH_ROLES.has(user.role) && (
                      <button
                        type="button"
                        disabled={busyDispatch === job.job_code}
                        onClick={() => void handleDispatch(job)}
                        className="inline-flex items-center gap-1 rounded border border-accent-teal/50 bg-accent-teal/10 px-2.5 py-1 text-xs font-medium text-accent-teal hover:bg-accent-teal/20 disabled:opacity-50 focus-ring"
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
                      className="rounded border border-border-default bg-surface-panel px-2.5 py-1 text-xs text-text-secondary hover:text-text-primary focus-ring"
                    >
                      Open in Mission Control
                    </button>
                  </div>
                </div>
                <div className="mt-2">
                  <JsonDisclosure label="Detection Evidence" data={job.evidence} />
                </div>
              </div>
            ))}
          </div>
        )}
      </Panel>

      {/* Service Health + Incident Intelligence */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <Panel
          title="Enterprise Service Health & Incidents"
          subtitle="Live telemetry consumed by Incident Analysis specialist"
          className="xl:col-span-5"
        >
          <div className="space-y-2.5">
            {services.map((svc) => (
              <div
                key={svc.id}
                className="flex items-center justify-between rounded border border-border-subtle bg-surface-base/60 px-3 py-2 text-xs"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-semibold text-text-primary">{svc.service_name}</span>
                    <StatusBadge label={svc.status} tone={statusTone(svc.status)} />
                  </div>
                  <p className="mt-0.5 font-mono text-[10px] text-text-muted">
                    {svc.latency_ms} ms • {svc.uptime_pct}% uptime • {svc.owner_team}
                  </p>
                </div>
                {user.role === 'it_admin' && (
                  <button
                    type="button"
                    onClick={() => void handleToggleServiceDegraded(svc)}
                    className="rounded border border-border-default px-2 py-1 text-[10px] font-medium text-text-secondary hover:border-accent-teal hover:text-text-primary focus-ring"
                  >
                    {svc.status === 'healthy' ? 'Mark Degraded' : 'Restore Healthy'}
                  </button>
                )}
              </div>
            ))}

            {incidents.length > 0 && (
              <div className="mt-3 border-t border-border-subtle pt-3">
                <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-text-muted">
                  Recent Incident Logs
                </p>
                <div className="space-y-1.5">
                  {incidents.slice(0, 6).map((inc) => (
                    <div
                      key={inc.id}
                      className="rounded border border-border-subtle bg-surface-panel px-2.5 py-2 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-semibold text-text-primary">{inc.incident_code}</span>
                        <StatusBadge label={inc.severity} tone={statusTone(inc.severity)} />
                      </div>
                      <p className="mt-1 text-text-secondary">
                        {inc.service_name}: {inc.summary}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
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
                  className="rounded border border-border-default bg-surface-base px-2 py-1 text-xs text-text-primary focus-ring"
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
                  className="rounded bg-accent-teal px-2.5 py-1 text-xs font-semibold text-surface-base disabled:opacity-50 focus-ring"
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
                <span className="font-mono text-xs font-semibold text-text-primary">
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
                <div className="rounded border border-accent-teal/30 bg-surface-base p-2.5">
                  <p className="mb-1.5 flex items-center gap-1 text-[11px] font-semibold text-accent-teal">
                    <ShieldAlert className="h-3.5 w-3.5" />
                    Confirmed Causes ({latestReport.confirmed_causes.length})
                  </p>
                  {latestReport.confirmed_causes.length === 0 ? (
                    <p className="text-[11px] text-text-muted">None verified cleanly.</p>
                  ) : (
                    latestReport.confirmed_causes.map((c, i) => (
                      <div key={i} className="mb-1.5 rounded bg-surface-panel p-2 text-[11px] text-text-primary">
                        {String(c.service ?? c.cause ?? c.summary ?? JSON.stringify(c))}
                      </div>
                    ))
                  )}
                </div>

                <div className="rounded border border-status-amber/30 bg-surface-base p-2.5">
                  <p className="mb-1.5 text-[11px] font-semibold text-status-amber">
                    Ranked Hypotheses ({latestReport.hypotheses.length})
                  </p>
                  {latestReport.hypotheses.length === 0 ? (
                    <p className="text-[11px] text-text-muted">No unconfirmed hypotheses.</p>
                  ) : (
                    latestReport.hypotheses.map((h, i) => (
                      <div key={i} className="mb-1.5 rounded bg-surface-panel p-2 text-[11px] text-text-secondary">
                        {String(h.hypothesis ?? h.summary ?? h.service ?? JSON.stringify(h))}
                      </div>
                    ))
                  )}
                </div>

                <div className="rounded border border-border-default bg-surface-base p-2.5">
                  <p className="mb-1.5 text-[11px] font-semibold text-text-primary">
                    Uncorrelated Tickets ({latestReport.uncorrelated_tickets?.length ?? 0})
                  </p>
                  {!latestReport.uncorrelated_tickets || latestReport.uncorrelated_tickets.length === 0 ? (
                    <p className="text-[11px] text-text-muted">All inspected tickets correlated.</p>
                  ) : (
                    latestReport.uncorrelated_tickets.map((u, i) => (
                      <div key={i} className="mb-1.5 rounded bg-surface-panel p-2 text-[11px] text-text-secondary">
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
