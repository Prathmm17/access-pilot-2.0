import React, { useCallback, useEffect, useState } from 'react';
import { MotionConfig, motion } from 'framer-motion';
import {
  Activity,
  Bell,
  Bot,
  ChevronDown,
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
  Sparkles,
  X,
} from 'lucide-react';
import { CommandPalette } from './components/CommandPalette';
import { LoginView } from './components/LoginView';
import { AccessPilotMark, Kbd } from './components/ui';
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
  | 'approvals'
  | 'graph'
  | 'governance'
  | 'radar'
  | 'timemachine'
  | 'audit';

interface NavItem {
  key: NavKey;
  label: string;
  icon: React.ReactNode;
}

const NAV_ITEMS: NavItem[] = [
  { key: 'home', label: 'Command Home', icon: <Home className="h-4 w-4" /> },
  { key: 'mission', label: 'Mission Control', icon: <Sparkles className="h-4 w-4" /> },
  { key: 'dashboard', label: 'Role Dashboard', icon: <LayoutDashboard className="h-4 w-4" /> },
  { key: 'requests', label: 'Request Center', icon: <ClipboardList className="h-4 w-4" /> },
  { key: 'approvals', label: 'Approval Center', icon: <ShieldCheck className="h-4 w-4" /> },
  { key: 'graph', label: 'Execution Graph', icon: <GitBranch className="h-4 w-4" /> },
  { key: 'governance', label: 'Shadow & Guardian', icon: <Bot className="h-4 w-4" /> },
  { key: 'radar', label: 'Radar & Incidents', icon: <Radar className="h-4 w-4" /> },
  { key: 'timemachine', label: 'Time Machine & Proof', icon: <History className="h-4 w-4" /> },
  { key: 'audit', label: 'Audit & Evaluation', icon: <Activity className="h-4 w-4" /> },
];

const TOKEN_STORAGE_KEY = 'accesspilot.session.jwt';

