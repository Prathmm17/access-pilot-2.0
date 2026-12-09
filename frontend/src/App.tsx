import React, { useEffect, useState } from 'react';
import { MotionConfig, motion } from 'framer-motion';
import {
  Activity,
  Bot,
  ClipboardList,
  GitBranch,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Radar,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  X,
} from 'lucide-react';
import { LoginView } from './components/LoginView';
import { StatusBadge } from './components/ui';
import { api } from './lib/api';
import { ApprovalCenter } from './screens/ApprovalCenter';
import { AuditAndEval } from './screens/AuditAndEval';
import { ExecutionGraph } from './screens/ExecutionGraph';
import { MissionControl } from './screens/MissionControl';
import { RadarAndIncidents } from './screens/RadarAndIncidents';
import { RequestCenter } from './screens/RequestCenter';
import { RoleDashboard } from './screens/RoleDashboard';
import { ShadowAndGuardian } from './screens/ShadowAndGuardian';
import { TimeMachineAndProof } from './screens/TimeMachineAndProof';
import type { Employee, EnvironmentInfo } from './types/api';

type NavKey =
  | 'dashboard'
  | 'requests'
  | 'mission'
  | 'graph'
  | 'approvals'
  | 'governance'
  | 'radar'
  | 'timemachine'
  | 'audit';

interface NavItem {
  key: NavKey;
  label: string;
  subtitle: string;
  icon: React.ReactNode;
}

const NAV_ITEMS: NavItem[] = [
  {
    key: 'dashboard',
    label: 'Role Dashboard',
    subtitle: 'Access, leave & tickets',
    icon: <LayoutDashboard className="h-4 w-4" />,
  },
  {
    key: 'requests',
    label: 'Request Center',
    subtitle: 'Self-service & agent intake',
    icon: <ClipboardList className="h-4 w-4" />,
  },
  {
    key: 'mission',
    label: 'Mission Control',
    subtitle: 'Live TrueForge SSE runtime',
    icon: <Terminal className="h-4 w-4" />,
  },
  {
    key: 'graph',
    label: 'Execution Graph',
    subtitle: 'DAG, sub-agents & steps',
    icon: <GitBranch className="h-4 w-4" />,
  },
  {
    key: 'approvals',
    label: 'Approval Center',
    subtitle: 'HITL bridges & RBAC gate',
    icon: <ShieldCheck className="h-4 w-4" />,
  },
  {
    key: 'governance',
    label: 'Shadow & Guardian',
    subtitle: 'Diffs, risk & Policy Firewall',
    icon: <Bot className="h-4 w-4" />,
  },
  {
    key: 'radar',
    label: 'Radar & Incidents',
    subtitle: 'Proactive scan & RCA',
    icon: <Radar className="h-4 w-4" />,
  },
  {
    key: 'timemachine',
    label: 'Time Machine & Proof',
    subtitle: 'Rollback & SHA-256 receipts',
    icon: <History className="h-4 w-4" />,
  },
  {
    key: 'audit',
    label: 'Audit & Evaluation',
    subtitle: 'Compliance & telemetry',
    icon: <Activity className="h-4 w-4" />,
  },
];

const TOKEN_STORAGE_KEY = 'accesspilot.session.jwt';

