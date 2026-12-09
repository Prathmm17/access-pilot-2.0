import { motion } from 'framer-motion';
import { AlertTriangle, ChevronDown, ChevronRight, Inbox } from 'lucide-react';
import React, { useState } from 'react';

type Tone = 'teal' | 'amber' | 'red' | 'neutral' | 'blue';

const TONE_STYLES: Record<Tone, string> = {
  teal: 'bg-teal-950/70 text-teal-300 border-teal-800/80',
  amber: 'bg-amber-950/70 text-amber-300 border-amber-800/80',
  red: 'bg-red-950/70 text-red-300 border-red-800/80',
  blue: 'bg-sky-950/70 text-sky-300 border-sky-800/80',
  neutral: 'bg-slate-800/80 text-slate-300 border-slate-700',
};

export function statusTone(status: string): Tone {
  const s = status.toLowerCase();
  if (
    ['active', 'approved', 'completed', 'verified', 'done', 'healthy', 'success', 'consumed', 'compensated', 'low'].includes(s)
  ) {
    return 'teal';
  }
  if (
    ['pending', 'pending_approval', 'paused', 'running', 'in_progress', 'degraded', 'medium', 'clarify', 'approve_with_modifications', 'partially_completed', 'no_mutations_recorded', 'dispatched'].includes(s)
  ) {
    return 'amber';
  }
  if (
    ['denied', 'rejected', 'failed', 'error', 'revoked', 'outage', 'critical', 'high', 'mismatch', 'blocked', 'rollback_blocked', 'irreversible', 'expired', 'deny', 'sev1', 'sev2'].includes(s)
  ) {
    return 'red';
  }
  return 'neutral';
}

export function StatusBadge({
  label,
  tone,
}: {
  label: string;
  tone?: Tone;
}) {
  const resolved = tone ?? statusTone(label);
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 text-[11px] font-mono font-medium uppercase tracking-wider border rounded ${TONE_STYLES[resolved]}`}
    >
      {label}
    </span>
  );
}

export function Panel({
  title,
  subtitle,
  actions,
  children,
  className = '',
}: {
  title?: string;
  subtitle?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.16, ease: 'easeOut' }}
      className={`bg-[#111827] border border-[#1E293B] rounded-md ${className}`}
    >
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-[#1E293B]">
          <div>
            {title && (
              <h2 className="text-sm font-semibold tracking-tight text-slate-100">
                {title}
              </h2>
            )}
            {subtitle && <p className="text-xs text-slate-400 mt-0.5">{subtitle}</p>}
          </div>
          {actions && <div className="flex items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className="p-4">{children}</div>
    </motion.section>
  );
}

export function MetricTile({
  label,
  value,
  hint,
  tone = 'neutral',
  icon,
}: {
  label: string;
  value: string | number;
  hint?: string;
  tone?: Tone;
  icon?: React.ReactNode;
}) {
  const accent =
    tone === 'teal'
      ? 'border-l-teal-400'
      : tone === 'amber'
        ? 'border-l-amber-400'
        : tone === 'red'
          ? 'border-l-red-400'
          : 'border-l-slate-600';
  return (
    <div
      className={`bg-[#111827] border border-[#1E293B] border-l-2 ${accent} rounded-md px-4 py-3`}
    >
      <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-wider text-slate-400">
        <span>{label}</span>
        {icon}
      </div>
      <div className="mt-1.5 text-2xl font-semibold text-slate-100 tabular-nums">
        {value}
      </div>
      {hint && <p className="mt-1 text-xs text-slate-400 truncate">{hint}</p>}
    </div>
  );
}

export function SectionHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow: string;
  title: string;
  description: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 pb-4 border-b border-[#1E293B]">
      <div>
        <div className="text-[11px] font-mono uppercase tracking-widest text-teal-400">
          {eyebrow}
        </div>
        <h1 className="text-xl font-semibold tracking-tight text-slate-100 mt-1">
          {title}
        </h1>
        <p className="text-sm text-slate-400 mt-1 max-w-3xl">{description}</p>
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </div>
  );
}

export function ErrorBanner({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-red-950/40 border border-red-800/80 rounded-md text-xs text-red-200"
    >
      <div className="flex items-center gap-2">
        <AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
        <span>{message}</span>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="px-2.5 py-1 bg-red-900/60 hover:bg-red-800/80 border border-red-700 rounded text-red-100 font-medium"
        >
          Retry
        </button>
      )}
    </div>
  );
}

export function EmptyState({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <div className="flex flex-col items-center justify-center py-8 px-4 text-center border border-dashed border-[#243044] rounded-md bg-[#0E141F]">
      <Inbox className="w-6 h-6 text-slate-500 mb-2" />
      <div className="text-sm font-medium text-slate-300">{title}</div>
      <div className="text-xs text-slate-400 mt-1 max-w-md">{description}</div>
    </div>
  );
}

export function JsonDisclosure({
  label,
  data,
}: {
  label: string;
  data: unknown;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="border border-[#1E293B] rounded bg-[#0D131F]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full flex items-center justify-between px-3 py-1.5 text-xs font-mono text-slate-300 hover:bg-[#161E2E]"
      >
        <span>{label}</span>
        {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
      </button>
      {open && (
        <pre className="p-3 text-[11px] font-mono text-slate-300 overflow-x-auto border-t border-[#1E293B] max-h-64">
          {JSON.stringify(data, null, 2)}
        </pre>
      )}
    </div>
  );
}
