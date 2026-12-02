'use client';

import { ReactNode } from 'react';

export type BadgeTone = 'success' | 'warning' | 'danger' | 'info' | 'neutral' | 'accent';

const tones: Record<BadgeTone, { bg: string; fg: string }> = {
  success: { bg: 'var(--color-success-bg)', fg: 'var(--color-success)' },
  warning: { bg: 'var(--color-warning-bg)', fg: 'var(--color-warning)' },
  danger: { bg: 'var(--color-danger-bg)', fg: 'var(--color-danger)' },
  info: { bg: 'var(--color-info-bg)', fg: 'var(--color-info)' },
  accent: { bg: 'var(--primary-light)', fg: 'var(--primary)' },
  neutral: { bg: 'var(--bg-subtle)', fg: 'var(--text-muted)' },
};

/** The same bg/fg CSS-variable pair StatusBadge itself renders with, for a page that needs to colour something other than a `<StatusBadge>` (e.g. a custom-shaped grid cell) with the exact same tone. */
export function toneColors(tone: BadgeTone): { bg: string; fg: string } {
  return tones[tone];
}

interface StatusBadgeProps {
  tone?: BadgeTone;
  children: ReactNode;
  /** Show a small leading dot in the tone colour. */
  dot?: boolean;
  size?: 'xs' | 'sm';
  title?: string;
  /** Override colours entirely (e.g. admin-configured leave-type colour). */
  color?: string;
  className?: string;
}

/**
 * Compact pill for statuses/tags. Tone-driven so light and dark themes both
 * look right; pass `color` to force a specific hex (calendar leave types).
 */
export default function StatusBadge({ tone = 'neutral', children, dot, size = 'xs', title, color, className = '' }: StatusBadgeProps) {
  const t = tones[tone];
  const bg = color ? `${color}22` : t.bg;
  const fg = color ?? t.fg;
  return (
    <span
      title={title}
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border font-semibold ${size === 'xs' ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs'} ${className}`}
      style={{ backgroundColor: bg, color: fg, borderColor: `${fg}40` }}
    >
      {dot && <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: fg }} aria-hidden />}
      {children}
    </span>
  );
}

/** Map common workflow statuses to a tone so pages don't each hand-roll a colour table. */
export function statusTone(status: string | null | undefined): BadgeTone {
  const s = (status ?? '').toLowerCase();
  if (['approved', 'ok', 'active', 'locked', 'posted', 'present', 'paid', 'completed'].includes(s)) return 'success';
  if (['pending', 'pending_manager', 'pending_hr', 'calculated', 'validated', 'submitted', 'hold', 'halfday'].includes(s)) return 'warning';
  if (['rejected', 'inactive', 'absent', 'failed', 'cancelled', 'revoked'].includes(s)) return 'danger';
  if (['draft', 'weeklyoff', 'holiday'].includes(s)) return 'info';
  return 'neutral';
}

/**
 * Tone for a day-level attendance status — shared by every page that shows
 * one (Daily Attendance's Status column, Monthly Attendance's day grid,
 * Attendance Overview's day-by-day view), so the same status never reads as
 * a different colour depending which screen you're on.
 */
export function attendanceStatusTone(status: string | null | undefined): BadgeTone {
  const s = (status ?? '').toLowerCase();
  if (['present', 'onduty'].includes(s)) return 'success';
  if (['absent', 'lop', 'missingpunch'].includes(s)) return 'danger';
  if (['halfday', 'permission'].includes(s)) return 'warning';
  if (['weeklyoff', 'holiday'].includes(s)) return 'info';
  if (s === 'leave') return 'neutral';
  return 'neutral';
}

/**
 * Tone for a leave-application status. 'cancelled' is a withdrawal, not a
 * denial — kept neutral rather than falling through to statusTone()'s
 * 'rejected' handling, which would otherwise paint it the same red as an
 * actual rejection.
 */
export function leaveStatusTone(status: string | null | undefined): BadgeTone {
  return status === 'cancelled' ? 'neutral' : statusTone(status);
}

/**
 * Tone for a monthly-summary period status (Time Office Final's per-employee
 * status, Monthly Attendance's freeze state) — one mapping so "FROZEN" reads
 * the same colour everywhere it appears.
 */
export function periodStatusTone(status: string | null | undefined): BadgeTone {
  const s = (status ?? '').toUpperCase();
  if (s === 'OPEN') return 'warning';
  if (s === 'FINALIZED') return 'info';
  if (s === 'FROZEN' || s === 'READY_FOR_PAYROLL') return 'success';
  return 'neutral';
}
