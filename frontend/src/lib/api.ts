import type {
  ActionJournal,
  ApprovalRequest,
  AuditEvent,
  Employee,
  EnvironmentInfo,
  FirewallBridge,
  GatewayCapabilitySummary,
  GatewaySession,
  GatewayStreamEvent,
  GuardianReview,
  IncidentLog,
  InternalDashboard,
  LatestEvaluationResponse,
  LeaveBalance,
  LeaveRequest,
  LoginResponse,
  PermissionGrant,
  PolicyDocument,
  ProofReceipt,
  RadarJob,
  RepoWorkspace,
  RollbackProposal,
  RootCauseReport,
  ServiceHealth,
  ShadowSimulation,
  SlackChannel,
  Ticket,
  TicketHistory,
  WorkflowPlan,
} from '../types/api';

function resolveDefaultServiceBase(localFallback: string): string {
  if (
    typeof window !== 'undefined' &&
    window.location.hostname !== '127.0.0.1' &&
    window.location.hostname !== 'localhost' &&
    !window.location.hostname.endsWith('.github.io')
  ) {
    return '';
  }
  return localFallback;
}

const BACKEND_BASE = (
  import.meta.env.VITE_API_BASE_URL ?? resolveDefaultServiceBase('http://127.0.0.1:8000')
).replace(/\/+$/, '');

const GATEWAY_BASE = (
  import.meta.env.VITE_GATEWAY_BASE_URL ?? resolveDefaultServiceBase('http://127.0.0.1:8080')
).replace(/\/+$/, '');

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
  }
}

