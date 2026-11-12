'use client';

/**
 * The "Attendance" gauge panel on the overview dashboard.
 *
 * Today renders straight from the bundled overview payload — no extra round
 * trip. Picking another date in the calendar fetches that day's per-employee
 * rows from /api/workforce/attendance/daily (an existing endpoint that takes
 * ?date=) and aggregates them into the same five gauge slices. The endpoint
 * emits a synthetic `NoRecord` row for every active employee with nothing
 * marked — those are the unmarked count, never a marked slice.
 */

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { AttendanceGauge, type GaugeSegment } from '@/components/ui/AttendanceGauge';
import { Panel, PanelEmpty, Row } from './Panel';
import type { OverviewData } from './types';
import { empId } from '@/lib/employeeId';
import DateInput from '@/components/ui/DateInput';

const nf = new Intl.NumberFormat('en-IN');

/** Gauge slices. Meaning-carrying, so they do not follow the theme accent. */
const GAUGE_PRESENT = '#22c55e';
const GAUGE_LATE = '#f97316';
const GAUGE_LEAVE = '#facc15';
const GAUGE_ABSENT = '#f26b6b';
/** Weekly-off / holiday / missing punch — neutral, carries no verdict. */
const GAUGE_OTHER = '#94a3b8';

/** Same status groupings the overview API aggregates by. */
const PRESENT_STATUSES = ['Present', 'HalfDay', 'OnDuty'];
const LEAVE_STATUSES = ['Leave', 'Permission'];
const ABSENT_STATUSES = ['Absent', 'LOP'];
const OFF_STATUSES = ['WeeklyOff', 'Holiday'];

export interface DaySummary {
  present: number;
  /** Present but after shift start — a subset of `present`. */
  late: number;
  onLeave: number;
  absent: number;
  /** WeeklyOff + Holiday + MissingPunch + anything else. */
  other: number;
  marked: number;
  /** Rate denominator: marked minus WeeklyOff and Holiday. */
  counted: number;
  unmarked: number;
  rate: number | null;
}

export function summarize(rows: Array<{ status: string; lateMinutes: number | null }>): DaySummary {
  let present = 0;
  let late = 0;
  let onLeave = 0;
  let absent = 0;
  let off = 0;
  let marked = 0;
  let unmarked = 0;
  for (const r of rows) {
    if (r.status === 'NoRecord') {
      unmarked += 1;
      continue;
    }
    marked += 1;
    if (PRESENT_STATUSES.includes(r.status)) {
      present += 1;
      if ((r.lateMinutes ?? 0) > 0) late += 1;
    } else if (LEAVE_STATUSES.includes(r.status)) onLeave += 1;
    else if (ABSENT_STATUSES.includes(r.status)) absent += 1;
    else if (OFF_STATUSES.includes(r.status)) off += 1;
  }
  const counted = marked - off;
  return {
    present,
    late: Math.min(late, present),
    onLeave,
    absent,
    other: Math.max(0, marked - present - onLeave - absent),
    marked,
    counted,
    unmarked,
    rate: counted > 0 ? Number(((present / counted) * 100).toFixed(1)) : null,
  };
}

function Legend({ color, children }: { color: string; children: React.ReactNode }) {
  return (
    <span className="flex items-center gap-3">
      <i className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: color }} />
      {children}
    </span>
  );
}

/** One employee's attendance row from the daily endpoint. */
interface DayRow {
  status: string;
  lateMinutes: number | null;
  employee?: {
    employeeCode: string;
    oldEmployeeCode?: string | null;
    firstName: string;
    lastName: string | null;
  } | null;
}

type StatusKey = 'present' | 'late' | 'leave' | 'absent' | 'other' | 'unmarked';

/** `foldNoRecord`: on a day that was marked, an employee with no record did not punch in, so counts as absent. */
function bucketOf(r: DayRow, foldNoRecord = false): StatusKey {
  if (r.status === 'NoRecord') return foldNoRecord ? 'absent' : 'unmarked';
  if (PRESENT_STATUSES.includes(r.status)) {
    return (r.lateMinutes ?? 0) > 0 ? 'late' : 'present';
  }
  if (LEAVE_STATUSES.includes(r.status)) return 'leave';
  if (ABSENT_STATUSES.includes(r.status)) return 'absent';
  return 'other';
}

