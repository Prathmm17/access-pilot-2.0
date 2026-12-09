import { AnimatePresence, motion } from 'framer-motion';
import {
  Activity,
  Bot,
  CalendarDays,
  ClipboardList,
  CornerDownLeft,
  GitBranch,
  History,
  Home,
  KeyRound,
  LayoutDashboard,
  LogOut,
  Radar,
  Search,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Ticket,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Employee } from '../types/api';
import { Kbd } from './ui';

export interface PaletteCommand {
  id: string;
  category: 'AI Commands' | 'Navigation' | 'Workflows & Governance' | 'Session';
  label: string;
  description: string;
  shortcut?: string;
  keywords: string[];
  icon: React.ReactNode;
  run: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  user: Employee;
  onNavigate: (nav: string, subTab?: 'access' | 'leave' | 'ticket') => void;
  onLaunchPrompt: (prompt: string) => void;
  onLogout: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  user,
  onNavigate,
  onLaunchPrompt,
  onLogout,
}) => {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const canApprove = ['manager', 'hr_admin', 'it_admin'].includes(user.role);
  const canRadar = ['it_admin', 'hr_admin', 'manager', 'auditor'].includes(user.role);
  const canAudit = ['auditor', 'it_admin', 'hr_admin'].includes(user.role);

  const commands = useMemo<PaletteCommand[]>(() => {
    const list: PaletteCommand[] = [
      // AI Commands
      {
        id: 'ai-leave',
        category: 'AI Commands',
        label: 'Request Leave via TrueForge Agent',
        description: 'Check POL-HR-LEAVE balances and pause for manager HITL approval',
        keywords: ['leave', 'pto', 'vacation', 'hr', 'agent'],
        icon: <CalendarDays className="h-4 w-4 text-[#FF625D]" />,
        run: () =>
          onLaunchPrompt(
            'Check my leave balance and POL-HR-LEAVE policy, then prepare a 2-day annual leave request with HITL approval.',
          ),
      },
      {
        id: 'ai-access',
        category: 'AI Commands',
        label: 'Request Temporary Repository Access',
        description: 'Run Shadow simulation, Guardian review & Policy Firewall approval gate',
        keywords: ['access', 'permission', 'repo', 'git', 'grant', 'security'],
        icon: <KeyRound className="h-4 w-4 text-[#FF625D]" />,
        run: () =>
          onLaunchPrompt(
            'I need temporary 8-hour read access to nexora/core-api. Verify POL-IT-ACCESS, run Shadow simulation, and pause for HITL approval.',
          ),
      },
      {
        id: 'ai-ticket',
        category: 'AI Commands',
        label: 'Diagnose IT Issue & Open Ticket',
        description: 'Triage VPN, SSO, or hardware issues across Nexora Ticketing MCP',
        keywords: ['ticket', 'vpn', 'mfa', 'sso', 'helpdesk', 'it'],
        icon: <Ticket className="h-4 w-4 text-[#FF625D]" />,
        run: () =>
          onLaunchPrompt(
            'Check my current open IT tickets via ticketing_list_my_tickets and summarize their status cleanly.',
          ),
      },
    ];

    if (canRadar) {
      list.push({
        id: 'ai-incident',
        category: 'AI Commands',
        label: 'Run Incident Correlation & Service Check',
        description: 'Analyze open incident clusters and degraded enterprise services',
        keywords: ['incident', 'rca', 'rootcause', 'outage', 'health'],
        icon: <Radar className="h-4 w-4 text-[#FF625D]" />,
        run: () =>
          onLaunchPrompt(
            'Analyze current enterprise service health and recent IT incidents without making unverified root-cause claims.',
          ),
      });
    }

    // Navigation
    list.push(
      {
        id: 'nav-home',
        category: 'Navigation',
        label: 'Command Home',
        description: 'Command-first launcher, quick actions & live status',
        shortcut: 'G H',
        keywords: ['home', 'launcher', 'start', 'command'],
        icon: <Home className="h-4 w-4 text-[#929299]" />,
        run: () => onNavigate('home'),
      },
      {
        id: 'nav-mission',
        category: 'Navigation',
        label: 'Mission Control (AI Workspace)',
        description: 'Live TrueForge conversation, SSE execution timeline & HITL checkpoints',
        shortcut: 'G M',
        keywords: ['mission', 'control', 'chat', 'ai', 'agent', 'trueforge', 'sse'],
        icon: <Terminal className="h-4 w-4 text-[#929299]" />,
        run: () => onNavigate('mission'),
      },
      {
        id: 'nav-dashboard',
        category: 'Navigation',
        label: 'Role Dashboard',
        description: 'Scoped entitlements, infrastructure health & workflow activity',
        shortcut: 'G D',
        keywords: ['dashboard', 'overview', 'telemetry', 'role'],
        icon: <LayoutDashboard className="h-4 w-4 text-[#929299]" />,
        run: () => onNavigate('dashboard'),
      },
      {
        id: 'nav-requests',
        category: 'Navigation',
        label: 'Request Center',
        description: 'Direct Access, Leave & IT Ticket workflows with Shadow preflight',
        shortcut: 'G R',
        keywords: ['request', 'center', 'access', 'leave', 'ticket'],
        icon: <ClipboardList className="h-4 w-4 text-[#929299]" />,
        run: () => onNavigate('requests'),
      },
      {
        id: 'nav-graph',
        category: 'Navigation',
        label: 'Execution Graph',
        description: 'Interactive DAG topology, sub-agent threads & trace export',
        shortcut: 'G G',
        keywords: ['graph', 'dag', 'topology', 'trace', 'subagent'],
        icon: <GitBranch className="h-4 w-4 text-[#929299]" />,
        run: () => onNavigate('graph'),
      },
      {
        id: 'nav-approvals',
        category: 'Navigation',
        label: 'Approval Center',
        description: 'HITL TrueForge bridges, self-approval firewall & domain queue',
        shortcut: 'G A',
        keywords: ['approval', 'hitl', 'bridge', 'approve', 'reject'],
        icon: <ShieldCheck className="h-4 w-4 text-[#929299]" />,
        run: () => onNavigate('approvals'),
      },
      {
        id: 'nav-governance',
        category: 'Navigation',
        label: 'Shadow & Guardian',
        description: 'Blast-radius simulation diffs & TrueForge Guardian advisory',
        shortcut: 'G S',
        keywords: ['shadow', 'guardian', 'policy', 'firewall', 'risk', 'diff'],
        icon: <Bot className="h-4 w-4 text-[#929299]" />,
        run: () => onNavigate('governance'),
      },
      {
        id: 'nav-radar',
        category: 'Navigation',
        label: 'Radar & Incidents',
        description: 'Problem Radar detection & RootCause correlation',
        shortcut: 'G I',
        keywords: ['radar', 'incident', 'rootcause', 'alerts', 'health'],
        icon: <Radar className="h-4 w-4 text-[#929299]" />,
        run: () => onNavigate('radar'),
      },
      {
        id: 'nav-timemachine',
        category: 'Navigation',
        label: 'Time Machine & Proof',
        description: 'Compensating rollback console & SHA-256 Proof-of-Work receipts',
        shortcut: 'G T',
        keywords: ['time', 'machine', 'rollback', 'proof', 'receipt', 'sha256'],
        icon: <History className="h-4 w-4 text-[#929299]" />,
        run: () => onNavigate('timemachine'),
      },
      {
        id: 'nav-audit',
        category: 'Navigation',
        label: 'Audit & Evaluation',
        description: 'Audit logs, benchmark evaluation suites & CSV/JSON exports',
        shortcut: 'G E',
        keywords: ['audit', 'evaluation', 'benchmark', 'csv', 'json', 'compliance'],
        icon: <Activity className="h-4 w-4 text-[#929299]" />,
        run: () => onNavigate('audit'),
      },
    );

    // Workflows & Governance (RBAC aware)
    list.push(
      {
        id: 'wf-access-form',
        category: 'Workflows & Governance',
        label: 'Submit Direct Access Request',
        description: 'Open Request Center on Access Request tab',
        keywords: ['access', 'repo', 'slack', 'dashboard'],
        icon: <KeyRound className="h-4 w-4 text-emerald-400" />,
        run: () => onNavigate('requests', 'access'),
      },
      {
        id: 'wf-leave-form',
        category: 'Workflows & Governance',
        label: 'Submit Leave Request',
        description: 'Open Request Center on Leave Request tab',
        keywords: ['leave', 'holiday', 'sick', 'annual'],
        icon: <CalendarDays className="h-4 w-4 text-emerald-400" />,
        run: () => onNavigate('requests', 'leave'),
      },
      {
        id: 'wf-ticket-form',
        category: 'Workflows & Governance',
        label: 'Create IT Support Ticket',
        description: 'Open Request Center on IT Ticket tab',
        keywords: ['ticket', 'support', 'bug', 'issue'],
        icon: <Ticket className="h-4 w-4 text-emerald-400" />,
        run: () => onNavigate('requests', 'ticket'),
      },
    );

    if (canApprove) {
      list.push({
        id: 'wf-review-approvals',
        category: 'Workflows & Governance',
        label: 'Review Pending HITL Approvals',
        description: `Authorized for ${user.role}: decide pending TrueForge bridges`,
        keywords: ['review', 'approve', 'hitl', 'pending'],
        icon: <ShieldAlert className="h-4 w-4 text-amber-400" />,
        run: () => onNavigate('approvals'),
      });
    }

    if (canAudit) {
      list.push({
        id: 'wf-audit-export',
        category: 'Workflows & Governance',
        label: 'Inspect Organization Audit Log',
        description: `Authorized for ${user.role}: filter & export CSV/JSON evidence`,
        keywords: ['audit', 'export', 'csv', 'logs'],
        icon: <Activity className="h-4 w-4 text-sky-400" />,
        run: () => onNavigate('audit'),
      });
    }

    list.push({
      id: 'session-logout',
      category: 'Session',
      label: 'Sign Out',
      description: `End active JWT session for ${user.employee_code} (${user.role})`,
      keywords: ['logout', 'sign out', 'exit', 'switch'],
      icon: <LogOut className="h-4 w-4 text-[#FF625D]" />,
      run: onLogout,
    });

    return list;
  }, [user, canApprove, canRadar, canAudit, onNavigate, onLaunchPrompt, onLogout]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return commands;
    return commands.filter(
      (cmd) =>
        cmd.label.toLowerCase().includes(q) ||
        cmd.description.toLowerCase().includes(q) ||
        cmd.category.toLowerCase().includes(q) ||
        cmd.keywords.some((k) => k.includes(q)),
    );
  }, [commands, query]);

  const grouped = useMemo(() => {
    const map = new Map<PaletteCommand['category'], Array<{ cmd: PaletteCommand; flatIdx: number }>>();
    filtered.forEach((cmd, idx) => {
      const existing = map.get(cmd.category) ?? [];
      existing.push({ cmd, flatIdx: idx });
      map.set(cmd.category, existing);
    });
    return Array.from(map.entries());
  }, [filtered]);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIndex(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  useEffect(() => {
    if (selectedIndex >= filtered.length) {
      setSelectedIndex(0);
    }
  }, [filtered.length, selectedIndex]);

  useEffect(() => {
    const el = itemRefs.current[selectedIndex];
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [selectedIndex]);

  const executeSelected = (idx: number) => {
    const target = filtered[idx];
    if (!target) return;
    onClose();
    target.run();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (filtered.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev + 1) % filtered.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) => (prev - 1 + filtered.length) % filtered.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      executeSelected(selectedIndex);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4"
          role="dialog"
          aria-modal="true"
          aria-label="Global Command Palette"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/65"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.98, y: -6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.98, y: -6 }}
            transition={{ duration: 0.15, ease: 'easeOut' }}
            onKeyDown={handleKeyDown}
            className="relative z-10 w-full max-w-[640px] overflow-hidden rounded-xl border border-[#303034] bg-[#1D1D21] shadow-raycast"
          >
            {/* Search Input */}
            <div className="flex items-center gap-3 border-b border-[#303034] px-4 py-3">
              <Search className="h-4 w-4 text-[#929299] shrink-0" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setSelectedIndex(0);
                }}
                placeholder="Type a command, route, or AI action..."
                aria-label="Search commands"
                className="flex-1 bg-transparent text-sm text-[#F5F5F5] placeholder:text-[#6E6E77] focus:outline-none"
              />
              <Kbd>ESC</Kbd>
            </div>

            {/* Results List */}
            <div className="max-h-[380px] overflow-y-auto p-2">
              {filtered.length === 0 ? (
                <div className="py-10 text-center">
                  <p className="text-xs font-medium text-[#F5F5F5]">No matching commands</p>
                  <p className="mt-1 text-[11px] text-[#929299]">
                    Press Enter from Command Home to dispatch a free-form prompt to TrueForge AI.
                  </p>
                </div>
              ) : (
                grouped.map(([category, items]) => (
                  <div key={category} className="mb-2 last:mb-0">
                    <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#6E6E77]">
                      {category}
                    </div>
                    <div className="space-y-0.5">
                      {items.map(({ cmd, flatIdx }) => {
                        const active = flatIdx === selectedIndex;
                        return (
                          <button
                            key={cmd.id}
                            ref={(el) => {
                              itemRefs.current[flatIdx] = el;
                            }}
                            type="button"
                            onMouseEnter={() => setSelectedIndex(flatIdx)}
                            onClick={() => executeSelected(flatIdx)}
                            aria-selected={active}
                            className={`flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-2 text-left transition-colors duration-100 ${
                              active ? 'bg-[#252529] text-[#F5F5F5]' : 'text-[#929299] hover:bg-[#252529]/60'
                            }`}
                          >
                            <div className="flex min-w-0 items-center gap-2.5">
                              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[#303034] bg-[#111113]">
                                {cmd.icon}
                              </span>
                              <div className="min-w-0">
                                <p className="truncate text-xs font-medium text-[#F5F5F5]">{cmd.label}</p>
                                <p className="truncate text-[11px] text-[#929299]">{cmd.description}</p>
                              </div>
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                              {cmd.shortcut && <Kbd>{cmd.shortcut}</Kbd>}
                              {active && <CornerDownLeft className="h-3.5 w-3.5 text-[#FF625D]" />}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Footer Hints */}
            <div className="flex items-center justify-between border-t border-[#303034] bg-[#111113]/80 px-4 py-2 text-[11px] text-[#6E6E77]">
              <div className="flex items-center gap-3">
                <span className="inline-flex items-center gap-1">
                  <Kbd>↑</Kbd>
                  <Kbd>↓</Kbd>
                  Navigate
                </span>
                <span className="inline-flex items-center gap-1">
                  <Kbd>↵</Kbd>
                  Select
                </span>
              </div>
              <span className="font-mono text-[10px] text-[#929299]">
                Role: {user.role}
              </span>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