async function requestJson<T>(
  baseUrl: string,
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    token?: string | null;
    body?: unknown;
    extraHeaders?: Record<string, string>;
  } = {},
): Promise<T> {
  const headers: Record<string, string> = {
    ...(options.extraHeaders ?? {}),
  };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  let res: Response;
  try {
    res = await fetch(`${baseUrl}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    throw new ApiError(503, `Service unreachable at ${baseUrl}`);
  }

  let parsed: unknown;
  try {
    parsed = await res.json();
  } catch {
    parsed = null;
  }

  if (!res.ok) {
    const obj = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
    const errObj =
      obj && 'error' in obj && typeof obj.error === 'object' && obj.error
        ? (obj.error as Record<string, unknown>)
        : null;
    const detail =
      (obj && typeof obj.detail === 'string' && obj.detail) ||
      (errObj && typeof errObj.message === 'string' && errObj.message) ||
      `Request failed (${res.status})`;
    throw new ApiError(res.status, detail, parsed);
  }

  return parsed as T;
}

// --- Backend API ---
export const api = {
  getEnvironment: () => requestJson<EnvironmentInfo>(BACKEND_BASE, '/api/v1/auth/environment'),

  login: (email: string, password: string) =>
    requestJson<LoginResponse>(BACKEND_BASE, '/api/v1/auth/login', {
      method: 'POST',
      body: { email, password },
    }),

  me: (token: string) => requestJson<Employee>(BACKEND_BASE, '/api/v1/auth/me', { token }),

  listEmployees: (token: string, limit = 50) =>
    requestJson<Employee[]>(BACKEND_BASE, `/api/v1/employees?limit=${limit}`, { token }),

  listPolicies: (token: string) =>
    requestJson<PolicyDocument[]>(BACKEND_BASE, '/api/v1/policies', { token }),

  listRepos: (token: string) =>
    requestJson<RepoWorkspace[]>(BACKEND_BASE, '/api/v1/systems/repos', { token }),

  listChannels: (token: string) =>
    requestJson<SlackChannel[]>(BACKEND_BASE, '/api/v1/systems/slack-channels', { token }),

  listDashboards: (token: string) =>
    requestJson<InternalDashboard[]>(BACKEND_BASE, '/api/v1/systems/dashboards', { token }),

  listPermissions: (token: string) =>
    requestJson<PermissionGrant[]>(BACKEND_BASE, '/api/v1/permissions', { token }),

  requestPermission: (
    token: string,
    payload: {
      resource_type: string;
      resource_id: string;
      permission_level: 'read' | 'write' | 'admin';
      is_temporary: boolean;
      duration_hours?: number | null;
      justification: string;
    },
  ) =>
    requestJson<{ grant: PermissionGrant; approval_request_id: string | null; operation_id: string }>(
      BACKEND_BASE,
      '/api/v1/permissions/requests',
      { method: 'POST', token, body: payload },
    ),

  listLeaveBalances: (token: string) =>
    requestJson<LeaveBalance[]>(BACKEND_BASE, '/api/v1/leave/balances', { token }),

  listLeaveRequests: (token: string) =>
    requestJson<LeaveRequest[]>(BACKEND_BASE, '/api/v1/leave/requests', { token }),

  submitLeave: (
    token: string,
    payload: { leave_type: 'annual' | 'sick' | 'casual'; start_date: string; end_date: string; reason: string },
  ) =>
    requestJson<{ leave_request: LeaveRequest; approval_request_id: string; operation_id: string }>(
      BACKEND_BASE,
      '/api/v1/leave/requests',
      { method: 'POST', token, body: payload },
    ),

  listTickets: (token: string) =>
    requestJson<Ticket[]>(BACKEND_BASE, '/api/v1/tickets', { token }),

  getTicketHistory: (token: string, ticketId: string) =>
    requestJson<TicketHistory[]>(BACKEND_BASE, `/api/v1/tickets/${ticketId}/history`, { token }),

  createTicket: (
    token: string,
    payload: { category: string; priority: string; title: string; description: string },
    idempotencyKey?: string,
  ) =>
    requestJson<Ticket>(BACKEND_BASE, '/api/v1/tickets', {
      method: 'POST',
      token,
      body: payload,
      extraHeaders: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
    }),

  listApprovals: (token: string) =>
    requestJson<ApprovalRequest[]>(BACKEND_BASE, '/api/v1/approvals', { token }),

  decideApproval: (
    token: string,
    approvalId: string,
    payload: { decision: 'approved' | 'rejected'; reason: string; expected_version: number },
  ) =>
    requestJson<ApprovalRequest>(BACKEND_BASE, `/api/v1/approvals/${approvalId}/decision`, {
      method: 'POST',
      token,
      body: payload,
    }),

  listBridges: (token: string) =>
    requestJson<FirewallBridge[]>(BACKEND_BASE, '/api/v1/firewall/bridges', { token }),

  listServiceHealth: (token: string) =>
    requestJson<ServiceHealth[]>(BACKEND_BASE, '/api/v1/services/health', { token }),

  updateServiceHealth: (
    token: string,
    serviceName: string,
    payload: { status: 'healthy' | 'degraded' | 'outage'; latency_ms: number; expected_version: number },
  ) =>
    requestJson<ServiceHealth>(BACKEND_BASE, `/api/v1/services/health/${encodeURIComponent(serviceName)}`, {
      method: 'PATCH',
      token,
      body: payload,
    }),

  listIncidents: (token: string) =>
    requestJson<IncidentLog[]>(BACKEND_BASE, '/api/v1/services/incidents', { token }),

  // Phase 4-6 Intelligence & Audit endpoints
  listWorkflowPlans: (token: string) =>
    requestJson<WorkflowPlan[]>(BACKEND_BASE, '/api/v1/workflows/plans', { token }),

  listAuditEvents: (token: string, limit = 150) =>
    requestJson<AuditEvent[]>(BACKEND_BASE, `/api/v1/audit/events?limit=${limit}`, { token }),

  simulateShadow: (
    token: string,
    payload: { action_type: string; arguments: Record<string, unknown>; persist?: boolean },
  ) =>
    requestJson<ShadowSimulation>(BACKEND_BASE, '/api/v1/modules/shadow/simulate', {
      method: 'POST',
      token,
      body: { ...payload, persist: payload.persist ?? true },
    }),

  listShadowSimulations: (token: string) =>
    requestJson<ShadowSimulation[]>(BACKEND_BASE, '/api/v1/modules/shadow/simulations', { token }),

  listGuardianReviews: (token: string) =>
    requestJson<GuardianReview[]>(BACKEND_BASE, '/api/v1/modules/guardian/reviews', { token }),

  listTimeMachineJournals: (token: string, sessionId?: string) =>
    requestJson<ActionJournal[]>(
      BACKEND_BASE,
      `/api/v1/modules/time-machine/journals${sessionId ? `?session_id=${encodeURIComponent(sessionId)}` : ''}`,
      { token },
    ),

  proposeRollback: (token: string, payload: { session_id?: string; plan_code?: string }) =>
    requestJson<RollbackProposal>(BACKEND_BASE, '/api/v1/modules/time-machine/propose-rollback', {
      method: 'POST',
      token,
      body: payload,
    }),

  executeRollback: (token: string, payload: { journal_code: string; reason: string }) =>
    requestJson<Record<string, unknown>>(BACKEND_BASE, '/api/v1/modules/time-machine/rollback', {
      method: 'POST',
      token,
      body: payload,
    }),

  runRadarScan: (token: string) =>
    requestJson<Record<string, unknown>>(BACKEND_BASE, '/api/v1/modules/radar/scan', {
      method: 'POST',
      token,
      body: {},
    }),

  listRadarJobs: (token: string) =>
    requestJson<RadarJob[]>(BACKEND_BASE, '/api/v1/modules/radar/jobs', { token }),

  analyzeRootCause: (token: string, focusService?: string) =>
    requestJson<RootCauseReport>(BACKEND_BASE, '/api/v1/modules/root-cause/analyze', {
      method: 'POST',
      token,
      body: { ...(focusService ? { focus_service: focusService } : {}), persist: true },
    }),

  listRootCauseReports: (token: string) =>
    requestJson<RootCauseReport[]>(BACKEND_BASE, '/api/v1/modules/root-cause/reports', { token }),

  verifyProof: (
    token: string,
    payload: { trueforge_session_id?: string; plan_code?: string; simulation_id?: string },
  ) =>
    requestJson<ProofReceipt>(BACKEND_BASE, '/api/v1/modules/proof/verify', {
      method: 'POST',
      token,
      body: payload,
    }),

  listProofReceipts: (token: string) =>
    requestJson<ProofReceipt[]>(BACKEND_BASE, '/api/v1/modules/proof/receipts', { token }),

  validateSkills: (token: string) =>
    requestJson<{ skills_count: number; all_valid: boolean; skills: Array<Record<string, unknown>> }>(
      BACKEND_BASE,
      '/api/v1/modules/capabilities/skills-validate',
      { token },
    ),

  getLatestEvaluation: (token: string) =>
    requestJson<LatestEvaluationResponse>(BACKEND_BASE, '/api/v1/modules/evaluation/latest', {
      token,
    }),

  getLatestEvaluationCsv: async (token: string): Promise<string> => {
    const res = await fetch(`${BACKEND_BASE}/api/v1/modules/evaluation/latest.csv`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      throw new Error(`Evaluation CSV unavailable (${res.status})`);
    }
    return res.text();
  },
};

// --- TrueForge Gateway API ---
export const gatewayApi = {
  getCapabilities: (token: string) =>
    requestJson<{ data: GatewayCapabilitySummary }>(GATEWAY_BASE, '/api/gateway/capabilities', {
      token,
    }),

  listSessions: (token: string) =>
    requestJson<{ data: GatewaySession[] }>(GATEWAY_BASE, '/api/gateway/sessions', { token }),

  createSession: (token: string, payload: { title?: string; agentName?: string }) =>
    requestJson<{ data: GatewaySession }>(GATEWAY_BASE, '/api/gateway/sessions', {
      method: 'POST',
      token,
      body: payload,
    }),

  getSessionEvents: (token: string, sessionId: string) =>
    requestJson<{ data: Array<{ event?: Record<string, unknown> } & Record<string, unknown>> }>(
      GATEWAY_BASE,
      `/api/gateway/sessions/${encodeURIComponent(sessionId)}/events`,
      { token },
    ),

  cancelSession: (token: string, sessionId: string) =>
    requestJson<Record<string, unknown>>(
      GATEWAY_BASE,
      `/api/gateway/sessions/${encodeURIComponent(sessionId)}/cancel`,
      { method: 'POST', token },
    ),

  decideBridge: (
    token: string,
    bridgeId: string,
    payload: { decision: 'approved' | 'rejected'; reason: string; expected_version: number },
  ) =>
    requestJson<{ data: { bridge: FirewallBridge; trueforge_resume: unknown } }>(
      GATEWAY_BASE,
      `/api/gateway/approvals/${encodeURIComponent(bridgeId)}/decide`,
      { method: 'POST', token, body: payload },
    ),

  reviewWithGuardian: (
    token: string,
    payload: { action_type: string; arguments: Record<string, unknown> },
  ) =>
    requestJson<{
      data: {
        trueforge_session_id: string;
        guardian_agent: string;
        guardian_review: GuardianReview;
      };
    }>(GATEWAY_BASE, '/api/gateway/guardian/review', {
      method: 'POST',
      token,
      body: payload,
    }),

  dispatchRadarJob: (token: string, jobCode: string) =>
    requestJson<{
      data: {
        job_code: string;
        trueforge_session_id: string;
        recommended_workflow: string;
        requires_hitl_approval: boolean;
      };
    }>(GATEWAY_BASE, `/api/gateway/radar/jobs/${encodeURIComponent(jobCode)}/dispatch`, {
      method: 'POST',
      token,
      body: {},
    }),
};

async function consumeSseResponse(
  response: Response,
  onEvent: (ev: GatewayStreamEvent) => void,
  onError: (message: string) => void,
  signal: AbortSignal,
): Promise<void> {
  if (!response.body) {
    onError('Gateway returned empty stream body.');
    return;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let currentEventType = 'message';
  let currentId: string | undefined;

  while (!signal.aborted) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';

    for (const rawLine of lines) {
      if (rawLine.startsWith('event: ')) {
        currentEventType = rawLine.slice(7).trim();
      } else if (rawLine.startsWith('id: ')) {
        currentId = rawLine.slice(4).trim();
      } else if (rawLine.startsWith('data: ')) {
        const jsonPart = rawLine.slice(6).trim();
        if (!jsonPart) continue;
        try {
          const data = JSON.parse(jsonPart) as Record<string, unknown>;
          onEvent({
            eventType: currentEventType,
            id: currentId,
            data,
            receivedAt: new Date().toISOString(),
          });
        } catch {
          // Ignore non-JSON keepalive payloads
        }
      } else if (rawLine === '') {
        currentEventType = 'message';
        currentId = undefined;
      }
    }
  }
}

export function streamGatewayTurn(params: {
  token: string;
  sessionId: string;
  message: string;
  previousTurnId?: string;
  testFailureMode?: string;
  onEvent: (ev: GatewayStreamEvent) => void;
  onError: (msg: string) => void;
  onComplete: () => void;
}): AbortController {
  const controller = new AbortController();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${params.token}`,
  };
  if (params.testFailureMode) {
    headers['X-Test-Failure-Mode'] = params.testFailureMode;
  }

  void (async () => {
    try {
      const res = await fetch(
        `${GATEWAY_BASE}/api/gateway/sessions/${encodeURIComponent(params.sessionId)}/turns/stream`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            message: params.message,
            ...(params.previousTurnId ? { previousTurnId: params.previousTurnId } : {}),
          }),
          signal: controller.signal,
        },
      );
      if (!res.ok) {
        let msg = `Gateway stream failed (${res.status})`;
        try {
          const errJson = (await res.json()) as { error?: { message?: string } };
          if (errJson.error?.message) msg = errJson.error.message;
        } catch {
          // Keep status message
        }
        params.onError(msg);
        return;
      }
      await consumeSseResponse(res, params.onEvent, params.onError, controller.signal);
      if (!controller.signal.aborted) {
        params.onComplete();
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        params.onError(err instanceof Error ? err.message : 'TrueForge stream disconnected.');
      }
    }
  })();

  return controller;
}

