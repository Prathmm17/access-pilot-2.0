import { Lock, Shield, Terminal, UserCheck } from 'lucide-react';
import React, { useState } from 'react';
import type { EnvironmentInfo } from '../types/api';
import { ErrorBanner } from './ui';

interface DemoAccount {
  label: string;
  role: string;
  email: string;
  password: string;
  scopeNote: string;
}

const SYNTHETIC_DEMO_ACCOUNTS: DemoAccount[] = [
  {
    label: 'Employee (NXR-0020)',
    role: 'employee',
    email: 'employee.demo@nexora.example',
    password: 'NexoraDemo!Emp2026',
    scopeNote: 'Self-service requests, leave, personal tickets & agent sessions',
  },
  {
    label: 'Manager (NXR-0002)',
    role: 'manager',
    email: 'manager.demo@nexora.example',
    password: 'NexoraDemo!Mgr2026',
    scopeNote: 'Direct-report approvals, leave signoff & team radar insights',
  },
  {
    label: 'HR Admin (NXR-0008)',
    role: 'hr_admin',
    email: 'hr.admin@nexora.example',
    password: 'NexoraDemo!Hr2026',
    scopeNote: 'Onboarding provisioning, HR policies & peer HR approvals',
  },
  {
    label: 'IT Admin (NXR-0012)',
    role: 'it_admin',
    email: 'it.admin@nexora.example',
    password: 'NexoraDemo!It2026',
    scopeNote: 'HITL grant approvals, Time Machine rollbacks, Radar & Incident remediation',
  },
  {
    label: 'Auditor (NXR-0016)',
    role: 'auditor',
    email: 'auditor.demo@nexora.example',
    password: 'NexoraDemo!Aud2026',
    scopeNote: 'Read-only organization audit trail, Proof of Work & compliance reports',
  },
];

export function LoginView({
  envInfo,
  loading,
  error,
  onLogin,
}: {
  envInfo: EnvironmentInfo | null;
  loading: boolean;
  error: string | null;
  onLogin: (email: string, password: string) => Promise<void>;
}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await onLogin(email, password);
  };

  return (
    <div className="min-h-screen bg-[#0B0F17] flex items-center justify-center p-4">
      <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 border border-[#1E293B] bg-[#111827] rounded-md overflow-hidden">
        <div className="lg:col-span-7 p-6 sm:p-8 border-b lg:border-b-0 lg:border-r border-[#1E293B]">
          <div className="flex items-center gap-2.5 text-teal-400 text-xs font-mono uppercase tracking-widest">
            <Terminal className="w-4 h-4" />
            <span>Nexora Technologies — Mission Control</span>
          </div>
          <h1 className="text-2xl font-semibold text-slate-100 mt-3 tracking-tight">
            AccessPilot AI 2.0
          </h1>
          <p className="text-sm text-slate-400 mt-1.5">
            Sign in with your Nexora enterprise credentials. All authorization, RBAC scoping,
            and TrueForge HITL checkpoints are enforced server-side.
          </p>

          {error && (
            <div className="mt-4">
              <ErrorBanner message={error} />
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label
                htmlFor="login-email"
                className="block text-xs font-mono uppercase tracking-wider text-slate-300 mb-1.5"
              >
                Enterprise Email
              </label>
              <input
                id="login-email"
                type="email"
                required
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@nexora.example"
                className="w-full px-3 py-2 text-sm bg-[#0B0F17] border border-[#2B394F] rounded text-slate-100 placeholder:text-slate-600 focus:border-teal-400 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="block text-xs font-mono uppercase tracking-wider text-slate-300 mb-1.5"
              >
                Password
              </label>
              <input
                id="login-password"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••••••"
                className="w-full px-3 py-2 text-sm bg-[#0B0F17] border border-[#2B394F] rounded text-slate-100 placeholder:text-slate-600 focus:border-teal-400 focus:outline-none"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full flex items-center justify-center gap-2 py-2.5 px-4 bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-slate-950 font-semibold text-sm rounded transition-colors"
            >
              <Lock className="w-4 h-4" />
              <span>{loading ? 'Authenticating...' : 'Authenticate Session'}</span>
            </button>
          </form>

          <div className="mt-6 pt-4 border-t border-[#1E293B] flex items-center justify-between text-[11px] font-mono text-slate-400">
            <span>Runtime: TrueForge + Policy Firewall</span>
            <span>ENV: {envInfo?.app_env ?? 'checking...'}</span>
          </div>
        </div>

        <div className="lg:col-span-5 bg-[#0E141F] p-6 sm:p-8 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-amber-300">
              <Shield className="w-4 h-4" />
              <span>Role Personas</span>
            </div>

            {envInfo?.demo_controls_enabled ? (
              <>
                <p className="text-xs text-slate-400 mt-2">
                  <span className="text-amber-300 font-semibold">SYNTHETIC DEMO ENVIRONMENT ONLY:</span>{' '}
                  Select a seeded Nexora persona to populate credentials for role-isolated verification.
                </p>
                <div className="mt-4 space-y-2">
                  {SYNTHETIC_DEMO_ACCOUNTS.map((acct) => (
                    <button
                      key={acct.email}
                      type="button"
                      onClick={() => {
                        setEmail(acct.email);
                        setPassword(acct.password);
                      }}
                      className="w-full text-left p-2.5 bg-[#111827] hover:bg-[#161E2E] border border-[#1E293B] hover:border-teal-700/70 rounded transition-colors"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-100 flex items-center gap-1.5">
                          <UserCheck className="w-3.5 h-3.5 text-teal-400" />
                          {acct.label}
                        </span>
                        <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 bg-slate-800 text-slate-300 rounded">
                          {acct.role}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-400 mt-1">{acct.scopeNote}</p>
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <div className="mt-4 p-4 border border-[#1E293B] bg-[#111827] rounded text-xs text-slate-400">
                Demo credential helpers are disabled in non-development environments. Enter your
                issued Nexora identity credentials directly.
              </div>
            )}
          </div>

          <div className="mt-6 text-[11px] font-mono text-slate-500">
            JWT tokens stay in session memory; raw TrueForge admin credentials are never shipped
            to the browser.
          </div>
        </div>
      </div>
    </div>
  );
}
