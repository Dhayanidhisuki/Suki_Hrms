'use client';

import type { ReactNode } from 'react';

/** Shared chrome for the Learning Dashboard overview (Idea A, 2026-11-28). */

export type ChipTone = 'success' | 'danger' | 'warning' | 'info' | 'neutral';

const CHIP: Record<ChipTone, { bg: string; fg: string }> = {
  success: { bg: 'var(--color-success-bg)', fg: 'var(--color-success-text)' },
  danger: { bg: 'var(--color-danger-bg)', fg: 'var(--color-danger-text)' },
  warning: { bg: 'var(--color-warning-bg)', fg: 'var(--color-warning-text)' },
  info: { bg: 'var(--color-info-bg)', fg: 'var(--color-info-text)' },
  neutral: { bg: 'var(--bg-subtle)', fg: 'var(--text-secondary)' },
};

/** Small pill chip: "3 overdue", "8 attended". */
export function Chip({ tone, children }: { tone: ChipTone; children: ReactNode }) {
  const c = CHIP[tone];
  return (
    <span className="inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums" style={{ backgroundColor: c.bg, color: c.fg }}>
      {children}
    </span>
  );
}

/** White rounded panel with an optional header row. */
export function DashCard({ title, subtitle, actions, children, className = '' }: { title?: ReactNode; subtitle?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl border p-4 ${className}`} style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
      {(title || actions) && (
        <header className="mb-3 flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            {title && <h2 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{title}</h2>}
            {subtitle && <p className="mt-0.5 text-xs" style={{ color: 'var(--text-muted)' }}>{subtitle}</p>}
          </div>
          {actions}
        </header>
      )}
      {children}
    </section>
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
