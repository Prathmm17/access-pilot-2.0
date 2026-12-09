import { ArrowRight, Lock, Shield, UserCheck } from 'lucide-react';
import React, { useState } from 'react';
import { motion } from 'framer-motion';
import type { EnvironmentInfo } from '../types/api';
import { AccessPilotMark, ErrorBanner, Kbd } from './ui';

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
    <div className="min-h-screen bg-[#111113] flex items-center justify-center p-4 sm:p-6">
      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.16, ease: 'easeOut' }}
        className="w-full max-w-[860px] grid grid-cols-1 lg:grid-cols-12 rounded-xl border border-[#303034] bg-[#1D1D21] shadow-raycast overflow-hidden"
      >
        {/* Left Auth Column */}
        <div className="lg:col-span-7 p-6 sm:p-8 border-b lg:border-b-0 lg:border-r border-[#303034] flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-2 text-xs font-medium text-[#929299]">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-[#303034] bg-[#111113]">
                  <AccessPilotMark className="w-4 h-4" />
                </span>
                <span>{envInfo?.company ?? 'Nexora Technologies'}</span>
              </div>
              <span className="font-mono text-[10px] uppercase tracking-wider text-[#6E6E77]">
                ENV: {envInfo?.app_env ?? 'checking...'}
              </span>
            </div>

            <h1 className="text-xl font-semibold text-[#F5F5F5] mt-5 tracking-tight">
              Sign in to AccessPilot AI 2.0
            </h1>
            <p className="text-[13px] text-[#929299] mt-1 leading-relaxed">
              Enterprise AI Command Workspace backed by TrueForge orchestration and deterministic
              Policy Firewall enforcement.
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
                  className="block text-[11px] font-medium text-[#929299] mb-1.5"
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
                  className="w-full px-3 py-2 text-sm bg-[#111113] border border-[#303034] rounded-lg text-[#F5F5F5] placeholder:text-[#6E6E77] transition-colors duration-150 focus:border-[#FF625D] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="login-password"
                  className="block text-[11px] font-medium text-[#929299] mb-1.5"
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
                  className="w-full px-3 py-2 text-sm bg-[#111113] border border-[#303034] rounded-lg text-[#F5F5F5] placeholder:text-[#6E6E77] transition-colors duration-150 focus:border-[#FF625D] focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full flex items-center justify-between py-2.5 px-4 bg-[#FF625D] hover:opacity-95 disabled:opacity-50 text-white font-semibold text-sm rounded-lg transition-opacity duration-150 focus-ring"
              >
                <span className="flex items-center gap-2">
                  <Lock className="w-3.5 h-3.5" />
                  <span>{loading ? 'Authenticating...' : 'Authenticate Session'}</span>
                </span>
                <Kbd>↵</Kbd>
              </button>
            </form>
          </div>

          <div className="mt-6 pt-4 border-t border-[#303034] flex items-center justify-between text-[11px] text-[#6E6E77]">
            <span>Server-side JWT &amp; RBAC verification</span>
            <span className="font-mono">Ctrl+K after login</span>
          </div>
        </div>

        {/* Right Synthetic Persona Selector */}
        <div className="lg:col-span-5 bg-[#161619] p-6 sm:p-7 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-amber-300">
                <Shield className="w-3.5 h-3.5" />
                <span>Role Personas</span>
              </div>
              {envInfo?.demo_controls_enabled && (
                <span className="rounded border border-amber-500/30 bg-amber-500/10 px-1.5 py-0.5 font-mono text-[10px] text-amber-300">
                  SYNTHETIC
                </span>
              )}
            </div>

            {envInfo?.demo_controls_enabled ? (
              <>
                <p className="text-[11px] text-[#929299] mt-2 leading-relaxed">
                  <span className="text-amber-300 font-semibold">SYNTHETIC DEMO ENVIRONMENT ONLY:</span>{' '}
                  Select a seeded Nexora persona to pre-fill credentials for role-isolated verification.
                </p>
                <div className="mt-3.5 space-y-1.5">
                  {SYNTHETIC_DEMO_ACCOUNTS.map((acct) => {
                    const selected = email === acct.email;
                    return (
                      <button
                        key={acct.email}
                        type="button"
                        onClick={() => {
                          setEmail(acct.email);
                          setPassword(acct.password);
                        }}
                        className={`group w-full text-left px-3 py-2 rounded-lg border transition-all duration-150 focus-ring ${
                          selected
                            ? 'bg-[#252529] border-[#FF625D]/60'
                            : 'bg-[#1D1D21] hover:bg-[#252529] border-[#303034]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-medium text-[#F5F5F5] flex items-center gap-1.5">
                            <UserCheck className={`w-3.5 h-3.5 ${selected ? 'text-[#FF625D]' : 'text-[#929299]'}`} />
                            {acct.label}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 bg-[#111113] border border-[#303034] text-[#929299] rounded">
                              {acct.role}
                            </span>
                            <ArrowRight className="w-3 h-3 text-[#6E6E77] opacity-0 group-hover:opacity-100 transition-opacity" />
                          </div>
                        </div>
                        <p className="text-[11px] text-[#929299] mt-1 line-clamp-1">{acct.scopeNote}</p>
                      </button>
                    );
                  })}
                </div>
              </>
            ) : (
              <div className="mt-4 p-4 border border-[#303034] bg-[#1D1D21] rounded-lg text-xs text-[#929299] leading-relaxed">
                Demo credential helpers are disabled in non-development environments. Enter your
                issued Nexora identity credentials directly.
              </div>
            )}
          </div>

          <p className="mt-6 text-[11px] text-[#6E6E77] leading-relaxed">
            Session tokens stay in browser <span className="font-mono">sessionStorage</span>; raw
            TrueForge administrative tokens are never exposed to the client.
          </p>
        </div>
      </motion.div>
    </div>
  );
}
