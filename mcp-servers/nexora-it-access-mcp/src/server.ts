import http from 'node:http';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import {
  invokePolicyFirewallTool,
  startMcpHttpListener,
} from '../../shared/firewallClient.js';

const HOST = process.env.MCP_IT_ACCESS_HOST ?? '127.0.0.1';
const PORT = Number(process.env.MCP_IT_ACCESS_PORT ?? '8794');
const SERVER_NAME = 'nexora-it-access-mcp' as const;

function createItAccessMcpServer(requestHeaders: http.IncomingHttpHeaders): McpServer {
  const server = new McpServer({
    name: SERVER_NAME,
    version: '0.1.0',
  });

  const callFirewall = (toolName: string, args: Record<string, unknown>) =>
    invokePolicyFirewallTool({
      mcpServerName: SERVER_NAME,
      toolName,
      args,
      requestHeaders,
    });

  server.registerTool(
    'it_list_catalog_systems',
    {
      title: 'List Nexora Enterprise Systems Catalog',
      description:
        'Read-only bounded listing of Nexora Git repositories, Slack channels, and internal dashboards available for access requests.',
      inputSchema: {
        limit: z
          .number()
          .int()
          .min(1)
          .max(20)
          .optional()
          .describe('Maximum items per system category (1-20, default 10).'),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => callFirewall('it_list_catalog_systems', args),
  );

  server.registerTool(
    'it_list_my_permissions',
    {
      title: 'List My Permission Grants',
      description:
        'Read-only bounded list of permission grants belonging to the authenticated caller.',
      inputSchema: {},
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () => callFirewall('it_list_my_permissions', {}),
  );

  server.registerTool(
    'it_request_permission_grant',
    {
      title: 'Request IT System Permission Grant (Requires HITL Approval)',
      description:
        'Request access to a Nexora repo, Slack channel, dashboard, role, or system. Enforces least privilege and requires IT admin human approval.',
      inputSchema: {
        resource_type: z
          .enum(['repo', 'slack_channel', 'dashboard', 'role', 'system'])
          .describe('Target enterprise resource type.'),
        resource_id: z
          .string()
          .trim()
          .min(2)
          .max(120)
          .describe('Exact resource slug or channel name (e.g. nexora/core-api, #it-helpdesk).'),
        permission_level: z
          .enum(['read', 'write', 'admin'])
          .default('read')
          .describe('Requested permission level (permanent admin denied for non-IT-admin).'),
        is_temporary: z
          .boolean()
          .default(false)
          .describe('Whether access should automatically expire.'),
        duration_hours: z
          .number()
          .int()
          .min(1)
          .max(720)
          .optional()
          .describe('Duration in hours when is_temporary is true.'),
        justification: z
          .string()
          .trim()
          .min(5)
          .max(500)
          .describe('Business justification for least-privilege review.'),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (args) => callFirewall('it_request_permission_grant', args),
  );

  server.registerTool(
    'it_revoke_permission_grant',
    {
      title: 'Revoke Permission Grant (IT Admin + HITL Destructive)',
      description:
        'Destructive write to revoke an existing permission grant. Restricted to it_admin and requires peer human approval.',
      inputSchema: {
        grant_id: z
          .string()
          .trim()
          .min(3)
          .max(64)
          .describe('UUID of the permission grant to revoke.'),
        reason: z
          .string()
          .trim()
          .min(5)
          .max(500)
          .describe('Audited justification for revoking access.'),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => callFirewall('it_revoke_permission_grant', args),
  );

  server.registerTool(
    'workflow_start_execution_plan',
    {
      title: 'Start Backend Workflow Execution Plan',
      description:
        'Initialize a deterministic backend ExecutionPlan and WorkflowState in SQLite to track steps and enforce safety invariants.',
      inputSchema: {
        workflow_type: z
          .enum([
            'access_management',
            'employee_onboarding',
            'leave_management',
            'incident_resolution',
          ])
          .describe('Target enterprise helpdesk workflow type.'),
        title: z.string().trim().min(3).max(160).describe('Short workflow title.'),
        goal: z.string().trim().min(5).max(500).describe('Workflow objective.'),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (args) => callFirewall('workflow_start_execution_plan', args),
  );

  server.registerTool(
    'workflow_record_step',
    {
      title: 'Record Deterministic Workflow Step & Receipt',
      description:
        'Advance a backend WorkflowState step and persist an ActionReceipt. Rejects unsafe transitions if prerequisites or HITL approvals are missing.',
      inputSchema: {
        plan_code: z.string().trim().min(4).max(64).describe('Plan code from workflow_start_execution_plan.'),
        step_name: z
          .string()
          .trim()
          .min(2)
          .max(64)
          .describe('Canonical workflow step (e.g., identity_verified, policy_checked, eligibility_evaluated, plan_prepared, action_executed, post_verified, workflow_completed).'),
        action_status: z
          .enum(['completed', 'pending', 'rejected', 'failed', 'partially_completed'])
          .describe('Explicit step outcome status.'),
        summary: z.string().trim().min(3).max(400).describe('Concise evidence summary.'),
        specialist: z
          .enum(['identity', 'guardian', 'resolution', 'incident_analysis', 'orchestrator'])
          .optional()
          .describe('Specialist agent role that produced this step finding.'),
        evidence: z
          .record(z.string(), z.unknown())
          .optional()
          .describe('Structured key-value evidence payload.'),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (args) => callFirewall('workflow_record_step', args),
  );

  server.registerTool(
    'workflow_get_execution_status',
    {
      title: 'Get Backend Workflow Execution Status',
      description:
        'Read-only lookup of current ExecutionPlan, WorkflowState, ActionReceipts, and approval bridges for this session.',
      inputSchema: {
        plan_code: z.string().trim().min(4).max(64).optional(),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => callFirewall('workflow_get_execution_status', args),
  );

  server.registerTool(
    'it_simulate_permission_change',
    {
      title: 'Shadow Execution Engine Simulation (Read-Only)',
      description:
        'Pure read-only simulation calculating before/after access, affected resources, privilege escalation risk, policy violations, safer alternatives, and immutable plan hash without modifying live state.',
      inputSchema: {
        action_type: z.enum([
          'permission_grant',
          'leave_request',
          'onboarding_provision',
          'service_health_update',
        ]),
        arguments: z.record(z.string(), z.unknown()).describe('Proposed tool arguments to simulate.'),
        persist: z.boolean().optional().default(true),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => callFirewall('it_simulate_permission_change', args),
  );

  server.registerTool(
    'guardian_evaluate_plan',
    {
      title: 'AI Guardian Advisory Review',
      description:
        'Evaluate a proposed plan against Shadow Execution simulation, active policy evidence, and missing parameters, persisting a structured advisory recommendation (advisory only; Policy Firewall remains mandatory).',
      inputSchema: {
        action_type: z.enum([
          'permission_grant',
          'leave_request',
          'onboarding_provision',
          'service_health_update',
        ]),
        arguments: z.record(z.string(), z.unknown()),
        specialist_output: z.record(z.string(), z.unknown()).optional(),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (args) => callFirewall('guardian_evaluate_plan', args),
  );

  server.registerTool(
    'tm_inspect_action_journal',
    {
      title: 'Time Machine Action Journal Lookup',
      description:
        'Read-only inspection of recorded before/after action journal entries and compensability status.',
      inputSchema: {
        session_id: z.string().trim().min(3).max(128).optional(),
        plan_code: z.string().trim().min(4).max(64).optional(),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => callFirewall('tm_inspect_action_journal', args),
  );

  server.registerTool(
    'tm_propose_rollback',
    {
      title: 'Time Machine Rollback Planner (Read-Only)',
      description:
        'Identify compensable completed actions, concurrent version conflicts, and irreversible/non-compensable operations for recovery without modifying state.',
      inputSchema: {
        session_id: z.string().trim().min(3).max(128).optional(),
        plan_code: z.string().trim().min(4).max(64).optional(),
        operation_id: z.string().trim().min(3).max(64).optional(),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => callFirewall('tm_propose_rollback', args),
  );

  server.registerTool(
    'tm_execute_rollback',
    {
      title: 'Time Machine Execute Compensating Rollback (IT/HR Admin + HITL)',
      description:
        'Execute a conflict-checked compensating rollback for an action journal entry and independently verify restored state. Requires IT/HR admin role and human approval.',
      inputSchema: {
        journal_code: z.string().trim().min(4).max(64),
        reason: z.string().trim().min(5).max(500),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (args) => callFirewall('tm_execute_rollback', args),
  );

  server.registerTool(
    'proof_verify_execution',
    {
      title: 'Proof of Work Verification Receipt',
      description:
        'Independently read affected live DB state and generate a tamper-evident structured ExecutionProofReceipt covering request/session/policy/simulation/HITL/before-after/verification.',
      inputSchema: {
        session_id: z.string().trim().min(3).max(128).optional(),
        plan_code: z.string().trim().min(4).max(64).optional(),
        simulation_id: z.string().trim().min(4).max(64).optional(),
        execution_time_ms: z.number().min(0).optional(),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (args) => callFirewall('proof_verify_execution', args),
  );

  return server;
}

startMcpHttpListener({
  serviceName: SERVER_NAME,
  host: HOST,
  port: PORT,
  onMcpPost: async (req, res, body) => {
    const mcpServer = createItAccessMcpServer(req.headers);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });
    res.on('close', () => {
      void transport.close();
      void mcpServer.close();
    });
    await mcpServer.connect(transport);
    await transport.handleRequest(req, res, body);
  },
});
