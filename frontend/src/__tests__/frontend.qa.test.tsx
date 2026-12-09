import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CommandPalette } from '../components/CommandPalette';
import { LoginView } from '../components/LoginView';
import { statusTone } from '../components/ui';
import * as apiModule from '../lib/api';
import { ApprovalCenter } from '../screens/ApprovalCenter';
import { AuditAndEval } from '../screens/AuditAndEval';
import { CommandHome } from '../screens/CommandHome';
import { MissionControl } from '../screens/MissionControl';
import { RequestCenter } from '../screens/RequestCenter';
import type { Employee, FirewallBridge } from '../types/api';

const EMPLOYEE_USER: Employee = {
  id: 'emp-uuid-0020',
  employee_code: 'NXR-0020',
  email: 'employee.demo@nexora.example',
  full_name: 'Kabir Verma',
  role: 'employee',
  status: 'active',
  title: 'Software Engineer II',
  department_id: 'dept-eng',
  manager_id: 'mgr-uuid-0002',
  location: 'Bengaluru',
  joined_at: '2025-01-10T00:00:00Z',
};

const IT_ADMIN_USER: Employee = {
  id: 'it-uuid-0012',
  employee_code: 'NXR-0012',
  email: 'it.admin@nexora.example',
  full_name: 'Rohan Kulkarni',
  role: 'it_admin',
  status: 'active',
  title: 'Lead IT Systems Administrator',
  department_id: 'dept-plat',
  manager_id: null,
  location: 'Bengaluru',
  joined_at: '2023-05-01T00:00:00Z',
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('AccessPilot Frontend QA Unit Suite', () => {
  it('hides synthetic demo persona helpers outside authorized demo environments', () => {
    render(
      <LoginView
        envInfo={{ app_env: 'production', demo_controls_enabled: false, company: 'Nexora Technologies' }}
        loading={false}
        error={null}
        onLogin={vi.fn(async () => {})}
      />,
    );
    expect(screen.queryByText(/SYNTHETIC DEMO ENVIRONMENT ONLY/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Demo credential helpers are disabled/i)).toBeInTheDocument();
  });

  it('populates login inputs when a synthetic demo persona is clicked in dev mode', () => {
    render(
      <LoginView
        envInfo={{ app_env: 'development', demo_controls_enabled: true, company: 'Nexora Technologies' }}
        loading={false}
        error={null}
        onLogin={vi.fn(async () => {})}
      />,
    );
    expect(screen.getByText(/SYNTHETIC DEMO ENVIRONMENT ONLY/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /IT Admin \(NXR-0012\)/i }));
    expect((screen.getByLabelText(/Enterprise Email/i) as HTMLInputElement).value).toBe('it.admin@nexora.example');
  });

  it('enforces self-approval block and single-flight click guard in ApprovalCenter', async () => {
    const selfBridge: FirewallBridge = {
      id: 'br-self-1',
      operation_id: 'op-self-1',
      trueforge_session_id: 'sess-1',
      trueforge_turn_id: 'turn-1',
      trueforge_thread_id: 'thr-1',
      trueforge_tool_call_id: 'tc-1',
      requester_id: IT_ADMIN_USER.id,
      mcp_server: 'nexora-it-access-mcp',
      tool_name: 'it_request_permission',
      resource_type: 'repo',
      resource_id: 'nexora/core-api',
      params_hash: 'abcdef0123456789abcdef',
      policy_code: 'POL-IT-ACCESS',
      policy_version: 'v1.2',
      required_role: 'it_admin',
      status: 'pending',
      approver_id: null,
      decision_reason: null,
      expires_at: '2026-12-10T00:00:00Z',
      decided_at: null,
      consumed_at: null,
      version: 1,
      created_at: '2026-12-08T00:00:00Z',
    };
    const peerBridge: FirewallBridge = {
      ...selfBridge,
      id: 'br-peer-2',
      operation_id: 'op-peer-2',
      requester_id: EMPLOYEE_USER.id,
      resource_id: 'nexora/infra-terraform',
    };

    vi.spyOn(apiModule.api, 'listBridges').mockResolvedValue([selfBridge, peerBridge]);
    vi.spyOn(apiModule.api, 'listApprovals').mockResolvedValue([]);

    let resolveDecide!: () => void;
    const decideSpy = vi.spyOn(apiModule.gatewayApi, 'decideBridge').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveDecide = () => resolve({ data: { bridge: { ...peerBridge, status: 'approved' }, trueforge_resume: {} } });
        }),
    );

    render(<ApprovalCenter token="tok" user={IT_ADMIN_USER} />);

    await screen.findByText(/Self-approval forbidden by Policy Firewall/i);
    const approveBtn = await screen.findByRole('button', { name: /Approve & Resume/i });
    fireEvent.click(approveBtn);
    fireEvent.click(approveBtn);

    expect(decideSpy).toHaveBeenCalledTimes(1);
    await act(async () => {
      resolveDecide();
    });
  });

  it('prevents duplicate ticket submission on rapid double-click in RequestCenter', async () => {
    vi.spyOn(apiModule.api, 'listRepos').mockResolvedValue([]);
    vi.spyOn(apiModule.api, 'listChannels').mockResolvedValue([]);
    vi.spyOn(apiModule.api, 'listDashboards').mockResolvedValue([]);
    vi.spyOn(apiModule.api, 'listPermissions').mockResolvedValue([]);
    vi.spyOn(apiModule.api, 'listLeaveBalances').mockResolvedValue([]);
    vi.spyOn(apiModule.api, 'listLeaveRequests').mockResolvedValue([]);
    vi.spyOn(apiModule.api, 'listTickets').mockResolvedValue([]);

    let resolveTicket!: () => void;
    const createSpy = vi.spyOn(apiModule.api, 'createTicket').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveTicket = () =>
            resolve({
              id: 't1',
              ticket_code: 'TKT-9001',
              operation_id: 'op-tkt',
              requester_id: EMPLOYEE_USER.id,
              assignee_id: null,
              category: 'vpn_network',
              priority: 'medium',
              status: 'open',
              title: 'VPN failure',
              description: 'Cannot connect to corporate VPN.',
              version: 1,
              created_at: '2026-12-08T00:00:00Z',
              updated_at: '2026-12-08T00:00:00Z',
            });
        }),
    );

    render(<RequestCenter token="tok" user={EMPLOYEE_USER} onLaunchAgentPrompt={vi.fn()} />);
    await screen.findByRole('button', { name: 'IT Ticket' });
    fireEvent.click(screen.getByRole('button', { name: 'IT Ticket' }));

    fireEvent.change(screen.getByPlaceholderText(/Concise summary of issue/i), {
      target: { value: 'VPN failure' },
    });
    fireEvent.change(screen.getByPlaceholderText(/Include symptoms/i), {
      target: { value: 'Cannot connect to corporate VPN.' },
    });

    const submitBtn = screen.getByRole('button', { name: /Submit IT Ticket/i });
    fireEvent.click(submitBtn);
    fireEvent.click(submitBtn);

    expect(createSpy).toHaveBeenCalledTimes(1);
    resolveTicket();
    await screen.findByText(/Created ticket TKT-9001/i);
  });

  it('restricts fault injection controls from employee role in MissionControl', async () => {
    vi.spyOn(apiModule.gatewayApi, 'listSessions').mockResolvedValue({ data: [] });
    vi.spyOn(apiModule.api, 'listBridges').mockResolvedValue([]);

    render(
      <MissionControl
        token="tok"
        user={EMPLOYEE_USER}
        envInfo={{ app_env: 'development', demo_controls_enabled: true, company: 'Nexora Technologies' }}
        onOpenGraph={vi.fn()}
        onOpenApprovals={vi.fn()}
      />,
    );

    await waitFor(() => {
      expect(screen.queryByLabelText(/Synthetic failure injection mode/i)).not.toBeInTheDocument();
    });
  });

  it('computes evaluation metrics from live API receipts and hides full audit from employees', async () => {
    vi.spyOn(apiModule.api, 'listBridges').mockResolvedValue([]);
    vi.spyOn(apiModule.api, 'listWorkflowPlans').mockResolvedValue([]);
    vi.spyOn(apiModule.api, 'listProofReceipts').mockResolvedValue([
      {
        receipt_code: 'POW-1',
        request_id: null,
        trueforge_session_id: 's1',
        policy_code: 'POL-IT-ACCESS',
        policy_version: 'v1',
        simulation_id: null,
        verification_result: 'verified',
        before_state: {},
        after_state: {},
        human_approval_evidence: [],
        operation_ids: ['op1'],
        errors: [],
        unresolved_actions: [],
        execution_time_ms: 120,
        receipt_hash: 'abc',
        created_at: '2026-12-08T00:00:00Z',
      },
      {
        receipt_code: 'POW-2',
        request_id: null,
        trueforge_session_id: 's2',
        policy_code: 'POL-IT-ACCESS',
        policy_version: 'v1',
        simulation_id: null,
        verification_result: 'mismatch',
        before_state: {},
        after_state: {},
        human_approval_evidence: [],
        operation_ids: ['op2'],
        errors: ['silent_noop'],
        unresolved_actions: [],
        execution_time_ms: 80,
        receipt_hash: 'def',
        created_at: '2026-12-08T00:00:00Z',
      },
    ]);
    vi.spyOn(apiModule.gatewayApi, 'getCapabilities').mockRejectedValue(new Error('offline'));
    vi.spyOn(apiModule.api, 'validateSkills').mockRejectedValue(new Error('offline'));
    vi.spyOn(apiModule.api, 'getLatestEvaluation').mockResolvedValue({
      available: false,
      report: null,
      reason: 'No report file found.',
    });

    render(<AuditAndEval token="tok" user={EMPLOYEE_USER} />);

    await screen.findByText('50%');
    expect(screen.getByText('100 ms')).toBeInTheDocument();
    expect(screen.getByText(/Full Audit Trail Restricted/i)).toBeInTheDocument();
    expect(screen.getByText(/Benchmark Report Unavailable/i)).toBeInTheDocument();
    expect(statusTone('verified')).toBe('teal');
    expect(statusTone('mismatch')).toBe('red');
  });

  it('renders benchmark suite summary when evaluation report is available', async () => {
    vi.spyOn(apiModule.api, 'listBridges').mockResolvedValue([]);
    vi.spyOn(apiModule.api, 'listWorkflowPlans').mockResolvedValue([]);
    vi.spyOn(apiModule.api, 'listProofReceipts').mockResolvedValue([]);
    vi.spyOn(apiModule.gatewayApi, 'getCapabilities').mockRejectedValue(new Error('offline'));
    vi.spyOn(apiModule.api, 'validateSkills').mockRejectedValue(new Error('offline'));
    vi.spyOn(apiModule.api, 'getLatestEvaluation').mockResolvedValue({
      available: true,
      reason: null,
      report: {
        report_version: '1.0.0',
        generated_at: '2026-12-08T12:00:00Z',
        dataset_counts: { total: 200 },
        split_counts: { dev: 100, held_out: 100 },
        execution_counts: { total: 200, pass: 200, fail: 0, blocked: 0, skipped: 0 },
        model_versions_observed: ['deterministic-backend-v1'],
        metrics_overall: {
          intent_classification_accuracy: 1,
          workflow_completion_rate: 1,
          policy_decision_correctness: 1,
          authorization_enforcement_rate: 1,
          tool_selection_correctness: 1,
          post_action_verification_correctness: 1,
          false_completion_claims_count: 0,
          failure_recovery_success_rate: 1,
          duplicate_side_effects_total: 0,
          latency_ms_mean: 62.1,
          latency_ms_p50: 37.0,
          latency_ms_p95: 150.3,
          active_execution_ms_mean: 54.8,
          hitl_wait_ms_mean: 24.3,
        },
        metrics_by_split: {},
        category_breakdown: [
          { category: 'access_management', total: 40, passed: 40, failed: 0, blocked: 0, skipped: 0 },
        ],
        stochastic_runs: [],
        chaos_checks: [{ check: 'runtime_restart_persistence', status: 'pass' }],
        limitations: [],
        results_count: 200,
      },
    });

    render(<AuditAndEval token="tok" user={EMPLOYEE_USER} />);

    await screen.findByText(/200 \/ 200 Pass/i);
    expect(screen.getByText('access_management')).toBeInTheDocument();
    expect(screen.getByText(/0 False Claims/i)).toBeInTheDocument();
  });

  it('filters CommandPalette actions by RBAC permissions and supports keyboard selection', () => {
    const onNavigate = vi.fn();
    const onClose = vi.fn();
    const onLaunch = vi.fn();

    const { rerender } = render(
      <CommandPalette
        open={true}
        onClose={onClose}
        user={EMPLOYEE_USER}
        onNavigate={onNavigate}
        onLaunchPrompt={onLaunch}
        onLogout={vi.fn()}
      />,
    );

    expect(screen.queryByText(/Review Pending HITL Approvals/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Inspect Organization Audit Log/i)).not.toBeInTheDocument();

    const searchInput = screen.getByLabelText(/Search commands/i);
    fireEvent.change(searchInput, { target: { value: 'Create IT Support Ticket' } });
    fireEvent.keyDown(searchInput, { key: 'Enter' });
    expect(onNavigate).toHaveBeenCalledWith('requests', 'ticket');
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(
      <CommandPalette
        open={true}
        onClose={onClose}
        user={IT_ADMIN_USER}
        onNavigate={onNavigate}
        onLaunchPrompt={onLaunch}
        onLogout={vi.fn()}
      />,
    );
    fireEvent.change(screen.getByLabelText(/Search commands/i), { target: { value: '' } });
    expect(screen.getByText(/Review Pending HITL Approvals/i)).toBeInTheDocument();
    expect(screen.getByText(/Inspect Organization Audit Log/i)).toBeInTheDocument();

    fireEvent.keyDown(screen.getByLabelText(/Search commands/i), { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('launches AI prompt from CommandHome without hiding runtime status', async () => {
    vi.spyOn(apiModule.api, 'listTickets').mockResolvedValue([]);
    vi.spyOn(apiModule.api, 'listPermissions').mockResolvedValue([]);
    vi.spyOn(apiModule.api, 'listApprovals').mockResolvedValue([]);
    vi.spyOn(apiModule.api, 'listBridges').mockResolvedValue([]);
    vi.spyOn(apiModule.api, 'listLeaveBalances').mockResolvedValue([]);
    vi.spyOn(apiModule.api, 'listServiceHealth').mockResolvedValue([]);
    vi.spyOn(apiModule.api, 'listProofReceipts').mockResolvedValue([]);
    vi.spyOn(apiModule.gatewayApi, 'getCapabilities').mockRejectedValue(new Error('offline'));

    const onLaunchPrompt = vi.fn();
    render(
      <CommandHome
        token="tok"
        user={EMPLOYEE_USER}
        envInfo={{ app_env: 'development', demo_controls_enabled: true, company: 'Nexora Technologies' }}
        onNavigate={vi.fn()}
        onLaunchAgentPrompt={onLaunchPrompt}
        onOpenPalette={vi.fn()}
      />,
    );

    await screen.findByText(/Welcome back, Kabir Verma/i);
    fireEvent.change(screen.getByLabelText(/Ask AccessPilot AI command bar/i), {
      target: { value: 'Grant temporary read access to nexora/core-api' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Run AI/i }));
    expect(onLaunchPrompt).toHaveBeenCalledWith('Grant temporary read access to nexora/core-api');
  });
});
