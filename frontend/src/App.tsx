import React, { useCallback, useEffect, useState } from 'react';
import { MotionConfig, motion } from 'framer-motion';
import {
  Activity,
  Bot,
  ClipboardList,
  GitBranch,
  History,
  Home,
  LayoutDashboard,
  LogOut,
  Menu,
  Radar,
  Search,
  ShieldCheck,
  Terminal,
  X,
} from 'lucide-react';
import { CommandPalette } from './components/CommandPalette';
import { LoginView } from './components/LoginView';
import { AccessPilotMark, Kbd, StatusBadge } from './components/ui';
import { api } from './lib/api';
import { ApprovalCenter } from './screens/ApprovalCenter';
import { AuditAndEval } from './screens/AuditAndEval';
import { CommandHome } from './screens/CommandHome';
import { ExecutionGraph } from './screens/ExecutionGraph';
import { MissionControl } from './screens/MissionControl';
import { RadarAndIncidents } from './screens/RadarAndIncidents';
import { RequestCenter } from './screens/RequestCenter';
import { RoleDashboard } from './screens/RoleDashboard';
import { ShadowAndGuardian } from './screens/ShadowAndGuardian';
import { TimeMachineAndProof } from './screens/TimeMachineAndProof';
import type { Employee, EnvironmentInfo } from './types/api';

