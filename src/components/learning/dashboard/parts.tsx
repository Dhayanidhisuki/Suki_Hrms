'use client';

import type { ReactNode } from 'react';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';

/** Shared chrome for the Training Dashboard overview (Stitch redesign, 2026-11-29). */

export type ChipTone = 'success' | 'danger' | 'warning' | 'info' | 'neutral' | 'accent';

const CHIP: Record<ChipTone, { bg: string; fg: string }> = {
  success: { bg: 'var(--color-success-bg)', fg: 'var(--color-success-text)' },
  danger: { bg: 'var(--color-danger-bg)', fg: 'var(--color-danger-text)' },
  warning: { bg: 'var(--color-warning-bg)', fg: 'var(--color-warning-text)' },
  info: { bg: 'var(--color-info-bg)', fg: 'var(--color-info-text)' },
  neutral: { bg: 'var(--bg-subtle)', fg: 'var(--text-secondary)' },
  accent: { bg: 'var(--primary-light)', fg: 'var(--primary)' },
};

/** Solid tone colours (bars, icons, dots). */
export const TONE_SOLID: Record<Exclude<ChipTone, 'neutral'>, string> = {
  success: 'var(--color-success)',
  danger: 'var(--color-danger)',
  warning: 'var(--color-warning)',
  info: 'var(--color-info)',
  accent: 'var(--primary)',
};

/** Series colours for online vs classroom hours — both follow the colour theme and dark mode. */
export const SERIES = {
  online: 'color-mix(in srgb, var(--primary) 50%, var(--bg-card))',
  classroom: 'var(--primary)',
} as const;

/** Soft card shadow without a hard-coded colour. */
const SHADOW = '0 1px 2px color-mix(in srgb, var(--text-primary) 6%, transparent), 0 8px 24px -16px color-mix(in srgb, var(--text-primary) 22%, transparent)';

/** Small pill chip: "3 overdue", "8 attended". */
export function Chip({ tone, children, title }: { tone: ChipTone; children: ReactNode; title?: string }) {
  const c = CHIP[tone];
  return (
    <span title={title} className="inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums" style={{ backgroundColor: c.bg, color: c.fg }}>
      {children}
    </span>
  );
}

/** White rounded panel with a title, a one-line subtitle and a right-hand action. */
export function DashCard({ title, subtitle, actions, children, footer, className = '' }: {
  title?: ReactNode; subtitle?: ReactNode; actions?: ReactNode; children: ReactNode; footer?: ReactNode; className?: string;
}) {
  return (
    <section
      className={`flex h-full flex-col rounded-2xl border p-5 ${className}`}
      style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', boxShadow: SHADOW }}
    >
      {(title || actions) && (
        <header className="mb-4 flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
          <div className="min-w-0">
            {title && <h2 className="text-[15px] font-semibold leading-snug" style={{ color: 'var(--text-primary)' }}>{title}</h2>}
            {subtitle && <p className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>{subtitle}</p>}
          </div>
          {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className="min-w-0 flex-1">{children}</div>
      {footer && (
        <footer className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-xs" style={{ borderColor: 'var(--border-main)', color: 'var(--text-muted)' }}>
          {footer}
        </footer>
      )}
    </section>
  );
}

/** Text link in the primary colour — card header actions ("View all", "Calendar view"). */
export function CardLink({ href, children, chevron = false }: { href: string; children: ReactNode; chevron?: boolean }) {
  return (
    <Link href={href} className="inline-flex items-center gap-0.5 whitespace-nowrap text-xs font-semibold hover:underline" style={{ color: 'var(--primary)' }}>
      {children}
      {chevron && <ChevronRight size={14} aria-hidden />}
    </Link>
  );
}

/** One KPI tile of the top row: label, icon chip, big figure, a body slot and a footer caption. */
export function KpiTile({ label, icon, tone = 'accent', corner, value, suffix, children, footer, footerTone }: {
  label: string;
  icon?: ReactNode;
  tone?: Exclude<ChipTone, 'neutral'>;
  /** Replaces the icon chip (e.g. an "Action needed" pill). */
  corner?: ReactNode;
  value?: ReactNode;
  suffix?: string;
  children?: ReactNode;
  footer?: ReactNode;
  footerTone?: ChipTone;
}) {
  const chip = CHIP[tone];
  return (
    <div
      className="flex min-h-[176px] flex-col rounded-2xl border p-4"
      style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)', boxShadow: SHADOW }}
    >
      <div className="flex items-start justify-between gap-2">
        <p className="text-[13px] font-medium leading-snug" style={{ color: 'var(--text-secondary)' }}>{label}</p>
        {corner ?? (icon && (
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg [&_svg]:h-4 [&_svg]:w-4" style={{ backgroundColor: chip.bg, color: TONE_SOLID[tone] }}>
            {icon}
          </span>
        ))}
      </div>
      {value !== undefined && (
        <div className="mt-3 flex items-baseline gap-1.5">
          <span className="text-[28px] font-bold leading-none tracking-tight tabular-nums" style={{ color: 'var(--text-primary)' }}>{value}</span>
          {suffix && <span className="text-sm font-medium" style={{ color: 'var(--text-muted)' }}>{suffix}</span>}
        </div>
      )}
      {children && <div className="mt-2.5">{children}</div>}
      {footer && (
        <div className="mt-auto flex items-center gap-1 pt-3 text-xs font-medium [&_svg]:h-3.5 [&_svg]:w-3.5 [&_svg]:shrink-0" style={{ color: footerTone ? CHIP[footerTone].fg : 'var(--text-muted)' }}>
          {footer}
        </div>
      )}
    </div>
  );
}

/** Thin progress bar. */
export function Bar({ pct, color, className = 'h-1.5' }: { pct: number; color: string; className?: string }) {
  return (
    <div className={`w-full overflow-hidden rounded-full ${className}`} style={{ backgroundColor: 'var(--bg-subtle)' }}>
      <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${Math.max(0, Math.min(100, pct))}%`, backgroundColor: color }} />
    </div>
  );
}

/** Grey placeholder block while the dashboard loads. */
export function SkeletonBlock({ className = 'h-40' }: { className?: string }) {
  return <div className={`animate-pulse rounded-2xl border ${className}`} style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }} />;
}

/** Quiet one-line empty message inside a card. */
export function EmptyLine({ children }: { children: ReactNode }) {
  return <p className="rounded-xl px-3 py-6 text-center text-sm" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }}>{children}</p>;
}

/** Initials avatar for a person row. */
export function Initials({ name }: { name: string }) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const text = ((parts[0]?.[0] ?? '') + (parts.length > 1 ? parts[parts.length - 1]![0] : '')).toUpperCase() || '?';
  return (
    <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}>
      {text}
    </span>
  );
}
