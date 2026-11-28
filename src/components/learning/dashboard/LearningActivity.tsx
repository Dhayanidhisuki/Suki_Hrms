'use client';

import { useState } from 'react';
import { Tabs } from '@/components/ui';
import type { ActivitySeries } from '@/lib/learning/dashboardExtras';
import { DashCard, EmptyLine } from './parts';

type Range = 'day' | 'week' | 'month';

/** Series colours — mid-tones that read on light and dark cards. */
const TOTAL = 'var(--primary)';
const ONLINE = '#6366f1';
const CLASSROOM = '#14b8a6';

const RANGE_NOTE: Record<Range, string> = { day: 'last 7 days', week: 'last 8 weeks', month: 'last 6 months' };
const fmt = (n: number) => (Math.round(n * 10) / 10).toLocaleString('en-IN');

/** Chart box in SVG units; lines are drawn with preserveAspectRatio="none", dots and labels in HTML so they don't stretch. */
const W = 600;
const H = 180;
const PAD_Y = 14;

/** Line chart of learning hours: total (area), online (video + tests) and classroom (session hours × attendees). */
export default function LearningActivity({ activity }: { activity: ActivitySeries | null }) {
  const [range, setRange] = useState<Range>('week');
  const buckets = activity?.[range] ?? [];
  const totals = buckets.map((b) => b.online + b.classroom);
  const max = Math.max(1, ...totals);
  const total = totals.reduce((n, v) => n + v, 0);
  const n = buckets.length;
  const xPct = (i: number) => (n <= 1 ? 50 : (i / (n - 1)) * 100);
  const yPct = (v: number) => ((PAD_Y + (1 - v / max) * (H - PAD_Y * 2)) / H) * 100;
  const pts = (vals: number[]) => vals.map((v, i) => `${(xPct(i) / 100) * W},${(yPct(v) / 100) * H}`);
  const line = (vals: number[]) => `M${pts(vals).join(' L')}`;
  const area = (vals: number[]) => `${line(vals)} L${W},${H} L0,${H} Z`;
  const online = buckets.map((b) => b.online);
  const classroom = buckets.map((b) => b.classroom);

  return (
    <DashCard
      title="Learning activity"
      subtitle={`${fmt(total)} learning hours · ${RANGE_NOTE[range]}`}
      actions={(
        <Tabs<Range>
          variant="segmented"
          active={range}
          onChange={setRange}
          tabs={[{ key: 'day', label: 'Daily' }, { key: 'week', label: 'Weekly' }, { key: 'month', label: 'Monthly' }]}
        />
      )}
    >
      {!activity || n === 0 ? (
        <EmptyLine>Learning activity is not available right now.</EmptyLine>
      ) : (
        <>
          <div className="relative h-48 w-full" role="img" aria-label={`Learning hours, ${RANGE_NOTE[range]}: ${buckets.map((b, i) => `${b.label} ${fmt(totals[i]!)} h`).join(', ')}`}>
            {/* Grid lines at 0, ½ and max. */}
            {[0, 0.5, 1].map((g) => (
              <div key={g} className="absolute inset-x-0 border-t border-dashed" style={{ top: `${yPct(max * g)}%`, borderColor: 'var(--border-main)' }}>
                <span className="absolute -top-2.5 right-0 bg-[var(--bg-card)] pl-1 text-[10px] tabular-nums" style={{ color: 'var(--text-muted)' }}>{fmt(max * g)} h</span>
              </div>
            ))}
            <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible" aria-hidden>
              <path d={area(totals)} fill={TOTAL} fillOpacity={0.1} />
              <path d={line(totals)} fill="none" stroke={TOTAL} strokeWidth={2.5} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
              <path d={line(classroom)} fill="none" stroke={CLASSROOM} strokeWidth={1.75} strokeDasharray="5 4" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
              <path d={line(online)} fill="none" stroke={ONLINE} strokeWidth={1.75} strokeDasharray="2 3" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
            </svg>
            {buckets.map((b, i) => (
              <div
                key={b.label}
                className="group absolute -translate-x-1/2 -translate-y-1/2"
                style={{ left: `${xPct(i)}%`, top: `${yPct(totals[i]!)}%` }}
              >
                <span className="block h-2.5 w-2.5 rounded-full border-2" style={{ backgroundColor: 'var(--bg-card)', borderColor: TOTAL }} />
                <span className="pointer-events-none absolute bottom-4 left-1/2 hidden -translate-x-1/2 whitespace-nowrap rounded-lg border px-2 py-1 text-[11px] shadow-sm group-hover:block" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-main)', color: 'var(--text-primary)' }}>
                  <b>{b.label}</b> · {fmt(totals[i]!)} h<br />
                  <span style={{ color: 'var(--text-muted)' }}>{fmt(b.online)} online · {fmt(b.classroom)} classroom</span>
                </span>
              </div>
            ))}
          </div>
          <div className="relative mt-2 h-4">
            {buckets.map((b, i) => (
              <span key={b.label} className="absolute -translate-x-1/2 whitespace-nowrap text-[10px]" style={{ left: `${xPct(i)}%`, color: 'var(--text-muted)' }}>{b.label}</span>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1">
            {([['Total', TOTAL, 'solid'], ['Online', ONLINE, 'dotted'], ['Classroom', CLASSROOM, 'dashed']] as const).map(([label, c, s]) => (
              <span key={label} className="inline-flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                <span className="w-4 border-t-2" style={{ borderColor: c, borderStyle: s }} />{label}
              </span>
            ))}
          </div>
        </>
      )}
    </DashCard>
  );
}
