import { ArrowRight, Lock, Shield, UserCheck } from 'lucide-react';
import React, { useState } from 'react';
import { motion } from 'framer-motion';
import type { EnvironmentInfo } from '../types/api';
import { AccessPilotMark, AuroraHeaderBackdrop, ErrorBanner, Kbd } from './ui';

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
    <div className="relative min-h-screen overflow-hidden bg-[#F4F1FA] flex items-center justify-center p-4 sm:p-6">
      <AuroraHeaderBackdrop />

      <motion.div
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.18, ease: 'easeOut' }}
        className="relative z-10 w-full max-w-[900px] grid grid-cols-1 lg:grid-cols-12 rounded-3xl border border-[#E3DCEF] bg-white/90 backdrop-blur-xl shadow-raycast overflow-hidden"
      >
        {/* Left Auth Column */}
        <div className="lg:col-span-7 p-6 sm:p-9 border-b lg:border-b-0 lg:border-r border-[#EDE8F6] flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-2.5">
                <AccessPilotMark className="h-9 w-9" />
                <div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-sm font-bold tracking-tight text-[#181826]">
                      AccessPilot AI
                    </span>
                    <span className="rounded-md bg-[#F2ECFE] border border-[#DDD3FA] px-1.5 py-0.5 text-[10px] font-semibold text-[#6D28D9]">
                      2.0
                    </span>
                  </div>
                  <p className="text-[11px] text-[#68667A]">
                    {envInfo?.company ?? 'Nexora Technologies'} · Enterprise AI Operations
                  </p>
                </div>
              </div>
              <span className="rounded-full border border-[#E3DCEF] bg-[#F8F6FC] px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-[#5E5B72]">
                ENV: {envInfo?.app_env ?? 'checking...'}
              </span>
            </div>

            <h1 className="text-2xl font-bold text-[#181826] mt-7 tracking-tight">
              Sign in to workspace
            </h1>
            <p className="text-[13px] text-[#5E5B72] mt-1 leading-relaxed">
              Authenticate with your Nexora enterprise identity. TrueForge orchestration, RBAC,
              and Policy Firewall HITL checkpoints remain server-enforced.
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
                  className="block text-xs font-semibold text-[#181826] mb-1.5"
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
                  className="w-full px-3.5 py-2.5 text-sm bg-[#FAF8FE] border border-[#DDD3FA] rounded-xl text-[#181826] placeholder:text-[#9893AD] transition-colors duration-150 focus:bg-white focus:border-[#7C3AED] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="login-password"
                  className="block text-xs font-semibold text-[#181826] mb-1.5"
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
                  className="w-full px-3.5 py-2.5 text-sm bg-[#FAF8FE] border border-[#DDD3FA] rounded-xl text-[#181826] placeholder:text-[#9893AD] transition-colors duration-150 focus:bg-white focus:border-[#7C3AED] focus:outline-none"
                />
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full flex items-center justify-between py-2.5 px-4 bg-gradient-to-r from-[#7C3AED] to-[#9333EA] hover:opacity-95 disabled:opacity-50 text-white font-semibold text-sm rounded-xl shadow-sm transition-opacity duration-150 focus-ring"
              >
                <span className="flex items-center gap-2">
                  <Lock className="w-3.5 h-3.5" />
                  <span>{loading ? 'Authenticating...' : 'Authenticate Session'}</span>
                </span>
                <kbd className="inline-flex items-center justify-center rounded-md bg-white/20 px-1.5 py-0.5 font-mono text-[10px] text-white">
                  ↵
                </kbd>
              </button>
            </form>
          </div>

          <div className="mt-6 pt-4 border-t border-[#EDE8F6] flex items-center justify-between text-[11px] text-[#7E7B94]">
            <span>Server-side JWT &amp; RBAC verification</span>
            <span className="inline-flex items-center gap-1 font-mono">
              <Kbd>Ctrl K</Kbd> command palette
            </span>
          </div>
        </div>

        {/* Right Synthetic Persona Selector */}
        <div className="lg:col-span-5 bg-[#FAF8FE]/90 p-6 sm:p-7 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#6D28D9]">
                <Shield className="w-3.5 h-3.5" />
                <span>Role Personas</span>
              </div>
              {envInfo?.demo_controls_enabled && (
                <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-800">
                  SYNTHETIC
                </span>
              )}
            </div>

            {envInfo?.demo_controls_enabled ? (
              <>
                <p className="text-[11px] text-[#5E5B72] mt-2 leading-relaxed">
                  <span className="text-amber-700 font-semibold">SYNTHETIC DEMO ENVIRONMENT ONLY:</span>{' '}
                  Select a seeded Nexora persona to populate credentials for role-isolated verification.
                </p>
                <div className="mt-3.5 space-y-2">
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
                        className={`group w-full text-left px-3 py-2.5 rounded-xl border transition-all duration-150 focus-ring ${
                          selected
                            ? 'bg-gradient-to-r from-[#EFE9FE] to-[#F7ECFC] border-[#7C3AED]/45 shadow-sm'
                            : 'bg-white hover:bg-[#F5F1FD] border-[#E3DCEF]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-[#181826] flex items-center gap-1.5">
                            <UserCheck className={`w-3.5 h-3.5 ${selected ? 'text-[#7C3AED]' : 'text-[#7E7B94]'}`} />
                            {acct.label}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 bg-[#F4F1FA] border border-[#E3DCEF] text-[#5E5B72] rounded-md">
                              {acct.role}
                            </span>
                            <ArrowRight className="w-3 h-3 text-[#7C3AED] opacity-0 group-hover:opacity-100 transition-opacity" />
                          </div>
                        </div>
                        <p className="text-[11px] text-[#68667A] mt-1 line-clamp-1">{acct.scopeNote}</p>
                      </button>
                    );
                  })}
                </div>
              </>
            ) : (
              <div className="mt-4 p-4 border border-[#E3DCEF] bg-white rounded-xl text-xs text-[#5E5B72] leading-relaxed">
                Demo credential helpers are disabled in non-development environments. Enter your
                issued Nexora identity credentials directly.
              </div>
            )}
          </div>

          <p className="mt-6 text-[11px] text-[#7E7B94] leading-relaxed">
            Session tokens stay in browser <span className="font-mono">sessionStorage</span>; raw
            TrueForge administrative tokens are never exposed to the browser.
          </p>
        </div>
      </motion.div>
    </div>
  );
}
