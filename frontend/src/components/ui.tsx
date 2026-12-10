import { motion } from 'framer-motion';
import { AlertTriangle, ChevronDown, ChevronRight, Inbox } from 'lucide-react';
import React, { useState } from 'react';

export type Tone = 'teal' | 'amber' | 'red' | 'neutral' | 'blue' | 'coral' | 'violet';

const TONE_STYLES: Record<Tone, { wrap: string; dot: string }> = {
  teal: {
    wrap: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    dot: 'bg-emerald-500',
  },
  amber: {
    wrap: 'bg-amber-50 text-amber-800 border-amber-200',
    dot: 'bg-amber-500',
  },
  red: {
    wrap: 'bg-rose-50 text-rose-700 border-rose-200',
    dot: 'bg-rose-500',
  },
  coral: {
    wrap: 'bg-[#F2ECFE] text-[#6D28D9] border-[#DDD3FA]',
    dot: 'bg-[#7C3AED]',
  },
  violet: {
    wrap: 'bg-[#F2ECFE] text-[#6D28D9] border-[#DDD3FA]',
    dot: 'bg-[#7C3AED]',
  },
  blue: {
    wrap: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    dot: 'bg-indigo-500',
  },
  neutral: {
    wrap: 'bg-[#F3F0FA] text-[#5E5B72] border-[#E3DCEF]',
    dot: 'bg-[#8E8AA3]',
  },
};

export function AccessPilotMark({ className = 'w-8 h-8' }: { className?: string }) {
  return (
    <span
      className={`inline-flex items-center justify-center rounded-xl bg-gradient-to-br from-[#7C3AED] via-[#9333EA] to-[#EC4899] shadow-sm shrink-0 ${className}`}
      aria-hidden="true"
    >
      <svg viewBox="0 0 24 24" fill="none" className="w-[56%] h-[56%]">
        <path
          d="M12 4.5L19 19l-3.4-1.8L12 10.2l-3.6 7L5 19l7-14.5Z"
          fill="#FFFFFF"
        />
        <path
          d="M12 13.5l2.2 4.2-2.2-1-2.2 1 2.2-4.2Z"
          fill="#FDE7F3"
        />
      </svg>
    </span>
  );
}

export function AuroraHeaderBackdrop() {
  return (
    <div
      className="pointer-events-none absolute -top-10 right-0 h-56 w-full max-w-3xl overflow-hidden opacity-85"
      aria-hidden="true"
    >
      <svg viewBox="0 0 800 260" fill="none" className="h-full w-full">
        <defs>
          <linearGradient id="ap-aurora-1" x1="180" y1="220" x2="760" y2="20" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#A855F7" stopOpacity="0.06" />
            <stop offset="48%" stopColor="#9333EA" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#EC4899" stopOpacity="0.20" />
          </linearGradient>
          <linearGradient id="ap-aurora-2" x1="280" y1="240" x2="790" y2="60" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#C084FC" stopOpacity="0.04" />
            <stop offset="55%" stopColor="#8B5CF6" stopOpacity="0.20" />
            <stop offset="100%" stopColor="#F472B6" stopOpacity="0.18" />
          </linearGradient>
        </defs>
        <path
          d="M120 240 C290 190, 390 120, 560 95 C670 78, 740 40, 810 10 L810 175 C710 140, 610 165, 480 205 C350 245, 210 250, 120 240 Z"
          fill="url(#ap-aurora-1)"
        />
        <path
          d="M240 250 C420 185, 510 85, 675 55 C740 42, 785 20, 820 0 L820 115 C745 120, 665 160, 565 198 C450 242, 330 255, 240 250 Z"
          fill="url(#ap-aurora-2)"
        />
      </svg>
    </div>
  );
}

export function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="inline-flex items-center justify-center rounded-md border border-[#E3DCEF] bg-[#F6F3FC] px-1.5 py-0.5 font-mono text-[10px] font-medium leading-none text-[#5E5B72]">
      {children}
    </kbd>
  );
}