type NavKey =
  | 'home'
  | 'mission'
  | 'dashboard'
  | 'requests'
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
    key: 'home',
    label: 'Command Home',
    subtitle: 'AI launcher & status',
    icon: <Home className="h-4 w-4" />,
  },
  {
    key: 'mission',
    label: 'Mission Control',
    subtitle: 'AI conversation & SSE',
    icon: <Terminal className="h-4 w-4" />,
  },
  {
    key: 'dashboard',
    label: 'Role Dashboard',
    subtitle: 'Access, leave & tickets',
    icon: <LayoutDashboard className="h-4 w-4" />,
  },
  {
    key: 'requests',
    label: 'Request Center',
    subtitle: 'Self-service intake',
    icon: <ClipboardList className="h-4 w-4" />,
  },
  {
    key: 'graph',
    label: 'Execution Graph',
    subtitle: 'DAG & sub-agent trace',
    icon: <GitBranch className="h-4 w-4" />,
  },
  {
    key: 'approvals',
    label: 'Approval Center',
    subtitle: 'HITL bridges & RBAC',
    icon: <ShieldCheck className="h-4 w-4" />,
  },
  {
    key: 'governance',
    label: 'Shadow & Guardian',
    subtitle: 'Diffs & Policy Firewall',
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
    subtitle: 'Logs & benchmarks',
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
    return NAV_ITEMS.some((i) => i.key === hash) ? hash : 'home';
  });
  const [requestSubTab, setRequestSubTab] = useState<'access' | 'leave' | 'ticket'>('access');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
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
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (token && user) {
          setPaletteOpen((prev) => !prev);
        }
      } else if (e.key === 'Escape' && mobileMenuOpen) {
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileMenuOpen, token, user]);

  const navigate = useCallback((key: NavKey, subTab?: 'access' | 'leave' | 'ticket') => {
    if (subTab) {
      setRequestSubTab(subTab);
    }
    setActiveNav(key);
    setMobileMenuOpen(false);
    try {
      window.location.hash = `#${key}`;
    } catch {
      // Ignore hash write failures
    }
  }, []);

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
      navigate('home');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = useCallback(() => {
    try {
      window.sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    } catch {
      // Ignore
    }
    setPaletteOpen(false);
    setMobileMenuOpen(false);
    setToken(null);
    setUser(null);
    setQueuedPrompt(undefined);
  }, []);

  const launchAgentPrompt = useCallback(
    (promptText: string) => {
      setQueuedPrompt(promptText);
      navigate('mission');
    },
    [navigate],
  );

  if (bootingSession) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#111113] text-xs text-[#929299]">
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
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-[#FF625D] focus:px-3 focus:py-1.5 focus:text-xs focus:font-semibold focus:text-white"
      >
        Skip to main content
      </a>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        user={user}
        onNavigate={(screen, subTab) => navigate(screen as NavKey, subTab)}
        onLaunchPrompt={launchAgentPrompt}
        onLogout={handleLogout}
      />

      <div className="flex h-screen overflow-hidden bg-[#111113] text-[#F5F5F5]">
        {/* Desktop Sidebar */}
        <aside
          aria-label="Primary navigation"
          className="hidden w-60 shrink-0 flex-col border-r border-[#303034] bg-[#1D1D21] lg:flex"
        >
          <div className="border-b border-[#303034] px-4 py-3.5">
            <div className="flex items-center gap-2.5">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#303034] bg-[#111113]">
                <AccessPilotMark className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <p className="text-[13px] font-semibold tracking-tight text-[#F5F5F5] truncate">
                  AccessPilot AI
                </p>
                <p className="font-mono text-[10px] uppercase tracking-wider text-[#929299] truncate">
                  TrueForge Command
                </p>
              </div>
            </div>
          </div>

          <nav className="flex-1 space-y-0.5 overflow-y-auto px-2 py-2.5">
            {NAV_ITEMS.map((item) => {
              const active = activeNav === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => navigate(item.key)}
                  aria-current={active ? 'page' : undefined}
                  className={`flex w-full items-center gap-2.5 rounded-lg border px-2.5 py-2 text-left transition-all duration-150 focus-ring ${
                    active
                      ? 'border-[#303034] bg-[#252529] text-[#F5F5F5]'
                      : 'border-transparent text-[#929299] hover:bg-[#252529]/50 hover:text-[#F5F5F5]'
                  }`}
                >
                  <span className={active ? 'text-[#FF625D]' : 'text-[#6E6E77]'}>{item.icon}</span>
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium">{item.label}</p>
                    <p className="truncate text-[10px] text-[#6E6E77]">{item.subtitle}</p>
                  </div>
                </button>
              );
            })}
          </nav>

          <div className="border-t border-[#303034] p-3">
            <div className="rounded-lg border border-[#303034] bg-[#111113] p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-xs font-medium text-[#F5F5F5]">{user.full_name}</span>
                <StatusBadge label={user.role} tone="coral" />
              </div>
              <p className="mt-1 truncate font-mono text-[10px] text-[#929299]">
                {user.employee_code} • {user.email}
              </p>
              <button
                type="button"
                onClick={handleLogout}
                className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-md border border-[#303034] bg-[#1D1D21] py-1.5 text-[11px] font-medium text-[#929299] transition-colors duration-150 hover:border-[#FF625D]/60 hover:text-[#FF625D] focus-ring"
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
            <div className="flex w-72 flex-col border-r border-[#303034] bg-[#1D1D21] p-4">
              <div className="mb-4 flex items-center justify-between">
                <span className="text-sm font-semibold text-[#F5F5F5]">AccessPilot Command</span>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Close navigation menu"
                  className="rounded-md p-1 text-[#929299] hover:text-[#F5F5F5] focus-ring"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <nav className="flex-1 space-y-0.5 overflow-y-auto" aria-label="Mobile sections">
                {NAV_ITEMS.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => navigate(item.key)}
                    aria-current={activeNav === item.key ? 'page' : undefined}
                    className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs transition-colors focus-ring ${
                      activeNav === item.key
                        ? 'bg-[#252529] font-medium text-[#F5F5F5]'
                        : 'text-[#929299] hover:text-[#F5F5F5]'
                    }`}
                  >
                    <span className={activeNav === item.key ? 'text-[#FF625D]' : 'text-[#6E6E77]'}>
                      {item.icon}
                    </span>
                    {item.label}
                  </button>
                ))}
              </nav>
              <div className="mt-4 border-t border-[#303034] pt-3">
                <p className="truncate text-xs font-medium text-[#F5F5F5]">{user.full_name}</p>
                <p className="mt-0.5 truncate font-mono text-[10px] text-[#929299]">
                  {user.employee_code} ({user.role})
                </p>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-md border border-[#303034] bg-[#111113] py-1.5 text-xs font-medium text-[#929299] hover:border-[#FF625D]/60 hover:text-[#FF625D] focus-ring"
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
              className="flex-1 bg-black/65"
            />
          </div>
        )}

        {/* Main Workspace */}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <header className="shrink-0 z-20 flex items-center justify-between gap-3 border-b border-[#303034] bg-[#111113] px-4 py-2.5 lg:px-6">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Open navigation menu"
                className="rounded-md border border-[#303034] bg-[#1D1D21] p-1.5 text-[#929299] hover:text-[#F5F5F5] lg:hidden focus-ring"
              >
                <Menu className="h-4 w-4" />
              </button>
              <div className="flex items-center gap-2 text-xs text-[#929299] min-w-0">
                <span className="hidden sm:inline font-mono text-[#6E6E77] truncate">
                  {envInfo?.company ?? 'AccessPilot Enterprise'}
                </span>
                <span className="hidden sm:inline text-[#303034]">/</span>
                <span className="font-medium text-[#F5F5F5] truncate">
                  {NAV_ITEMS.find((i) => i.key === activeNav)?.label}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setPaletteOpen(true)}
                aria-label="Open command palette"
                className="inline-flex items-center gap-2 rounded-lg border border-[#303034] bg-[#1D1D21] px-2.5 py-1 text-xs text-[#929299] transition-colors duration-150 hover:border-[#424248] hover:text-[#F5F5F5] focus-ring"
              >
                <Search className="h-3.5 w-3.5 text-[#FF625D]" />
                <span className="hidden md:inline">Commands</span>
                <Kbd>Ctrl K</Kbd>
              </button>

              {envInfo?.demo_controls_enabled ? (
                <StatusBadge label={`ENV: ${envInfo.app_env.toUpperCase()} (SYNTHETIC)`} tone="amber" />
              ) : (
                <StatusBadge label={`ENV: ${(envInfo?.app_env ?? 'prod').toUpperCase()}`} tone="teal" />
              )}
              <span className="hidden font-mono text-[11px] text-[#929299] md:inline">
                {user.employee_code} ({user.role})
              </span>
            </div>
          </header>

          <main id="main-content" tabIndex={-1} className="flex-1 overflow-y-auto px-4 py-5 lg:px-7 focus:outline-none">
            <motion.div
              key={activeNav}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.14 }}
              className="mx-auto max-w-[1380px]"
            >
              {activeNav === 'home' && (
                <CommandHome
                  token={token}
                  user={user}
                  envInfo={envInfo}
                  onNavigate={(screen, subTab) => navigate(screen as NavKey, subTab)}
                  onLaunchAgentPrompt={launchAgentPrompt}
                  onOpenPalette={() => setPaletteOpen(true)}
                />
              )}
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
                  initialSubTab={requestSubTab}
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
                  onOpenTimeMachine={() => navigate('timemachine')}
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