export function subscribeGatewayTurn(params: {
  token: string;
  sessionId: string;
  turnId: string;
  afterEventId?: string;
  onEvent: (ev: GatewayStreamEvent) => void;
  onError: (msg: string) => void;
  onComplete: () => void;
}): AbortController {
  const controller = new AbortController();
  const query = params.afterEventId
    ? `?afterEventId=${encodeURIComponent(params.afterEventId)}`
    : '';
  void (async () => {
    try {
      const res = await fetch(
        `${GATEWAY_BASE}/api/gateway/sessions/${encodeURIComponent(params.sessionId)}/turns/${encodeURIComponent(params.turnId)}/subscribe${query}`,
        {
          headers: { Authorization: `Bearer ${params.token}` },
          signal: controller.signal,
        },
      );
      if (!res.ok) {
        params.onError(`Turn reconnect failed (${res.status})`);
        return;
      }
      await consumeSseResponse(res, params.onEvent, params.onError, controller.signal);
      if (!controller.signal.aborted) {
        params.onComplete();
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        params.onError(err instanceof Error ? err.message : 'Reconnect failed.');
      }
    }
  })();
  return controller;
}

export function downloadReport(filename: string, content: string | object, mime = 'application/json') {
  const text = typeof content === 'string' ? content : JSON.stringify(content, null, 2);
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