export const App: React.FC = () => {
  const [token, setToken] = useState<string | null>(() => {
    try {
      return window.sessionStorage.getItem(TOKEN_STORAGE_KEY);
    } catch {
      return null;
    }
  });
  const [user, setUser] = useState<Employee | null>(null);
  const [envInfo, setEnvInfo] = useState<EnvironmentInfo | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [bootingSession, setBootingSession] = useState(Boolean(token));
  const [authError, setAuthError] = useState<string | null>(null);

  const [activeNav, setActiveNav] = useState<NavKey>(() => {
    const hash = window.location.hash.replace('#', '') as NavKey;
    return NAV_ITEMS.some((i) => i.key === hash) ? hash : 'dashboard';
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [queuedPrompt, setQueuedPrompt] = useState<string | undefined>(undefined);
  const [graphSessionId, setGraphSessionId] = useState<string | undefined>(undefined);

  useEffect(() => {
    void api
      .getEnvironment()
      .then(setEnvInfo)
      .catch(() => {
        setEnvInfo({ app_env: 'unknown', demo_controls_enabled: false, company: 'AccessPilot Enterprise' });
      });
  }, []);

  useEffect(() => {
    if (!token) return;
    let active = true;
    void api
      .me(token)
      .then((me) => {
        if (!active) return;
        setUser(me);
      })
      .catch(() => {
        if (!active) return;
        try {
          window.sessionStorage.removeItem(TOKEN_STORAGE_KEY);
        } catch {
          // Ignore storage error
        }
        setToken(null);
        setUser(null);
      })
      .finally(() => {
        if (active) setBootingSession(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileMenuOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mobileMenuOpen]);

  const navigate = (key: NavKey) => {
    setActiveNav(key);
    setMobileMenuOpen(false);
    try {
      window.location.hash = `#${key}`;
    } catch {
      // Ignore hash write failures
    }
  };

  const handleLogin = async (email: string, password: string) => {
    setAuthLoading(true);
    setAuthError(null);
    try {
      const res = await api.login(email, password);
      try {
        window.sessionStorage.setItem(TOKEN_STORAGE_KEY, res.access_token);
      } catch {
        // Ignore storage errors
      }
      setToken(res.access_token);
      setUser(res.user);
      navigate('dashboard');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = () => {
    try {
      window.sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    } catch {
      // Ignore
    }
    setToken(null);
    setUser(null);
    setQueuedPrompt(undefined);
  };

  const launchAgentPrompt = (promptText: string) => {
    setQueuedPrompt(promptText);
    navigate('mission');
  };

  if (bootingSession) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-surface-base text-xs text-text-secondary">
        Verifying authenticated enterprise session...
      </div>
    );
  }

  if (!token || !user) {
    return (
      <MotionConfig reducedMotion="user">
        <LoginView
          envInfo={envInfo}
          loading={authLoading}
          error={authError}
          onLogin={(email, password) => handleLogin(email, password)}
        />
      </MotionConfig>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:bg-accent-teal focus:px-3 focus:py-1.5 focus:text-xs focus:font-semibold focus:text-surface-base"
      >
        Skip to main content
      </a>
      <div className="flex min-h-screen bg-surface-base text-text-primary">
        {/* Desktop Sidebar */}
        <aside
          aria-label="Primary navigation"
          className="hidden w-64 shrink-0 flex-col border-r border-border-subtle bg-surface-panel lg:flex"
        >
          <div className="border-b border-border-subtle px-4 py-4">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded border border-accent-teal/40 bg-accent-teal/10 text-accent-teal">
                <ShieldAlert className="h-4 w-4" />
              </div>
              <div>
                <p className="text-sm font-semibold tracking-tight text-text-primary">AccessPilot AI</p>
                <p className="font-mono text-[10px] uppercase tracking-wider text-accent-teal">
                  TrueForge Mission Control
                </p>
              </div>
            </div>
          </div>

          <nav className="flex-1 space-y-1 overflow-y-auto px-2.5 py-3">
            {NAV_ITEMS.map((item) => {
              const active = activeNav === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => navigate(item.key)}
                  aria-current={active ? 'page' : undefined}
                  className={`flex w-full items-center gap-2.5 rounded border px-2.5 py-2 text-left transition focus-ring ${
                    active
                      ? 'border-accent-teal/50 bg-surface-elevated text-text-primary'
                      : 'border-transparent text-text-secondary hover:bg-surface-raised hover:text-text-primary'
                  }`}
                >
                  <span className={active ? 'text-accent-teal' : 'text-text-muted'}>{item.icon}</span>
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold">{item.label}</p>
                    <p className="truncate text-[10px] text-text-muted">{item.subtitle}</p>
                  </div>
                </button>
              );
            })}
          </nav>

          <div className="border-t border-border-subtle p-3">
            <div className="rounded border border-border-subtle bg-surface-base/70 p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-xs font-semibold text-text-primary">{user.full_name}</span>
                <StatusBadge label={user.role} tone="teal" />
              </div>
              <p className="mt-1 truncate font-mono text-[10px] text-text-muted">
                {user.employee_code} • {user.email}
              </p>
              <button
                type="button"
                onClick={handleLogout}
                className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded border border-border-default bg-surface-panel py-1 text-[11px] font-medium text-text-secondary hover:border-status-red/50 hover:text-status-red focus-ring"
              >
                <LogOut className="h-3 w-3" />
                Sign Out
              </button>
            </div>
          </div>
        </aside>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-40 flex lg:hidden" role="dialog" aria-modal="true" aria-label="Mobile Navigation">
            <div className="flex w-72 flex-col border-r border-border-default bg-surface-panel p-4">
              <div className="mb-4 flex items-center justify-between">
                <span className="text-sm font-semibold text-text-primary">AccessPilot Navigation</span>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Close navigation menu"
                  className="rounded p-1 text-text-secondary hover:text-text-primary focus-ring"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <nav className="flex-1 space-y-1 overflow-y-auto" aria-label="Mobile sections">
                {NAV_ITEMS.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => navigate(item.key)}
                    aria-current={activeNav === item.key ? 'page' : undefined}
                    className={`flex w-full items-center gap-2.5 rounded px-2.5 py-2 text-left text-xs focus-ring ${
                      activeNav === item.key
                        ? 'bg-surface-elevated font-semibold text-accent-teal'
                        : 'text-text-secondary hover:text-text-primary'
                    }`}
                  >
                    {item.icon}
                    {item.label}
                  </button>
                ))}
              </nav>
              <div className="mt-4 border-t border-border-subtle pt-3">
                <p className="truncate text-xs font-semibold text-text-primary">{user.full_name}</p>
                <p className="mt-0.5 truncate font-mono text-[10px] text-text-muted">
                  {user.employee_code} ({user.role})
                </p>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded border border-border-default bg-surface-base py-1.5 text-xs font-medium text-text-secondary hover:border-status-red/50 hover:text-status-red focus-ring"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign Out
                </button>
              </div>
            </div>
            <button
              type="button"
              aria-label="Close overlay"
              onClick={() => setMobileMenuOpen(false)}
              className="flex-1 bg-black/60"
            />
          </div>
        )}

        {/* Main Content Workspace */}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex items-center justify-between border-b border-border-subtle bg-surface-panel/80 px-4 py-2.5 lg:px-6">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Open navigation menu"
                className="rounded border border-border-default p-1.5 text-text-secondary lg:hidden focus-ring"
              >
                <Menu className="h-4 w-4" />
              </button>
              <div className="flex items-center gap-2 text-xs text-text-secondary">
                <span className="font-mono text-text-muted">{envInfo?.company ?? 'AccessPilot Enterprise'}</span>
                <span className="text-border-strong">/</span>
                <span className="font-semibold text-text-primary">
                  {NAV_ITEMS.find((i) => i.key === activeNav)?.label}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              {envInfo?.demo_controls_enabled ? (
                <StatusBadge label={`ENV: ${envInfo.app_env.toUpperCase()} (SYNTHETIC)`} tone="amber" />
              ) : (
                <StatusBadge label={`ENV: ${(envInfo?.app_env ?? 'prod').toUpperCase()}`} tone="teal" />
              )}
              <span className="hidden font-mono text-[11px] text-text-muted sm:inline">
                {user.employee_code} ({user.role})
              </span>
            </div>
          </header>

          <main id="main-content" tabIndex={-1} className="flex-1 overflow-y-auto px-4 py-6 lg:px-8 focus:outline-none">
            <motion.div
              key={activeNav}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.16 }}
              className="mx-auto max-w-[1440px]"
            >
              {activeNav === 'dashboard' && (
                <RoleDashboard
                  token={token}
                  user={user}
                  onNavigate={(screen) => navigate(screen as NavKey)}
                />
              )}
              {activeNav === 'requests' && (
                <RequestCenter
                  token={token}
                  user={user}
                  onLaunchAgentPrompt={launchAgentPrompt}
                />
              )}
              {activeNav === 'mission' && (
                <MissionControl
                  token={token}
                  user={user}
                  envInfo={envInfo}
                  initialPrompt={queuedPrompt}
                  onConsumeInitialPrompt={() => setQueuedPrompt(undefined)}
                  onOpenGraph={(sid) => {
                    setGraphSessionId(sid);
                    navigate('graph');
                  }}
                  onOpenApprovals={() => navigate('approvals')}
                />
              )}
              {activeNav === 'graph' && (
                <ExecutionGraph token={token} initialSessionId={graphSessionId} />
              )}
              {activeNav === 'approvals' && <ApprovalCenter token={token} user={user} />}
              {activeNav === 'governance' && <ShadowAndGuardian token={token} user={user} />}
              {activeNav === 'radar' && (
                <RadarAndIncidents
                  token={token}
                  user={user}
                  onOpenMissionControlWithPrompt={launchAgentPrompt}
                />
              )}
              {activeNav === 'timemachine' && <TimeMachineAndProof token={token} user={user} />}
              {activeNav === 'audit' && <AuditAndEval token={token} user={user} />}
            </motion.div>
          </main>
        </div>
      </div>
    </MotionConfig>
  );
};

export default App;
