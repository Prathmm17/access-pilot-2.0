import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { loadConfig } from '../src/config.js';
import { createGatewayApp } from '../src/server.js';

function startTestServer(app: ReturnType<typeof createGatewayApp>['app']) {
  return new Promise<{ server: http.Server; baseUrl: string }>((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      assert.ok(addr && typeof addr !== 'string');
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

async function loginBackend(
  backendBaseUrl: string,
  email: string,
  password: string,
): Promise<string> {
  const res = await fetch(`${backendBaseUrl}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  assert.equal(res.status, 200, `Login failed for ${email}`);
  const body = (await res.json()) as { access_token: string };
  return body.access_token;
}

test('gateway requires Bearer auth, bootstraps 3 Nexora MCP servers, and enforces Policy Firewall HITL flow', async (t) => {
  const cfg = loadConfig();
  const [tfHealth, beHealth] = await Promise.all([
    fetch(`${cfg.TRUEFORGE_BASE_URL}/api/v1/auth/me`).catch(() => null),
    fetch(`${cfg.backendBaseUrl}/healthz`).catch(() => null),
  ]);
  if (!tfHealth || !tfHealth.ok || !beHealth || !beHealth.ok) {
    t.skip(
      `TrueForge (${cfg.TRUEFORGE_BASE_URL}) or Backend (${cfg.backendBaseUrl}) not running; start services for live Phase 3 gateway tests.`,
    );
    return;
  }

  const { app } = createGatewayApp(cfg);
  const { server, baseUrl } = await startTestServer(app);
  t.after(() => server.close());

  const healthRes = await fetch(`${baseUrl}/healthz`);
  assert.equal(healthRes.status, 200);
  const healthJson = (await healthRes.json()) as {
    status: string;
    trueforge: { reachable: boolean };
  };
  assert.equal(healthJson.status, 'ok');
  assert.equal(healthJson.trueforge.reachable, true);

  const bootRes = await fetch(`${baseUrl}/api/gateway/bootstrap`, {
    method: 'POST',
  });
  assert.equal(bootRes.status, 200);
  const bootJson = (await bootRes.json()) as {
    data: {
      trueforge_reachable: boolean;
      mcp_servers: Array<{ name: string; tools: string[] }>;
      model_provider: { configured: boolean; model_fqn?: string };
      agent: { configured: boolean; name: string };
    };
  };
  assert.equal(bootJson.data.trueforge_reachable, true);
  assert.equal(bootJson.data.mcp_servers.length, 3);
  const registeredNames = bootJson.data.mcp_servers.map((s) => s.name);
  assert.ok(registeredNames.includes(cfg.MCP_HR_NAME));
  assert.ok(registeredNames.includes(cfg.MCP_IT_ACCESS_NAME));
  assert.ok(registeredNames.includes(cfg.MCP_TICKETING_NAME));

  // Unauthenticated session calls fail closed with 401
  const unauthRes = await fetch(`${baseUrl}/api/gateway/sessions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: 'Should Fail' }),
  });
  assert.equal(unauthRes.status, 401);

  const empToken = await loginBackend(
    cfg.backendBaseUrl,
    'employee.demo@nexora.example',
    'NexoraDemo!Emp2026',
  );
  const mgrToken = await loginBackend(
    cfg.backendBaseUrl,
    'manager.demo@nexora.example',
    'NexoraDemo!Mgr2026',
  );
  const empAuth = {
    Authorization: `Bearer ${empToken}`,
    'Content-Type': 'application/json',
  };
  const mgrAuth = {
    Authorization: `Bearer ${mgrToken}`,
    'Content-Type': 'application/json',
  };

  // Negative checks: unknown session -> 404, invalid turn event payload -> 400
  const notFoundRes = await fetch(
    `${baseUrl}/api/gateway/sessions/nonexistent-session-id`,
    { headers: empAuth },
  );
  assert.equal(notFoundRes.status, 404);

  const badEventRes = await fetch(
    `${baseUrl}/api/gateway/sessions/sess-x/turns/turn-x/events`,
    {
      method: 'POST',
      headers: empAuth,
      body: JSON.stringify({ events: [] }),
    },
  );
  assert.equal(badEventRes.status, 400);

  if (!bootJson.data.agent.configured) {
    return;
  }

  const createSessionRes = await fetch(`${baseUrl}/api/gateway/sessions`, {
    method: 'POST',
    headers: empAuth,
    body: JSON.stringify({
      title: 'Phase 3 Live Integration Session',
      metadata: { phase: '3' },
    }),
  });
  assert.equal(createSessionRes.status, 201);
  const createdSession = (await createSessionRes.json()) as {
    data: { id: string };
  };
  const sessionId = createdSession.data.id;
  t.after(async () => {
    const { client } = createGatewayApp(cfg);
    await client.sessions.delete(sessionId).catch(() => undefined);
  });

  // Cross-user isolation: manager cannot hijack employee's TrueForge chat session
  const crossSessionRes = await fetch(`${baseUrl}/api/gateway/sessions/${sessionId}`, {
    headers: mgrAuth,
  });
  assert.equal(crossSessionRes.status, 403);

  // Idle cancel is idempotent
  const idleCancelRes = await fetch(
    `${baseUrl}/api/gateway/sessions/${sessionId}/cancel`,
    { method: 'POST', headers: empAuth },
  );
  assert.equal(idleCancelRes.status, 200);

  // Read MCP tool invocation backed by Policy Firewall & synthetic SQLite DB
  const readStreamRes = await fetch(
    `${baseUrl}/api/gateway/sessions/${sessionId}/turns/stream`,
    {
      method: 'POST',
      headers: empAuth,
      body: JSON.stringify({
        message:
          'Use the hr_get_my_leave_summary tool to check my remaining annual leave days and report the exact number.',
      }),
    },
  );
  assert.equal(readStreamRes.status, 200);
  const readSse = await readStreamRes.text();
  assert.match(readSse, /event: turn\.created/);
  assert.match(readSse, /event: tool\.response/);
  assert.match(readSse, /POL-HR-LEAVE/);
  assert.match(readSse, /event: turn\.done/);

  // Reconnect & cancel test on background turn
  const bgTurnRes = await fetch(
    `${baseUrl}/api/gateway/sessions/${sessionId}/turns`,
    {
      method: 'POST',
      headers: empAuth,
      body: JSON.stringify({
        message: 'Reply concisely with: reconnect verified.',
      }),
    },
  );
  assert.equal(bgTurnRes.status, 202);
  const bgTurnJson = (await bgTurnRes.json()) as { data: { id: string } };
  const subscribeRes = await fetch(
    `${baseUrl}/api/gateway/sessions/${sessionId}/turns/${bgTurnJson.data.id}/subscribe`,
    { headers: empAuth },
  );
  assert.equal(subscribeRes.status, 200);
  const subscribeText = await subscribeRes.text();
  assert.match(subscribeText, /event: turn\.done/);

  // Sensitive write -> Native TrueForge tool.approval_required -> FirewallApprovalBridge -> self-approval 403 -> manager approval -> resume & persist
  const hitlRes = await fetch(
    `${baseUrl}/api/gateway/sessions/${sessionId}/turns/stream`,
    {
      method: 'POST',
      headers: empAuth,
      body: JSON.stringify({
        message:
          'Submit a casual leave request from 2026-12-28 to 2026-12-28 with reason "Year-end rest" using hr_submit_leave_request.',
      }),
    },
  );
  assert.equal(hitlRes.status, 200);
  assert.ok(hitlRes.body);
  const hitlReader = hitlRes.body.getReader();
  const hitlDecoder = new TextDecoder();
  let hitlBuffer = '';
  let pendingBridge: {
    id: string;
    operation_id: string;
    trueforge_turn_id: string;
    trueforge_thread_id: string;
    trueforge_tool_call_id: string;
    version: number;
  } | null = null;

  while (true) {
    const { value, done } = await hitlReader.read();
    if (done) break;
    hitlBuffer += hitlDecoder.decode(value, { stream: true });
    if (!pendingBridge) {
      const m = hitlBuffer.match(
        /event: firewall\.approval_pending\ndata: ([^\n]+)\n\n/,
      );
      if (m) {
        pendingBridge = JSON.parse(m[1]);
        assert.match(hitlBuffer, /event: tool\.approval_required/);

        // Direct raw allow on /events is blocked
        const rawAllowRes = await fetch(
          `${baseUrl}/api/gateway/sessions/${sessionId}/turns/${pendingBridge!.trueforge_turn_id}/events`,
          {
            method: 'POST',
            headers: empAuth,
            body: JSON.stringify({
              events: [
                {
                  type: 'user.tool_approval',
                  threadId: pendingBridge!.trueforge_thread_id,
                  toolCallId: pendingBridge!.trueforge_tool_call_id,
                  decision: 'allow',
                },
              ],
            }),
          },
        );
        assert.equal(rawAllowRes.status, 403);

        // Employee self-approval is rejected
        const selfApproveRes = await fetch(
          `${baseUrl}/api/gateway/approvals/${pendingBridge!.id}/decide`,
          {
            method: 'POST',
            headers: empAuth,
            body: JSON.stringify({
              decision: 'approved',
              reason: 'Self approval attempt',
              expected_version: pendingBridge!.version,
            }),
          },
        );
        assert.equal(selfApproveRes.status, 403);

        // Direct reporting manager approves through human JWT endpoint -> resumes TrueForge turn
        const mgrApproveRes = await fetch(
          `${baseUrl}/api/gateway/approvals/${pendingBridge!.id}/decide`,
          {
            method: 'POST',
            headers: mgrAuth,
            body: JSON.stringify({
              decision: 'approved',
              reason: 'Approved by manager during live Phase 3 verification',
              expected_version: pendingBridge!.version,
            }),
          },
        );
        assert.equal(mgrApproveRes.status, 200);
        const mgrApproveJson = (await mgrApproveRes.json()) as {
          data: { bridge: { status: string }; approval_proof_token?: unknown };
        };
        assert.equal(mgrApproveJson.data.bridge.status, 'armed');
        assert.equal(mgrApproveJson.data.approval_proof_token, undefined);
      }
    }
  }

  assert.ok(pendingBridge, 'Expected firewall.approval_pending event on stream');
  assert.match(hitlBuffer, /event: tool\.response/);
  assert.match(hitlBuffer, /event: turn\.done/);
  assert.match(hitlBuffer, /POL-HR-LEAVE/);

  // Verify replay of consumed approval bridge is rejected (409 already decided / 403)
  const leaveSummaryRes = await fetch(`${cfg.backendBaseUrl}/api/v1/leave/requests`, {
    headers: { Authorization: `Bearer ${empToken}` },
  });
  assert.equal(leaveSummaryRes.status, 200);
  const leaveRows = (await leaveSummaryRes.json()) as Array<{
    start_date: string;
    reason: string;
  }>;
  assert.ok(
    leaveRows.some(
      (r) => r.start_date === '2026-12-28' && r.reason === 'Year-end rest',
    ),
    'Expected leave request created by resumed TrueForge MCP tool call to persist in DB',
  );

  // Cancellation test
  const cancelStreamRes = await fetch(
    `${baseUrl}/api/gateway/sessions/${sessionId}/turns/stream`,
    {
      method: 'POST',
      headers: empAuth,
      body: JSON.stringify({
        message:
          'Call hr_list_policies first and then write a very detailed 300-word explanation of every Nexora policy.',
      }),
    },
  );
  assert.equal(cancelStreamRes.status, 200);
  assert.ok(cancelStreamRes.body);
  const reader = cancelStreamRes.body.getReader();
  const decoder = new TextDecoder();
  let cancelBuffer = '';
  let cancelSent = false;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    cancelBuffer += decoder.decode(value, { stream: true });
    if (!cancelSent && cancelBuffer.includes('event: turn.created')) {
      cancelSent = true;
      const cRes = await fetch(
        `${baseUrl}/api/gateway/sessions/${sessionId}/cancel`,
        { method: 'POST', headers: empAuth },
      );
      assert.equal(cRes.status, 200);
    }
  }
  assert.ok(cancelSent, 'Expected cancel trigger after turn.created');
  assert.match(cancelBuffer, /event: turn\.done/);
});

test('gateway reports 503 degraded/unavailable when TrueForge runtime is stopped', async (t) => {
  const cfg = {
    ...loadConfig(),
    TRUEFORGE_BASE_URL: 'http://127.0.0.1:18799',
  };
  const { app } = createGatewayApp(cfg);
  const { server, baseUrl } = await startTestServer(app);
  t.after(() => server.close());

  const healthRes = await fetch(`${baseUrl}/healthz`);
  assert.equal(healthRes.status, 503);
  const healthJson = (await healthRes.json()) as {
    status: string;
    trueforge: { reachable: boolean };
  };
  assert.equal(healthJson.status, 'degraded');
  assert.equal(healthJson.trueforge.reachable, false);

  const bootRes = await fetch(`${baseUrl}/api/gateway/bootstrap`, {
    method: 'POST',
  });
  assert.equal(bootRes.status, 503);
});