function userInitials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/);
  if (parts.length === 0) return 'AP';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
}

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

  // Live sidebar badge counters (strictly derived from actual backend lists)
  const [requestCount, setRequestCount] = useState<number>(0);
  const [pendingApprovalsCount, setPendingApprovalsCount] = useState<number>(0);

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
    if (!token || !user) return;
    let active = true;
    void Promise.all([
      api.listTickets(token).catch(() => []),
      api.listPermissions(token).catch(() => []),
      api.listApprovals(token).catch(() => []),
      api.listBridges(token).catch(() => []),
    ]).then(([tk, pr, ap, br]) => {
      if (!active) return;
      setRequestCount(tk.length + pr.length);
      const pending =
        ap.filter((a) => a.status === 'pending').length +
        br.filter((b) => b.status === 'pending').length;
      setPendingApprovalsCount(pending);
    });
    return () => {
      active = false;
    };
  }, [token, user, activeNav]);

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
      <div className="flex min-h-screen items-center justify-center bg-[#F4F1FA] text-xs font-medium text-[#5E5B72]">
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

  const initials = userInitials(user.full_name);

  return (
    <MotionConfig reducedMotion="user">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-[#7C3AED] focus:px-3 py-1.5 focus:text-xs focus:font-semibold focus:text-white"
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

      <div className="flex h-screen overflow-hidden bg-transparent text-[#181826]">
        {/* Desktop Sidebar */}
        <aside
          aria-label="Primary navigation"
          className="hidden w-64 shrink-0 flex-col border-r border-[#E5E0F0] bg-white/82 backdrop-blur-xl lg:flex"
        >
          <div className="px-4 py-4">
            <div className="flex items-center gap-2.5">
              <AccessPilotMark className="h-9 w-9" />
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <p className="text-[14px] font-bold tracking-tight text-[#181826] truncate">
                    AccessPilot AI
                  </p>
                  <span className="rounded-md border border-[#DDD3FA] bg-[#F2ECFE] px-1.5 py-0.5 text-[10px] font-semibold text-[#6D28D9]">
                    2.0
                  </span>
                </div>
                <p className="text-[11px] text-[#68667A] truncate">Enterprise AI Operations</p>
              </div>
            </div>
          </div>

          <nav className="flex-1 space-y-0.5 overflow-y-auto px-3 py-2">
            {NAV_ITEMS.map((item) => {
              const active = activeNav === item.key;
              const badge =
                item.key === 'requests' && requestCount > 0
                  ? { count: requestCount, accent: false }
                  : item.key === 'approvals' && pendingApprovalsCount > 0
                    ? { count: pendingApprovalsCount, accent: true }
                    : null;

              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => navigate(item.key)}
                  aria-current={active ? 'page' : undefined}
                  className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition-all duration-150 focus-ring ${
                    active
                      ? 'border-[#DDD3FA] bg-gradient-to-r from-[#EFE9FE] to-[#F7ECFC] text-[#181826] font-semibold shadow-sm'
                      : 'border-transparent text-[#5E5B72] hover:bg-[#F6F3FC] hover:text-[#181826]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className={active ? 'text-[#7C3AED]' : 'text-[#7E7B94]'}>{item.icon}</span>
                    <span className="truncate text-[13px]">{item.label}</span>
                  </div>
                  {badge && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${
                        badge.accent
                          ? 'bg-[#7C3AED] text-white'
                          : 'bg-[#EFEAF8] text-[#5E5B72]'
                      }`}
                    >
                      {badge.count}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Bottom Workspace & Profile Block */}
          <div className="border-t border-[#EDE8F6] p-3 space-y-2.5">
            <div className="px-1">
              <p className="text-[10px] font-medium uppercase tracking-wider text-[#7E7B94] mb-1">
                Workspace
              </p>
              <div className="flex items-center justify-between rounded-xl border border-[#E5E0F0] bg-[#FAF8FE] px-2.5 py-2 text-xs font-medium text-[#181826]">
                <span className="truncate">{envInfo?.company ?? 'Nexora Technologies'}</span>
                <ChevronDown className="h-3.5 w-3.5 text-[#7E7B94] shrink-0" />
              </div>
            </div>

            <div className="rounded-2xl border border-[#E5E0F0] bg-[#FAF8FE] p-2.5">
              <div className="flex items-center gap-2.5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#7C3AED] to-[#EC4899] text-[11px] font-bold text-white">
                  {initials}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs font-semibold text-[#181826]">{user.full_name}</p>
                  <p className="truncate text-[10px] font-mono text-[#68667A]">
                    {user.role} • {user.employee_code}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={handleLogout}
                className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#E3DCEF] bg-white py-1.5 text-[11px] font-medium text-[#5E5B72] transition-colors duration-150 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 focus-ring"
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
            <div className="flex w-72 flex-col border-r border-[#E5E0F0] bg-white/95 backdrop-blur-xl p-4">
              <div className="mb-4 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <AccessPilotMark className="h-7 w-7" />
                  <span className="text-sm font-bold text-[#181826]">AccessPilot AI</span>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Close navigation menu"
                  className="rounded-lg p-1 text-[#5E5B72] hover:text-[#181826] focus-ring"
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
                    className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs transition-colors focus-ring ${
                      activeNav === item.key
                        ? 'bg-gradient-to-r from-[#EFE9FE] to-[#F7ECFC] font-semibold text-[#181826]'
                        : 'text-[#5E5B72] hover:bg-[#FAF8FE] hover:text-[#181826]'
                    }`}
                  >
                    <span className={activeNav === item.key ? 'text-[#7C3AED]' : 'text-[#7E7B94]'}>
                      {item.icon}
                    </span>
                    {item.label}
                  </button>
                ))}
              </nav>
              <div className="mt-4 border-t border-[#EDE8F6] pt-3">
                <p className="truncate text-xs font-semibold text-[#181826]">{user.full_name}</p>
                <p className="mt-0.5 truncate font-mono text-[10px] text-[#68667A]">
                  {user.employee_code} ({user.role})
                </p>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#E3DCEF] bg-[#FAF8FE] py-1.5 text-xs font-medium text-[#5E5B72] hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 focus-ring"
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
              className="flex-1 bg-[#181826]/30 backdrop-blur-[1px]"
            />
          </div>
        )}

        {/* Main Workspace */}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <header className="shrink-0 z-20 flex items-center justify-between gap-3 border-b border-[#E5E0F0] bg-white/70 backdrop-blur-md px-4 py-2.5 lg:px-6">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Open navigation menu"
                className="rounded-xl border border-[#E3DCEF] bg-white p-1.5 text-[#5E5B72] hover:text-[#181826] lg:hidden focus-ring"
              >
                <Menu className="h-4 w-4" />
              </button>
              <div className="hidden sm:flex items-center gap-2 text-xs text-[#5E5B72] min-w-0">
                <span className="font-medium text-[#181826] truncate">
                  {envInfo?.company ?? 'Nexora Technologies'}
                </span>
                <ChevronDown className="h-3 w-3 text-[#7E7B94]" />
              </div>

              {envInfo?.demo_controls_enabled ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#DDD3FA] bg-[#F2ECFE] px-2.5 py-0.5 text-[11px] font-medium text-[#6D28D9] whitespace-nowrap">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#7C3AED]" />
                  ENV: {envInfo.app_env.toUpperCase()} (SYNTHETIC)
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 whitespace-nowrap">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  ENV: {(envInfo?.app_env ?? 'prod').toUpperCase()}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setPaletteOpen(true)}
                aria-label="Open command palette"
                className="inline-flex items-center gap-2 rounded-full border border-[#E3DCEF] bg-white px-3 py-1.5 text-xs text-[#5E5B72] shadow-sm transition-colors duration-150 hover:border-[#7C3AED]/45 hover:text-[#181826] focus-ring"
              >
                <Search className="h-3.5 w-3.5 text-[#7C3AED]" />
                <span className="hidden md:inline font-medium">Search</span>
                <Kbd>Ctrl K</Kbd>
              </button>

              <button
                type="button"
                onClick={() => navigate('approvals')}
                aria-label={`Notifications (${pendingApprovalsCount} pending approvals)`}
                className="relative flex h-8 w-8 items-center justify-center rounded-full border border-[#E3DCEF] bg-white text-[#5E5B72] hover:border-[#7C3AED]/45 hover:text-[#181826] focus-ring"
              >
                <Bell className="h-3.5 w-3.5" />
                {pendingApprovalsCount > 0 && (
                  <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-[#EC4899] ring-2 ring-white" />
                )}
              </button>

              <span
                title={`${user.full_name} (${user.employee_code} · ${user.role})`}
                className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-[#DDD3FA] bg-[#F2ECFE] text-[11px] font-bold text-[#6D28D9]"
              >
                {initials}
              </span>
            </div>
          </header>

          <main id="main-content" tabIndex={-1} className="flex-1 overflow-y-auto px-4 py-5 lg:px-7 focus:outline-none">
            <motion.div
              key={activeNav}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.15 }}
              className="mx-auto max-w-[1400px]"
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
