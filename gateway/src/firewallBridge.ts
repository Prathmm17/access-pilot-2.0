import crypto from 'node:crypto';
import type { GatewayConfig } from './config.js';

export interface AuthenticatedEmployee {
  id: string;
  employee_code: string;
  email: string;
  full_name: string;
  role: string;
  status: string;
  title: string;
  department_id: string;
  manager_id: string | null;
}

export interface FirewallBridgeRecord {
  id: string;
  operation_id: string;
  trueforge_session_id: string;
  trueforge_turn_id: string;
  trueforge_thread_id: string;
  trueforge_tool_call_id: string;
  requester_id: string;
  mcp_server: string;
  tool_name: string;
  resource_type: string;
  resource_id: string;
  params_hash: string;
  policy_code: string;
  policy_version: string;
  required_role: string;
  status: string;
  approver_id: string | null;
  decision_reason: string | null;
  expires_at: string;
  decided_at: string | null;
  consumed_at: string | null;
  version: number;
  created_at: string;
}

export class GatewayAuthError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export function signActingContext(
  secret: string,
  sessionId: string,
  actingUserId: string,
): string {
  return crypto
    .createHmac('sha256', secret)
    .update(`${sessionId}:${actingUserId}`)
    .digest('hex');
}

export function buildTurnMcpHeaders(
  config: GatewayConfig,
  sessionId: string,
  actingUserId: string,
  approval?: { mcpServer: string; bridgeId: string; proof: string },
  correlationId?: string,
  testFailureMode?: string,
): Record<string, Record<string, string>> {
  const hmac = signActingContext(
    config.INTERNAL_SERVICE_TOKEN,
    sessionId,
    actingUserId,
  );
  const serverNames = [
    config.MCP_HR_NAME,
    config.MCP_IT_ACCESS_NAME,
    config.MCP_TICKETING_NAME,
  ];
  const headersMap: Record<string, Record<string, string>> = {};
  for (const name of serverNames) {
    const perServer: Record<string, string> = {
      'x-acting-user-id': actingUserId,
      'x-trueforge-session-id': sessionId,
      'x-acting-user-hmac': hmac,
    };
    if (correlationId) {
      perServer['x-correlation-id'] = correlationId;
    }
    if (testFailureMode) {
      perServer['x-test-failure-mode'] = testFailureMode;
    }
    if (approval && approval.mcpServer === name) {
      perServer['x-approval-bridge-id'] = approval.bridgeId;
      perServer['x-approval-proof'] = approval.proof;
    }
    headersMap[name] = perServer;
  }
  return headersMap;
}

export async function verifyBackendEmployee(
  config: GatewayConfig,
  authorizationHeader: string | undefined,
): Promise<AuthenticatedEmployee> {
  if (!authorizationHeader || !authorizationHeader.toLowerCase().startsWith('bearer ')) {
    throw new GatewayAuthError(
      401,
      'AUTHENTICATION_REQUIRED',
      'Authorization Bearer token is required.',
    );
  }
  let res: Response;
  try {
    res = await fetch(`${config.backendBaseUrl}/api/v1/auth/me`, {
      headers: { Authorization: authorizationHeader },
    });
  } catch {
    throw new GatewayAuthError(
      503,
      'BACKEND_UNAVAILABLE',
      'Authorization backend is unreachable.',
    );
  }
  if (!res.ok) {
    let detail = 'Authentication rejected by backend.';
    try {
      const body = (await res.json()) as { detail?: string };
      if (typeof body.detail === 'string') detail = body.detail;
    } catch {
      // ignore non-json
    }
    throw new GatewayAuthError(res.status, 'UNAUTHORIZED', detail);
  }
  return (await res.json()) as AuthenticatedEmployee;
}

export async function createFirewallBridgeInBackend(
  config: GatewayConfig,
  actingUserId: string,
  payload: {
    trueforge_session_id: string;
    trueforge_turn_id: string;
    trueforge_thread_id: string;
    trueforge_tool_call_id: string;
    mcp_server: string;
    tool_name: string;
    arguments: Record<string, unknown>;
  },
): Promise<
  | { ok: true; bridge: FirewallBridgeRecord }
  | { ok: false; status: number; detail: string }
