'use client';

import { MapPin, MonitorPlay, UserRound } from 'lucide-react';
import { CardLink, Chip, DashCard, EmptyLine } from './parts';

export interface UpcomingSession {
  id: number;
  title: string | null;
  scheduledDate: string | null;
  startTime: string | null;
  endTime?: string | null;
  method: string | null;
  maxParticipants?: number | null;
  trainerId?: number | null;
  venueId?: number | null;
  meetingLink?: string | null;
  trainingProgram: { name: string } | null;
  nominations: { id: number }[];
}

/** This month's classroom turnout, shown under the card title. */
export interface ClassroomMonth { nominees: number; attended: number; absent: number }

const SHOW = 5;

// Session dates are SQL `date` columns (UTC midnight) — read them in UTC.
const part = (iso: string, opts: Intl.DateTimeFormatOptions) => new Date(iso).toLocaleDateString('en-IN', { ...opts, timeZone: 'UTC' });

function DateBlock({ iso, time }: { iso: string | null; time: string | null }) {
  return (
    <div className="flex w-14 shrink-0 flex-col items-center justify-center rounded-xl py-1.5 text-center" style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}>
      {iso ? (
        <>
          <span className="text-[10px] font-semibold uppercase tracking-wide">{part(iso, { month: 'short' })}</span>
          <span className="text-lg font-bold leading-tight tabular-nums">{part(iso, { day: '2-digit' })}</span>
        </>
      ) : (
        <span className="px-1 text-[10px] font-semibold leading-tight">Date to be set</span>
      )}
      {time && <span className="text-[10px] tabular-nums" style={{ color: 'var(--text-muted)' }}>{time}</span>}
    </div>
  );
}

function Seats({ s }: { s: UpcomingSession }) {
  const n = s.nominations.length;
  if (s.maxParticipants == null || s.maxParticipants <= 0) {
    return <Chip tone={n ? 'info' : 'neutral'}>{n} nominated</Chip>;
  }
  const left = s.maxParticipants - n;
  return (
    <div className="flex flex-col items-end gap-1">
      <span className="text-xs tabular-nums" style={{ color: 'var(--text-secondary)' }}>{n} / {s.maxParticipants} booked</span>
      {left <= 0
        ? <Chip tone="danger">Full</Chip>
        : <Chip tone={left <= 3 ? 'warning' : 'success'}>{left} {left === 1 ? 'seat' : 'seats'} left</Chip>}
    </div>
  );
}

/** Upcoming classroom sessions: date block, program, trainer, venue and seats. */
export default function UpcomingSessions({ rows, trainers, venues, month }: {
  rows: UpcomingSession[];
  trainers?: Map<number, string>;
  venues?: Map<number, string>;
  month?: ClassroomMonth | null;
}) {
  const shown = rows.slice(0, SHOW);
  return (
    <DashCard
      title="Upcoming classroom sessions"
      subtitle={month
        ? `This month: ${month.nominees} nominees · ${month.attended} attended · ${month.absent} absent`
        : 'Scheduled sessions, soonest first'}
      actions={<CardLink href="/learning/training-calendar">Calendar view</CardLink>}
      footer={rows.length > SHOW ? <span>Showing the next {SHOW} of {rows.length} sessions</span> : undefined}
    >
      {rows.length === 0 ? (
        <EmptyLine>No upcoming training sessions.</EmptyLine>
      ) : (
        <ul className="space-y-2.5">
          {shown.map((s) => {
            const trainer = s.trainerId != null ? trainers?.get(s.trainerId) : undefined;
            const venue = s.venueId != null ? venues?.get(s.venueId) : undefined;
            const method = s.method ? s.method.replace(/_/g, ' ').toLowerCase() : null;
            const time = s.startTime ? `${s.startTime}${s.endTime ? `–${s.endTime}` : ''}` : null;
            return (
              <li key={s.id} className="flex items-center gap-3 rounded-xl border p-2.5" style={{ borderColor: 'var(--border-main)' }}>
                <DateBlock iso={s.scheduledDate} time={s.startTime} />
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="truncate text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
                    {s.trainingProgram?.name ?? s.title ?? 'Training session'}
                  </div>
                  <div className="flex items-center gap-1 truncate text-xs" style={{ color: 'var(--text-muted)' }}>
                    <UserRound size={12} className="shrink-0" aria-hidden />
                    <span className="truncate">Trainer: <span style={{ color: 'var(--text-secondary)' }}>{trainer ?? 'Not set'}</span></span>
                  </div>
                  <div className="flex items-center gap-1 truncate text-xs" style={{ color: 'var(--text-muted)' }}>
                    {venue || !s.meetingLink ? <MapPin size={12} className="shrink-0" aria-hidden /> : <MonitorPlay size={12} className="shrink-0" aria-hidden />}
                    <span className="truncate">
                      {venue ?? (s.meetingLink ? 'Online meeting' : 'Venue not set')}
                      {method ? ` · ${method}` : ''}
                      {time && s.endTime ? ` · ${time}` : ''}
                    </span>
                  </div>
                </div>
                <Seats s={s} />
              </li>
            );
          })}
        </ul>
      )}
    </DashCard>
  );
}
