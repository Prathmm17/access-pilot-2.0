import { motion } from 'framer-motion';
import { AlertTriangle, ChevronDown, ChevronRight, Inbox } from 'lucide-react';
import React, { useState } from 'react';

export type Tone = 'teal' | 'amber' | 'red' | 'neutral' | 'blue' | 'coral';

const TONE_STYLES: Record<Tone, { wrap: string; dot: string }> = {
  teal: {
    wrap: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25',
    dot: 'bg-emerald-400',
  },
  amber: {
    wrap: 'bg-amber-500/10 text-amber-300 border-amber-500/25',
    dot: 'bg-amber-400',
  },
  red: {
    wrap: 'bg-[#FF625D]/12 text-[#FF8A85] border-[#FF625D]/30',
    dot: 'bg-[#FF625D]',
  },
  coral: {
    wrap: 'bg-[#FF625D]/12 text-[#FF8A85] border-[#FF625D]/30',
    dot: 'bg-[#FF625D]',
  },
  blue: {
    wrap: 'bg-sky-500/10 text-sky-300 border-sky-500/25',
    dot: 'bg-sky-400',
  },
  neutral: {
    wrap: 'bg-[#252529] text-[#929299] border-[#303034]',
    dot: 'bg-[#929299]',
  },
};

export function AccessPilotMark({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M5 17.5L12 5l7 12.5-7-3.6-7 3.6Z"
        stroke="#FF625D"
        strokeWidth="1.9"
        strokeLinejoin="round"
      />
      <path d="M12 5v8.9" stroke="#F5F5F5" strokeOpacity="0.65" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}

export function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="inline-flex items-center justify-center rounded border border-[#303034] bg-[#252529] px-1.5 py-0.5 font-mono text-[10px] font-medium leading-none text-[#929299]">
      {children}
    </kbd>
  );
}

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
  const style = TONE_STYLES[resolved];
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-mono font-medium uppercase tracking-wide border rounded-md ${style.wrap}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${style.dot}`} aria-hidden="true" />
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
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.14, ease: 'easeOut' }}
      className={`bg-[#1D1D21] border border-[#303034] rounded-lg shadow-window ${className}`}
    >
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-b border-[#303034]">
          <div className="min-w-0">
            {title && (
              <h2 className="text-[13px] font-semibold tracking-tight text-[#F5F5F5] truncate">
                {title}
              </h2>
            )}
            {subtitle && <p className="text-[12px] text-[#929299] mt-0.5 truncate">{subtitle}</p>}
          </div>
          {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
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
  const bar =
    tone === 'teal'
      ? 'bg-emerald-400'
      : tone === 'amber'
        ? 'bg-amber-400'
        : tone === 'red' || tone === 'coral'
          ? 'bg-[#FF625D]'
          : tone === 'blue'
            ? 'bg-sky-400'
            : 'bg-[#424248]';
  return (
    <div className="relative overflow-hidden bg-[#1D1D21] border border-[#303034] rounded-lg px-3.5 py-2.5 transition-colors duration-150 hover:bg-[#252529]/60">
      <div className={`absolute inset-y-0 left-0 w-0.5 ${bar}`} aria-hidden="true" />
      <div className="flex items-center justify-between text-[11px] font-medium text-[#929299]">
        <span className="truncate">{label}</span>
        {icon && <span className="text-[#929299] shrink-0">{icon}</span>}
      </div>
      <div className="mt-1 text-lg font-semibold tracking-tight text-[#F5F5F5] tabular-nums">
        {value}
      </div>
      {hint && <p className="mt-0.5 text-[11px] text-[#929299] truncate">{hint}</p>}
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
    <div className="flex flex-wrap items-end justify-between gap-4 pb-3.5 border-b border-[#303034]">
      <div className="min-w-0">
        <div className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-[#FF625D]">
          <span className="h-1.5 w-1.5 rounded-full bg-[#FF625D]" aria-hidden="true" />
          <span>{eyebrow}</span>
        </div>
        <h1 className="text-lg font-semibold tracking-tight text-[#F5F5F5] mt-1">
          {title}
        </h1>
        <p className="text-[13px] text-[#929299] mt-0.5 max-w-3xl leading-relaxed">{description}</p>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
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
      className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 bg-[#FF625D]/10 border border-[#FF625D]/35 rounded-lg text-xs text-[#FFB3B0]"
    >
      <div className="flex items-center gap-2 min-w-0">
        <AlertTriangle className="w-4 h-4 text-[#FF625D] shrink-0" />
        <span className="break-words">{message}</span>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="px-2.5 py-1 bg-[#252529] hover:bg-[#303034] border border-[#303034] rounded-md text-[#F5F5F5] text-xs font-medium transition-colors duration-150 focus-ring"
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
    <div className="flex flex-col items-center justify-center py-8 px-4 text-center border border-dashed border-[#303034] rounded-lg bg-[#111113]/60">
      <Inbox className="w-5 h-5 text-[#6E6E77] mb-2" />
      <div className="text-xs font-medium text-[#F5F5F5]">{title}</div>
      <div className="text-[11px] text-[#929299] mt-1 max-w-md">{description}</div>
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
    <div className="border border-[#303034] rounded-md bg-[#111113]">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full flex items-center justify-between px-3 py-1.5 text-[11px] font-mono text-[#929299] hover:text-[#F5F5F5] hover:bg-[#252529]/70 transition-colors duration-150 rounded-md focus-ring"
      >
        <span>{label}</span>
        {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
      </button>
      {open && (
        <pre className="p-3 text-[11px] font-mono text-[#F5F5F5]/90 overflow-x-auto border-t border-[#303034] max-h-64 leading-relaxed">
          {JSON.stringify(data, null, 2)}
        </pre>
      )}
    </div>
  );
}

export function CollapsibleSection({
  title,
  subtitle,
  defaultOpen = false,
  rightMeta,
  children,
}: {
  title: string;
  subtitle?: string;
  defaultOpen?: boolean;
  rightMeta?: React.ReactNode;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border border-[#303034] rounded-lg bg-[#1D1D21] overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-left hover:bg-[#252529]/60 transition-colors duration-150 focus-ring"
      >
        <div className="flex items-center gap-2 min-w-0">
          {open ? (
            <ChevronDown className="w-3.5 h-3.5 text-[#929299] shrink-0" />
          ) : (
            <ChevronRight className="w-3.5 h-3.5 text-[#929299] shrink-0" />
          )}
          <div className="min-w-0">
            <span className="text-xs font-medium text-[#F5F5F5]">{title}</span>
            {subtitle && <span className="ml-2 text-[11px] text-[#929299] hidden sm:inline">{subtitle}</span>}
          </div>
        </div>
        {rightMeta && <div className="flex items-center gap-2 shrink-0">{rightMeta}</div>}
      </button>
      {open && <div className="border-t border-[#303034] p-3.5">{children}</div>}
    </div>
  );
}

export function SkeletonList({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-2" aria-busy="true" aria-label="Loading content">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="h-10 rounded-md bg-[#252529]/80 border border-[#303034]/60 animate-pulse"
        />
      ))}
    </div>
  );
}
