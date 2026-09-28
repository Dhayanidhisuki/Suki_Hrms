'use client';

import type { BadgeTone } from './StatusBadge';

/** Plain `[label, value]` for a default-coloured row, or an object when a row needs its own tone (e.g. a "Rejected" count in danger). */
export type SummaryListRow = [string, string | number] | { label: string; value: string | number; tone?: BadgeTone };

const TONE_VAR: Partial<Record<BadgeTone, string>> = {
  success: 'var(--color-success)',
  danger: 'var(--color-danger)',
  warning: 'var(--color-warning)',
  info: 'var(--color-info)',
  accent: 'var(--primary)',
};

/** Titled label/value list — a compact card for a handful of related stats (a "Mispunch" or "Permission" panel of pending/approved/rejected counts, say). */
export default function SummaryList({ title, rows }: { title: string; rows: SummaryListRow[] }) {
  return (
    <div className="rounded-lg border" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
      <div className="border-b px-3 py-2 text-xs font-semibold uppercase tracking-wide" style={{ borderColor: 'var(--border-main)', color: 'var(--text-muted)' }}>
        {title}
      </div>
      <dl className="divide-y text-sm" style={{ borderColor: 'var(--border-main)' }}>
        {rows.map((row, i) => {
          const isTuple = Array.isArray(row);
          const label = isTuple ? row[0] : row.label;
          const value = isTuple ? row[1] : row.value;
          const tone = isTuple ? undefined : row.tone;
          const isZero = typeof value === 'number' && value === 0;
          return (
            <div key={`${label}-${i}`} className="flex items-center justify-between px-3 py-1.5" style={{ borderColor: 'var(--border-main)' }}>
              <dt style={{ color: 'var(--text-muted)' }}>{label}</dt>
              <dd
                className="font-medium tabular-nums"
                style={{ color: isZero ? 'var(--text-muted)' : tone ? TONE_VAR[tone] ?? 'var(--text-primary)' : 'var(--text-primary)', opacity: isZero ? 0.7 : 1 }}
              >
                {value}
              </dd>
            </div>
          );
        })}
      </dl>
    </div>
  );
}