export function statusTone(status: string): Tone {
  const s = status.toLowerCase();
  if (
    ['active', 'approved', 'completed', 'verified', 'done', 'healthy', 'success', 'consumed', 'compensated', 'low', 'running'].includes(s)
  ) {
    return 'teal';
  }
  if (
    ['pending', 'pending_approval', 'paused', 'paused_hitl', 'in_progress', 'degraded', 'medium', 'clarify', 'approve_with_modifications', 'partially_completed', 'no_mutations_recorded', 'dispatched'].includes(s)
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
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 text-[11px] font-medium border rounded-full whitespace-nowrap ${style.wrap}`}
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
      transition={{ duration: 0.16, ease: 'easeOut' }}
      className={`glass-card rounded-2xl shadow-glass ${className}`}
    >
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-[#EDE8F6]">
          <div className="min-w-0">
            {title && (
              <h2 className="text-[14px] font-semibold tracking-tight text-[#181826] truncate">
                {title}
              </h2>
            )}
            {subtitle && <p className="text-[12px] text-[#68667A] mt-0.5 truncate">{subtitle}</p>}
          </div>
          {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
        </div>
      )}
      <div className="p-5">{children}</div>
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
  const iconWrap =
    tone === 'teal'
      ? 'bg-emerald-50 text-emerald-600 border-emerald-200'
      : tone === 'amber'
        ? 'bg-amber-50 text-amber-600 border-amber-200'
        : tone === 'red'
          ? 'bg-rose-50 text-rose-600 border-rose-200'
          : tone === 'blue'
            ? 'bg-indigo-50 text-indigo-600 border-indigo-200'
            : 'bg-[#F2ECFE] text-[#7C3AED] border-[#DDD3FA]';

  return (
    <div className="glass-card rounded-2xl px-4 py-3.5 shadow-glass transition-all duration-150 hover:border-[#D0C6E6]">
      <div className="flex items-center justify-between gap-2 text-[12px] font-medium text-[#5E5B72]">
        <span className="truncate">{label}</span>
        {icon && (
          <span className={`flex h-7 w-7 items-center justify-center rounded-lg border shrink-0 ${iconWrap}`}>
            {icon}
          </span>
        )}
      </div>
      <div className="mt-1.5 text-2xl font-bold tracking-tight text-[#181826] tabular-nums">
        {value}
      </div>
      {hint && <p className="mt-0.5 text-[11px] text-[#7E7B94] truncate">{hint}</p>}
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
    <div className="relative overflow-hidden rounded-2xl glass-card px-5 py-4 shadow-glass">
      <AuroraHeaderBackdrop />
      <div className="relative z-10 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-[#F2ECFE] border border-[#DDD3FA] px-2.5 py-0.5 text-[11px] font-medium text-[#6D28D9]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#7C3AED]" aria-hidden="true" />
            <span>{eyebrow}</span>
          </div>
          <h1 className="text-xl font-bold tracking-tight text-[#181826] mt-2">
            {title}
          </h1>
          <p className="text-[13px] text-[#5E5B72] mt-0.5 max-w-3xl leading-relaxed">{description}</p>
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
      </div>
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
      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-800 shadow-sm"
    >
      <div className="flex items-center gap-2 min-w-0">
        <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
        <span className="break-words font-medium">{message}</span>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="px-3 py-1 bg-white hover:bg-rose-100 border border-rose-200 rounded-lg text-rose-800 text-xs font-semibold transition-colors duration-150 focus-ring"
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
    <div className="flex flex-col items-center justify-center py-8 px-4 text-center border border-dashed border-[#DDD3FA] rounded-xl bg-[#FAF8FE]">
      <Inbox className="w-5 h-5 text-[#9B95B2] mb-2" />
      <div className="text-xs font-semibold text-[#181826]">{title}</div>
      <div className="text-[11px] text-[#68667A] mt-1 max-w-md">{description}</div>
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
    <div className="border border-[#E3DCEF] rounded-xl bg-[#FAF8FE] overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full flex items-center justify-between px-3 py-2 text-[11px] font-mono font-medium text-[#5E5B72] hover:text-[#181826] hover:bg-[#F2ECFE]/60 transition-colors duration-150 focus-ring"
      >
        <span>{label}</span>
        {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
      </button>
      {open && (
        <pre className="p-3 text-[11px] font-mono text-[#27243A] overflow-x-auto border-t border-[#E3DCEF] max-h-64 leading-relaxed bg-white/70">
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
    <div className="glass-card rounded-2xl overflow-hidden shadow-glass">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="w-full flex items-center justify-between gap-3 px-4 py-3 text-left hover:bg-[#F7F3FD] transition-colors duration-150 focus-ring"
      >
        <div className="flex items-center gap-2 min-w-0">
          {open ? (
            <ChevronDown className="w-4 h-4 text-[#7C3AED] shrink-0" />
          ) : (
            <ChevronRight className="w-4 h-4 text-[#7E7B94] shrink-0" />
          )}
          <div className="min-w-0">
            <span className="text-xs font-semibold text-[#181826]">{title}</span>
            {subtitle && <span className="ml-2 text-[11px] text-[#68667A] hidden sm:inline">{subtitle}</span>}
          </div>
        </div>
        {rightMeta && <div className="flex items-center gap-2 shrink-0">{rightMeta}</div>}
      </button>
      {open && <div className="border-t border-[#EDE8F6] p-4">{children}</div>}
    </div>
  );
}

export function SkeletonList({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-2" aria-busy="true" aria-label="Loading content">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="h-10 rounded-xl bg-[#EFEAFA] border border-[#E3DCEF] animate-pulse"
        />
      ))}
    </div>
  );
}
