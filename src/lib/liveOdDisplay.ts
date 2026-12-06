/**
 * Shared display rules for live On-Duty (src/lib/liveOnDuty.ts) — client-safe.
 * Red while pending (not counted yet), green once approved (counted), grey and
 * struck through when rejected / revoked.
 */
import type { CSSProperties } from 'react';

export type LiveOdState = 'pending' | 'approved' | 'rejected';

export function liveOdState(status: string): LiveOdState {
  if (status === 'approved') return 'approved';
  if (status === 'rejected' || status === 'revoked' || status === 'cancelled') return 'rejected';
  return 'pending';
}

export const LIVE_OD_STATE_LABEL: Record<LiveOdState, string> = {
  pending: 'Pending approval',
  approved: 'Approved',
  rejected: 'Rejected',
};

/** Text colour for an OD time. */
export function liveOdTimeStyle(state: LiveOdState): CSSProperties {
  if (state === 'approved') return { color: 'var(--color-success)', fontWeight: 600 };
  if (state === 'rejected') return { color: 'var(--text-muted)', textDecoration: 'line-through' };
  return { color: 'var(--color-danger)', fontWeight: 600 };
}

/** Background strip for the OD line under an attendance row. */
export function liveOdStripStyle(state: LiveOdState): CSSProperties {
  if (state === 'approved') return { background: 'var(--color-success-bg)', color: 'var(--color-success)' };
  if (state === 'rejected') return { background: 'var(--bg-subtle)', color: 'var(--text-muted)' };
  return { background: 'var(--color-danger-bg)', color: 'var(--color-danger)' };
}

/** Corner colour on a Monthly Attendance day. */
export function liveOdCornerColor(state: LiveOdState): string {
  if (state === 'approved') return 'var(--color-success)';
  if (state === 'rejected') return 'var(--text-muted)';
  return 'var(--color-danger)';
}

/** "HH:MM" of a stored IST wall-clock time (ISO string or Date); '—' when empty. */
export function odHm(v: string | Date | null | undefined): string {
  if (!v) return '—';
  const iso = typeof v === 'string' ? v : v.toISOString();
  return iso.slice(11, 16);
}

/** Minutes between two wall-clock times, as "3h 40m". */
export function odDuration(from: string | Date | null | undefined, to: string | Date | null | undefined): string {
  if (!from || !to) return '';
  const mins = Math.max(0, Math.round((new Date(to).getTime() - new Date(from).getTime()) / 60000));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h ? `${h}h ${String(m).padStart(2, '0')}m` : `${m}m`;
}

export const LIVE_OD_ENDED_LABEL: Record<string, string> = {
  employee: 'Ended OD',
  punch_out: 'Punched out on OD',
  day_end: 'Not ended — day closed at OD out',
  rejected: 'Rejected while on OD',
};