function empName(r: DayRow): string {
  const e = r.employee;
  if (!e) return 'Unknown';
  const name = [e.firstName, e.lastName].filter(Boolean).join(' ');
  const code = empId(e);
  return code ? `${code} · ${name}` : name || 'Unknown';
}

/** Statuses shown as expandable rows under the gauge, in display order. */
const STATUS_ROWS: Array<{ key: StatusKey; label: string; color?: string }> = [
  { key: 'present', label: 'Present', color: GAUGE_PRESENT },
  { key: 'late', label: 'Late arrivals', color: GAUGE_LATE },
  { key: 'leave', label: 'On Leave', color: GAUGE_LEAVE },
  { key: 'absent', label: 'Absent', color: GAUGE_ABSENT },
  { key: 'other', label: 'Other (week-off / holiday / missing punch)', color: GAUGE_OTHER },
  { key: 'unmarked', label: 'Not marked yet' },
];

export function AttendanceTodayPanel({
  today,
  asOf,
  orgMatch,
  bare = false,
  range = null,
  onOpenStatus,
}: {
  /** In range mode, called with the clicked status ('present' | 'late' | 'leave' | 'absent' | 'other') to show who it covers. */
  onOpenStatus?: (key: string) => void;
  /** Global Unit / Department / Shift / Employee filter on Admin Overview, by employee code. */
  orgMatch?: (employeeCode: string) => boolean;
  /** Rendered inside a shared container (no card of its own). */
  bare?: boolean;
  /** A multi-day dashboard range: the gauge totals every marked day in it until a single date is picked. */
  range?: { from: string; to: string; late?: number; present: number; absent: number; leave: number; other: number; marked: number; counted: number; rate: number | null } | null;
  /** The payload's attendanceToday slice (may carry the newer other/off/counted fields). */
  today: OverviewData['attendanceToday'] & { other?: number; off?: number; counted?: number };
  asOf: string;
}) {
  // The API works in UTC dates; asOf's leading YYYY-MM-DD is "today" there.
  const todayIso = asOf.slice(0, 10);
  const [date, setDate] = useState(todayIso);
  // With a range the gauge starts on the range total; picking a date switches to that day.
  const [picked, setPicked] = useState(false);
  const viewingRange = !!range && !picked;
  const [remote, setRemote] = useState<DaySummary | null>(null);
  const [remoteError, setRemoteError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // Status row the user expanded to see the people inside a count.
  const [openStatus, setOpenStatus] = useState<StatusKey | null>(null);
  // Today's bundled payload has no employee rows — expansion fetches them.
  const [rowsNeeded, setRowsNeeded] = useState(false);
  const cache = useRef(new Map<string, { summary: DaySummary; rows: DayRow[] }>());
  // Employee rows keyed by date, mirrored into state because render may not
  // read refs (react-hooks/refs).
  const [rowsMap, setRowsMap] = useState<Record<string, DayRow[]>>({});

  useEffect(() => {
    // Remote dates always fetch; today only once a status row is expanded.
    if (date === todayIso && !rowsNeeded) return;
    const hit = cache.current.get(date);
    if (hit) {
      setRemote(hit.summary);
      setRowsMap((m) => (m[date] ? m : { ...m, [date]: hit.rows }));
      setRemoteError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setRemoteError(null);
    fetch(`/api/workforce/attendance/daily?date=${date}`)
      .then(async (res) => {
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(body.error ?? `Request failed (${res.status})`);
        }
        return res.json();
      })
      .then((json) => {
        // Late-in after the shift grace (the API's lateAfterGraceMinutes), as Daily Attendance shows it.
        const rows: DayRow[] = (json.data ?? []).map((r: DayRow & { lateAfterGraceMinutes?: number }) => ({ ...r, lateMinutes: r.lateAfterGraceMinutes ?? r.lateMinutes }));
        cache.current.set(date, { summary: summarize(rows), rows });
        if (!cancelled) {
          setRemote(summarize(rows));
          setRowsMap((m) => ({ ...m, [date]: rows }));
        }
      })
      .catch((e) => {
        if (!cancelled) setRemoteError(e instanceof Error ? e.message : 'Could not load that date');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [date, todayIso, rowsNeeded]);

  const viewingToday = date === todayIso;
  const rawDay: DaySummary | null = viewingRange
    ? {
        present: range.present,
        late: Math.min(range.late ?? 0, range.present),
        onLeave: range.leave,
        absent: range.absent,
        other: range.other,
        marked: range.marked,
        counted: range.counted,
        unmarked: 0,
        rate: range.rate,
      }
    : viewingToday
    ? {
        present: today.present,
        // Late is a subset of present — carved out so the slices sum to marked.
        late: Math.min(today.late ?? 0, today.present),
        onLeave: today.onLeave,
        absent: today.absent,
        other:
          today.other ??
          Math.max(0, today.marked - today.present - today.onLeave - today.absent),
        marked: today.marked,
        counted: today.counted ?? today.marked,
        unmarked: today.unmarked,
        rate: today.rate,
      }
    : orgMatch && rowsMap[date]
      ? summarize(rowsMap[date].filter((r) => !!r.employee && orgMatch(r.employee.employeeCode)))
      : remote;
  // Not punched in = absent: on a day that was marked, employees with no record move into Absent
  // (display only — nothing is written to attendance). An unmarked day (nothing processed yet) stays "not marked".
  const foldNoRecord = !!rawDay && rawDay.marked > 0;
  const day: DaySummary | null =
    rawDay && foldNoRecord && rawDay.unmarked > 0
      ? {
          ...rawDay,
          absent: rawDay.absent + rawDay.unmarked,
          marked: rawDay.marked + rawDay.unmarked,
          counted: rawDay.counted + rawDay.unmarked,
          unmarked: 0,
          rate: rawDay.counted + rawDay.unmarked > 0 ? Number(((rawDay.present / (rawDay.counted + rawDay.unmarked)) * 100).toFixed(1)) : null,
        }
      : rawDay;

  const gaugeSegments: GaugeSegment[] = day
    ? [
        { label: 'Present', value: day.present - day.late, color: GAUGE_PRESENT },
        { label: 'Late', value: day.late, color: GAUGE_LATE },
        { label: 'On Leave', value: day.onLeave, color: GAUGE_LEAVE },
        { label: 'Absent', value: day.absent, color: GAUGE_ABSENT },
        { label: 'Other', value: day.other, color: GAUGE_OTHER },
      ]
    : [];

  const dateLabel = new Date(`${date}T00:00:00Z`).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

  // Per-employee rows for the viewed date — null until fetched (today fetches
  // lazily, remote dates arrive with the summary fetch above).
  // The daily endpoint is company-wide; narrow to the global filter here.
  const allDayRows = rowsMap[date] ?? null;
  const dayRows = allDayRows && orgMatch
    ? allDayRows.filter((r) => !!r.employee && orgMatch(r.employee.employeeCode))
    : allDayRows;

  const countFor = (key: StatusKey): number => {
    if (!day) return 0;
    switch (key) {
      // The gauge splits present into on-time + late; the rows mirror that.
      case 'present': return Math.max(0, day.present - day.late);
      case 'late': return day.late;
      case 'leave': return day.onLeave;
      case 'absent': return day.absent;
      case 'other': return day.other;
      case 'unmarked': return day.unmarked;
    }
  };

  const chipsFor = (key: StatusKey): Array<{ name: string; suffix?: string }> =>
    (dayRows ?? [])
      .filter((r) => bucketOf(r, foldNoRecord) === key)
      .map((r) => ({
        name: empName(r),
        suffix:
          key === 'late' && r.lateMinutes
            ? `+${r.lateMinutes}m`
            : key === 'other'
              ? r.status
              : key === 'absent' && r.status === 'NoRecord'
                ? 'not punched in'
                : undefined,
      }))
      .sort((a, b) => (a.name < b.name ? -1 : 1));

  const toggleStatus = (key: StatusKey) => {
    if (viewingRange) {
      // The range total has no per-person rows here; the parent shows them in a dialog.
      if (onOpenStatus && key !== 'unmarked') onOpenStatus(key);
      return;
    }
    setRowsNeeded(true); // today's rows are fetched on first expand
    setOpenStatus((s) => (s === key ? null : key));
  };

  return (
    <Panel
      bare={bare}
      title="Attendance"
      caption={viewingRange ? `${range.from} → ${range.to} · all marked days` : viewingToday ? 'Track real-time attendance' : dateLabel}
      action={
        <div className="flex items-center gap-2">
          {range && picked && (
            <button
              type="button"
              onClick={() => setPicked(false)}
              className="text-[11px] font-semibold"
              style={{ color: 'var(--primary)' }}
            >
              Range
            </button>
          )}
          {!viewingToday && !viewingRange && (
            <button
              type="button"
              onClick={() => setDate(todayIso)}
              className="text-[11px] font-semibold"
              style={{ color: 'var(--primary)' }}
            >
              Today
            </button>
          )}
          <DateInput
            value={date}
            max={todayIso}
            onChange={(e) => {
              if (e.target.value) {
                setDate(e.target.value);
                setPicked(true);
              }
            }}
            aria-label="Pick attendance date"
            className="h-8 cursor-pointer rounded-lg border border-[var(--border-main)] bg-[var(--bg-subtle)] px-2.5 text-[11px] font-semibold text-[var(--text-secondary)] outline-none focus:border-[var(--primary)]"
          />
        </div>
      }
    >
      {loading || (!viewingToday && day == null && !remoteError) ? (
        <div className="flex h-[210px] items-center justify-center text-[12.5px]" style={{ color: 'var(--text-muted)' }}>
          Loading {dateLabel}…
        </div>
      ) : remoteError ? (
        <PanelEmpty message={`Could not load ${dateLabel}: ${remoteError}`} />
      ) : day ? (
        <>
          <AttendanceGauge
            segments={gaugeSegments}
            height={210}
            centerValue={
              day.marked > 0
                ? day.rate != null
                  ? `${nf.format(day.present)} (${day.rate}%)`
                  : nf.format(day.present)
                : '—'
            }
            centerCaption={
              day.marked > 0
                ? `present of ${nf.format(day.counted)} due · ${nf.format(day.marked)} marked`
                : undefined
            }
          />
          <div className="mt-auto pt-3">
            {STATUS_ROWS.filter(({ key }) => key !== 'unmarked' || countFor(key) > 0).map(({ key, label, color }) => {
              const open = openStatus === key;
              const chips = open ? chipsFor(key) : [];
              return (
                <div
                  key={key}
                  className="border-b last:border-b-0"
                  style={{ borderColor: 'var(--border-main)' }}
                >
                  <button
                    type="button"
                    onClick={() => toggleStatus(key)}
                    aria-expanded={open}
                    className="flex w-full cursor-pointer items-center justify-between gap-3 py-2.5 text-left text-[12.5px]"
                  >
                    <span className="flex min-w-0 items-center gap-2.5" style={{ color: 'var(--text-muted)' }}>
                      <ChevronRight
                        className={`h-3 w-3 shrink-0 transition-transform ${open ? 'rotate-90' : ''}`}
                      />
                      {color ? <Legend color={color}>{label}</Legend> : <span className="truncate">{label}</span>}
                    </span>
                    <span className="font-semibold tabular-nums" style={{ color: 'var(--text-primary)' }}>
                      {nf.format(countFor(key))}
                    </span>
                  </button>
                  {open && (
                    <div className="max-h-44 overflow-y-auto pb-3 pl-7 pr-2 pt-0.5">
                      {!dayRows ? (
                        <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          Loading…
                        </span>
                      ) : chips.length === 0 ? (
                        <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                          Nobody in this status.
                        </span>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {chips.map((c) => (
                            <span
                              key={c.name}
                              className="rounded-md px-2 py-1 text-[11.5px] font-medium leading-snug"
                              style={{ background: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
                            >
                              {c.name}
                              {c.suffix && (
                                <span style={{ color: 'var(--text-muted)' }}> · {c.suffix}</span>
                              )}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
            {!viewingToday && !viewingRange && (
              <Row
                label={
                  <Link
                    href={`/workforce/attendance/daily?date=${date}`}
                    className="hover:underline"
                    style={{ color: 'var(--primary)' }}
                  >
                    Open {dateLabel} in Daily Attendance →
                  </Link>
                }
                value=""
              />
            )}
          </div>
        </>
      ) : (
        <PanelEmpty message={`No attendance data for ${dateLabel}.`} />
      )}
    </Panel>
  );
}