> {
  let res: Response;
  try {
    res = await fetch(`${config.backendBaseUrl}/api/v1/firewall/bridges`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Internal-Service-Token': config.INTERNAL_SERVICE_TOKEN,
        'X-Acting-User-Id': actingUserId,
      },
      body: JSON.stringify(payload),
    });
  } catch {
    return {
      ok: false,
      status: 503,
      detail: 'Backend Policy Firewall unreachable while registering approval bridge.',
    };
  }

  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }

  if (!res.ok) {
    const detail =
      body &&
      typeof body === 'object' &&
      'detail' in body &&
      typeof (body as { detail: unknown }).detail === 'string'
        ? (body as { detail: string }).detail
        : `Policy Firewall rejected approval bridge (HTTP ${res.status}).`;
    return { ok: false, status: res.status, detail };
  }

  return { ok: true, bridge: body as FirewallBridgeRecord };
}

export async function decideFirewallBridgeInBackend(
  config: GatewayConfig,
  authorizationHeader: string,
  bridgeId: string,
  payload: {
    decision: 'approved' | 'rejected';
    reason: string;
    expected_version: number;
  },
): Promise<{
  bridge: FirewallBridgeRecord;
  approval_proof_token: string | null;
}> {
  let res: Response;
  try {
    res = await fetch(
      `${config.backendBaseUrl}/api/v1/firewall/bridges/${encodeURIComponent(bridgeId)}/decision`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: authorizationHeader,
        },
        body: JSON.stringify(payload),
      },
    );
  } catch {
    throw new GatewayAuthError(
      503,
      'BACKEND_UNAVAILABLE',
      'Backend Policy Firewall is unreachable.',
    );
  }

  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }

  if (!res.ok) {
    const detail =
      body &&
      typeof body === 'object' &&
      'detail' in body &&
      typeof (body as { detail: unknown }).detail === 'string'
        ? (body as { detail: string }).detail
        : `Backend approval decision failed with HTTP ${res.status}.`;
    throw new GatewayAuthError(res.status, 'APPROVAL_DECISION_FAILED', detail);
  }

  return body as {
    bridge: FirewallBridgeRecord;
    approval_proof_token: string | null;
  };
}

export async function listFirewallBridgesFromBackend(
  config: GatewayConfig,
  authorizationHeader: string,
  query?: { status_filter?: string; session_id?: string },
): Promise<FirewallBridgeRecord[]> {
  const url = new URL(`${config.backendBaseUrl}/api/v1/firewall/bridges`);
  if (query?.status_filter) url.searchParams.set('status_filter', query.status_filter);
  if (query?.session_id) url.searchParams.set('session_id', query.session_id);

  let res: Response;
  try {
    res = await fetch(url, {
      headers: { Authorization: authorizationHeader },
    });
  } catch {
    throw new GatewayAuthError(
      503,
      'BACKEND_UNAVAILABLE',
      'Backend Policy Firewall is unreachable.',
    );
  }
  if (!res.ok) {
    throw new GatewayAuthError(
      res.status,
      'BRIDGE_LIST_FAILED',
      `Failed to list approval bridges (HTTP ${res.status}).`,
    );
  }
  return (await res.json()) as FirewallBridgeRecord[];
}

export async function armFirewallBridgeInBackend(
  config: GatewayConfig,
  bridgeId: string,
  approvalProofToken: string,
): Promise<FirewallBridgeRecord> {
  let res: Response;
  try {
    res = await fetch(
      `${config.backendBaseUrl}/api/v1/firewall/bridges/${encodeURIComponent(bridgeId)}/arm`,
      {
        method: 'POST',
        headers: {
          'X-Internal-Service-Token': config.INTERNAL_SERVICE_TOKEN,
          'X-Approval-Proof': approvalProofToken,
        },
      },
    );
  } catch {
    throw new GatewayAuthError(
      503,
      'BACKEND_UNAVAILABLE',
      'Backend Policy Firewall is unreachable while arming bridge.',
    );
  }

  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }

  if (!res.ok) {
    const detail =
      body &&
      typeof body === 'object' &&
      'detail' in body &&
      typeof (body as { detail: unknown }).detail === 'string'
        ? (body as { detail: string }).detail
        : `Failed to arm approval bridge (HTTP ${res.status}).`;
    throw new GatewayAuthError(res.status, 'BRIDGE_ARM_FAILED', detail);
  }

  return body as FirewallBridgeRecord;
}
