'use client';

import { useState } from 'react';
import { Tabs } from '@/components/ui';
import type { ActivitySeries } from '@/lib/learning/dashboardExtras';
import { DashCard, EmptyLine, SERIES } from './parts';

type Range = 'day' | 'week' | 'month';

const TITLE: Record<Range, string> = { day: 'Training hours by day', week: 'Training hours by week', month: 'Training hours by month' };
const NOTE: Record<Range, string> = { day: 'last 7 days', week: 'last 8 weeks', month: 'last 6 months' };
const TOTAL_LABEL: Record<Range, string> = { day: '7-day total', week: '8-week total', month: '6-month total' };
const fmt = (n: number) => (Math.round(n * 10) / 10).toLocaleString('en-IN');

function Legend() {
  return (
    <span className="flex items-center gap-3 text-[11px]" style={{ color: 'var(--text-muted)' }}>
      {([['Online', SERIES.online], ['Classroom', SERIES.classroom]] as const).map(([label, c]) => (
        <span key={label} className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: c }} aria-hidden />{label}
        </span>
      ))}
    </span>
  );
}

/** Stacked bars of learning hours: online (video + tests) and classroom (session hours × attendees). */
export default function LearningActivity({ activity }: { activity: ActivitySeries | null }) {
  const [range, setRange] = useState<Range>('month');
  const buckets = activity?.[range] ?? [];
  const totals = buckets.map((b) => b.online + b.classroom);
  const max = Math.max(1, ...totals);
  const sum = totals.reduce((n, v) => n + v, 0);
  const onlineSum = buckets.reduce((n, b) => n + b.online, 0);
  const classroomSum = sum - onlineSum;
  const lead = sum > 0 && onlineSum !== classroomSum
    ? classroomSum > onlineSum
      ? `Classroom leading (${Math.round((classroomSum / sum) * 100)}%)`
      : `Online leading (${Math.round((onlineSum / sum) * 100)}%)`
    : null;

  return (
    <DashCard
      title={TITLE[range]}
      subtitle={`Online vs classroom · ${NOTE[range]}`}
      actions={(
        <div className="flex flex-col items-end gap-2">
          <Tabs<Range>
            variant="segmented"
            active={range}
            onChange={setRange}
            tabs={[{ key: 'day', label: 'Daily' }, { key: 'week', label: 'Weekly' }, { key: 'month', label: 'Monthly' }]}
          />
          <Legend />
        </div>
      )}
      footer={buckets.length > 0 ? (
        <>
          <span>{TOTAL_LABEL[range]}: <b className="tabular-nums" style={{ color: 'var(--text-primary)' }}>{fmt(sum)} hrs</b></span>
          {lead && <span className="font-semibold" style={{ color: 'var(--primary)' }}>{lead}</span>}
        </>
      ) : undefined}
    >
      {!activity || buckets.length === 0 ? (
        <EmptyLine>Training hours are not available right now.</EmptyLine>
      ) : (
        <div
          className="flex h-56 items-end gap-2 sm:gap-3"
          role="img"
          aria-label={`Training hours, ${NOTE[range]}: ${buckets.map((b, i) => `${b.label} ${fmt(totals[i]!)} h (${fmt(b.online)} online, ${fmt(b.classroom)} classroom)`).join('; ')}`}
        >
          {buckets.map((b, i) => {
            const total = totals[i]!;
            const last = i === buckets.length - 1;
            return (
              <div key={`${b.label}-${i}`} className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5">
                <span className="text-[10px] font-semibold tabular-nums" style={{ color: last ? 'var(--primary)' : 'var(--text-muted)' }}>
                  {total > 0 ? `${fmt(total)}h` : ''}
                </span>
                <div
                  className="flex w-full max-w-12 flex-col overflow-hidden rounded-t-md transition-opacity group-hover:opacity-85"
                  style={{
                    height: `${total > 0 ? Math.max(3, (total / max) * 74) : 0}%`,
                    boxShadow: last && total > 0 ? '0 0 0 2px var(--bg-card), 0 0 0 3.5px var(--primary-subtle)' : undefined,
                  }}
                  title={`${b.label}: ${fmt(total)} h — ${fmt(b.online)} online · ${fmt(b.classroom)} classroom`}
                >
                  {b.classroom > 0 && <span style={{ flexGrow: b.classroom, backgroundColor: SERIES.classroom }} />}
                  {b.online > 0 && <span style={{ flexGrow: b.online, backgroundColor: SERIES.online }} />}
                </div>
                <span
                  className="w-full truncate text-center text-[11px]"
                  style={{ color: last ? 'var(--text-primary)' : 'var(--text-muted)', fontWeight: last ? 600 : 400 }}
                >
                  {b.label}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </DashCard>
  );
}
