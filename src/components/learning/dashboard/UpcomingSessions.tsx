'use client';

import Link from 'next/link';
import { Chip, DashCard, EmptyLine } from './parts';

export interface UpcomingSession {
  id: number;
  title: string | null;
  scheduledDate: string | null;
  startTime: string | null;
  endTime?: string | null;
  method: string | null;
  maxParticipants?: number | null;
  trainingProgram: { name: string } | null;
  nominations: { id: number }[];
}

/** Left-edge colours cycle so neighbouring sessions are easy to tell apart. */
const EDGE = ['var(--primary)', 'var(--color-info)', 'var(--color-success)', 'var(--color-warning)'];

const dateLabel = (iso: string | null) => {
  if (!iso) return 'Date to be set';
  // Session dates are SQL `date` columns (UTC midnight) — read them in UTC.
  return new Date(iso).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
};

function Seats({ s }: { s: UpcomingSession }) {
  const n = s.nominations.length;
  if (s.maxParticipants == null || s.maxParticipants <= 0) return <Chip tone={n ? 'info' : 'neutral'}>{n} nominated</Chip>;
  const left = s.maxParticipants - n;
  if (left <= 0) return <Chip tone="danger">Full</Chip>;
  return <Chip tone={left <= 3 ? 'warning' : 'success'}>{left} {left === 1 ? 'seat' : 'seats'} left</Chip>;
}

/** Upcoming classroom sessions as compact rows. */
export default function UpcomingSessions({ rows }: { rows: UpcomingSession[] }) {
  return (
    <DashCard
      title="Upcoming sessions"
      actions={<Link href="/learning/training-calendar" className="text-xs font-semibold" style={{ color: 'var(--primary)' }}>Calendar</Link>}
    >
      {rows.length === 0 ? (
        <EmptyLine>No upcoming training sessions.</EmptyLine>
      ) : (
        <ul className="space-y-2">
          {rows.map((s, i) => (
            <li
              key={s.id}
              className="flex items-center gap-3 rounded-xl border py-2 pl-3 pr-3"
              style={{ borderColor: 'var(--border-main)', borderLeftWidth: 3, borderLeftColor: EDGE[i % EDGE.length] }}
            >
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium" style={{ color: 'var(--text-primary)' }}>{s.trainingProgram?.name ?? s.title ?? 'Training session'}</div>
                <div className="truncate text-xs tabular-nums" style={{ color: 'var(--text-muted)' }}>
                  {dateLabel(s.scheduledDate)}
                  {s.startTime ? ` · ${s.startTime}${s.endTime ? `–${s.endTime}` : ''}` : ''}
                  {s.method ? ` · ${s.method.replace(/_/g, ' ').toLowerCase()}` : ''}
                </div>
              </div>
              <Seats s={s} />
            </li>
          ))}
        </ul>
      )}
    </DashCard>
  );
}
