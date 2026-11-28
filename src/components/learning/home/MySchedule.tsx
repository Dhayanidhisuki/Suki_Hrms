/**
 * "My schedule" — pending practical checks (waiting on the supervisor),
 * classroom sessions the employee is nominated for, and course due dates.
 * Each row has a coloured left edge by kind and its date/time.
 */

'use client';

import { CalendarClock } from 'lucide-react';
import { HomeCard, fmtDate, type Home } from './HomeParts';

type Row = Home['schedule'][number];

function edge(r: Row) {
  if (r.kind === 'CHECK') return 'var(--color-warning)';
  if (r.kind === 'SESSION') return 'var(--primary)';
  return r.overdue ? 'var(--color-danger)' : 'var(--color-info)';
}

function sub(r: Row) {
  if (r.kind === 'CHECK') return r.detail ? `${r.detail} · asked ${fmtDate(r.date)}` : `Asked ${fmtDate(r.date)}`;
  if (r.kind === 'SESSION') return 'Classroom session';
  return r.overdue ? 'Course overdue' : 'Course due';
}

export default function MySchedule({ rows }: { rows: Row[] }) {
  return (
    <HomeCard title="My schedule" icon={<CalendarClock className="h-4 w-4" style={{ color: 'var(--primary)' }} />}>
      {rows.length === 0 ? (
        <p className="py-6 text-center text-sm" style={{ color: 'var(--text-muted)' }}>No sessions, checks or due dates coming up.</p>
      ) : (
        <ul className="space-y-2">
          {rows.map((r, i) => (
            <li key={i} className="flex items-center gap-3 rounded-xl border border-l-4 px-3 py-2"
              style={{ borderColor: 'var(--border-main)', borderLeftColor: edge(r), backgroundColor: 'var(--bg-card)' }}>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{r.title}</span>
                <span className="block truncate text-xs" style={{ color: 'var(--text-muted)' }}>{sub(r)}</span>
              </span>
              <span className="shrink-0 text-right text-xs tabular-nums">
                {r.kind === 'CHECK' ? (
                  <span className="rounded-full px-2 py-0.5 font-semibold" style={{ backgroundColor: 'var(--color-warning-bg)', color: 'var(--color-warning-text)' }}>Pending</span>
                ) : (
                  <>
                    <span className="block font-semibold" style={{ color: r.overdue ? 'var(--color-danger)' : 'var(--text-primary)' }}>{fmtDate(r.date)}</span>
                    {r.time && <span className="block" style={{ color: 'var(--text-muted)' }}>{r.time}{r.endTime ? `–${r.endTime}` : ''}</span>}
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </HomeCard>
  );
}
