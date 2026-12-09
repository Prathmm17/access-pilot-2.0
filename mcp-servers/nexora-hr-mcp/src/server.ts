import http from 'node:http';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import {
  invokePolicyFirewallTool,
  startMcpHttpListener,
} from '../../shared/firewallClient.js';

const HOST = process.env.MCP_HR_HOST ?? '127.0.0.1';
const PORT = Number(process.env.MCP_HR_PORT ?? '8793');
const SERVER_NAME = 'nexora-hr-mcp' as const;

function createHrMcpServer(requestHeaders: http.IncomingHttpHeaders): McpServer {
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
    'hr_get_my_profile',
    {
      title: 'Get Acting Employee HR Profile',
      description:
        'Read-only lookup returning only the authenticated caller profile, department, onboarding status, and project assignments.',
      inputSchema: {
        include_projects: z
          .boolean()
          .optional()
          .describe('Include assigned Nexora projects (defaults to true).'),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => callFirewall('hr_get_my_profile', args),
  );

  server.registerTool(
    'hr_search_directory',
    {
      title: 'Search Nexora Employee Directory',
      description:
        'Read-only bounded search of public Nexora employee directory entries (name, title, role, status, location).',
      inputSchema: {
        search: z
          .string()
          .trim()
          .min(1)
          .max(80)
          .optional()
          .describe('Name, email, or employee code prefix filter.'),
        role: z
          .enum(['employee', 'manager', 'hr_admin', 'it_admin', 'auditor'])
          .optional()
          .describe('Optional organizational role filter.'),
        limit: z
          .number()
          .int()
          .min(1)
          .max(20)
          .optional()
          .describe('Maximum directory entries to return (1-20, default 10).'),
        offset: z
          .number()
          .int()
          .min(0)
          .max(500)
          .optional()
          .describe('Pagination offset (default 0).'),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => callFirewall('hr_search_directory', args),
  );

  server.registerTool(
    'hr_get_my_leave_summary',
    {
      title: 'Get My Leave Balances & Requests',
      description:
        'Read-only lookup of the authenticated caller leave balances and 10 most recent leave requests.',
      inputSchema: {},
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async () => callFirewall('hr_get_my_leave_summary', {}),
  );

  server.registerTool(
    'hr_list_policies',
    {
      title: 'List Active Nexora Policies',
      description:
        'Read-only bounded listing of active Nexora HR, IT, and security policy documents and active versions.',
      inputSchema: {
        category: z
          .enum(['hr', 'it', 'security'])
          .optional()
          .describe('Optional policy category filter.'),
        include_content: z
          .boolean()
          .optional()
          .describe('Include bounded policy body excerpt (truncated safely).'),
        limit: z
          .number()
          .int()
          .min(1)
          .max(20)
          .optional()
          .describe('Maximum policies per page (1-20, default 10).'),
        offset: z
          .number()
          .int()
          .min(0)
          .max(200)
          .optional()
          .describe('Pagination offset (default 0).'),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => callFirewall('hr_list_policies', args),
  );

  server.registerTool(
    'hr_submit_leave_request',
    {
      title: 'Submit Leave Request (Requires HITL Approval)',
      description:
        'Submit a leave request for the authenticated employee. Requires explicit human approval via TrueForge and Policy Firewall.',
      inputSchema: {
        leave_type: z
          .enum(['annual', 'sick', 'casual'])
          .describe('Leave category: annual, sick, or casual.'),
        start_date: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .describe('Start date in YYYY-MM-DD format.'),
        end_date: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .describe('Inclusive end date in YYYY-MM-DD format.'),
        reason: z
          .string()
          .trim()
          .min(3)
          .max(500)
          .describe('Concise business/personal leave reason.'),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (args) => callFirewall('hr_submit_leave_request', args),
  );

  server.registerTool(
    'hr_update_onboarding_status',
    {
      title: 'Update Employee Onboarding Record (HR/IT Admin + HITL)',
      description:
        'Privileged write to update onboarding completion flags for an employee. Restricted to hr_admin/it_admin and requires peer human approval.',
      inputSchema: {
        target_employee_id: z
          .string()
          .trim()
          .min(3)
          .max(64)
          .describe('Target employee UUID whose onboarding record is being updated.'),
        status: z
          .enum(['in_progress', 'completed', 'blocked'])
          .optional()
          .describe('New onboarding workflow status.'),
        laptop_provisioned: z.boolean().optional(),
        accounts_provisioned: z.boolean().optional(),
        policy_acknowledged: z.boolean().optional(),
        expected_version: z
          .number()
          .int()
          .min(1)
          .describe('Optimistic concurrency version of the onboarding record.'),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (args) => callFirewall('hr_update_onboarding_status', args),
  );

  server.registerTool(
    'hr_get_onboarding_status',
    {
      title: 'Inspect Onboarding Record & Department Requirements',
      description:
        'Read-only inspection of an employee onboarding record, department baseline access requirements, missing items, and related tickets.',
      inputSchema: {
        target_employee_identifier: z
          .string()
          .trim()
          .min(3)
          .max(64)
          .optional()
          .describe('Target employee code (e.g. NXR-0085) or UUID; defaults to authenticated caller.'),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => callFirewall('hr_get_onboarding_status', args),
  );

  server.registerTool(
    'hr_provision_onboarding_resources',
    {
      title: 'Provision Approved Onboarding Resources (HR/IT Admin + HITL)',
      description:
        'Provision missing workstation/account onboarding flags and starter department grants for an onboarding employee. Requires HITL approval and reports partial failures cleanly.',
      inputSchema: {
        target_employee_id: z
          .string()
          .trim()
          .min(3)
          .max(64)
          .describe('Target employee code (e.g. NXR-0085) or UUID.'),
        expected_version: z
          .number()
          .int()
          .min(1)
          .describe('Optimistic concurrency version of the OnboardingRecord.'),
        provision_laptop: z.boolean().default(true),
        provision_accounts: z.boolean().default(true),
        grant_department_resources: z.boolean().default(true),
        simulate_unavailable_resource: z
          .string()
          .trim()
          .max(120)
          .optional()
          .describe('Optional dev/test-only resource slug to simulate partial provisioning failure.'),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
    },
    async (args) => callFirewall('hr_provision_onboarding_resources', args),
  );

  return server;
}

startMcpHttpListener({
  serviceName: SERVER_NAME,
  host: HOST,
  port: PORT,
  onMcpPost: async (req, res, body) => {
    const mcpServer = createHrMcpServer(req.headers);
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
