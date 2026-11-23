'use client';

/**
 * Admin › Users — one login-limit card: Used / Given with a progress bar
 * (2026-11-23). "Given" is the limit Suki sets per company in Superadmin ›
 * Companies; raising it there shows here on the next load.
 */

import type { LucideIcon } from 'lucide-react';
import { StatusBadge } from '@/components/ui';

export interface SeatCount {
  used: number;
  limit: number | null;
}

export default function LoginSeatCard({ label, icon: Icon, seat }: { label: string; icon: LucideIcon; seat?: SeatCount }) {
  const used = seat?.used ?? 0;
  const given = seat?.limit ?? null;
  const left = given == null ? null : Math.max(0, given - used);
  const pct = given ? Math.min(100, Math.round((used / given) * 100)) : 0;
  const tone: 'success' | 'warning' | 'danger' | 'neutral' =
    given == null ? 'neutral' : left === 0 ? 'danger' : left! <= 2 || pct >= 90 ? 'warning' : 'success';
  const barColor =
    tone === 'danger' ? 'var(--color-danger)' : tone === 'warning' ? 'var(--color-warning)' : 'var(--primary)';

  return (
    <div
      className="rounded-2xl border p-4 shadow-sm"
      style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span
            className="flex h-9 w-9 items-center justify-center rounded-xl"
            style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}
          >
            <Icon className="h-4.5 w-4.5" />
          </span>
          <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
            {label}
          </span>
        </div>
        {seat && (
          <StatusBadge tone={tone}>
            {given == null ? 'No limit' : left === 0 ? 'Full' : `${left} left`}
          </StatusBadge>
        )}
      </div>

      <div className="mt-4 grid grid-cols-3 items-end gap-2">
        <Stat label="Used" value={seat ? used : '—'} />
        <Stat label="Given" value={seat ? (given ?? '∞') : '—'} />
        <Stat label="Remaining" value={seat ? (left ?? '∞') : '—'} accent={tone === 'danger' ? 'var(--color-danger)' : undefined} />
      </div>

      <div className="mt-3 h-2 w-full overflow-hidden rounded-full" style={{ backgroundColor: 'var(--border-main)' }}>
        <div className="h-full rounded-full transition-all" style={{ width: `${given == null ? 0 : pct}%`, backgroundColor: barColor }} />
      </div>
      <p className="mt-2 text-xs" style={{ color: tone === 'danger' ? 'var(--color-danger)' : 'var(--text-muted)' }}>
        {!seat
          ? ' '
          : given == null
            ? 'No limit set — Suki sets it in Superadmin.'
            : left === 0
              ? 'Limit reached — contact the Suki team to add more.'
              : `${used} of ${given} used (${pct}%).`}
      </p>
    </div>
  );
}

function Stat({ label, value, accent }: { label: string; value: number | string; accent?: string }) {
  return (
    <div>
      <div className="text-[11px] font-medium uppercase tracking-wide" style={{ color: 'var(--text-muted)' }}>
        {label}
      </div>
      <div className="text-2xl font-bold tabular-nums" style={{ color: accent ?? 'var(--text-primary)' }}>
        {value}
      </div>
    </div>
  );
}
