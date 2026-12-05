'use client';

/**
 * Shift Master display helpers (Masters redesign 2026-11-28): read the
 * shift's own field values and draw them — the 24-hour day bar and the
 * "In plain words" lines. Display only; nothing here is saved (the bar's
 * drag handles only write the form's Starts at / Ends at values).
 */

import { useRef, type CSSProperties, type KeyboardEvent, type ReactNode, type RefObject } from 'react';

type V = Record<string, unknown>;

/** "09:00" / "9.30" / "9" → minutes after midnight, or null when unreadable. */
export function toMinutes(t: unknown): number | null {
  const m = /^(\d{1,2})(?:[:.](\d{1,2}))?/.exec(String(t ?? '').trim());
  if (!m) return null;
  const h = Number(m[1]);
  const mi = m[2] ? Number(m[2]) : 0;
  if (h > 24 || mi > 59) return null;
  return (h * 60 + mi) % 1440;
}

const num = (v: unknown) => (v === '' || v === null || v === undefined || Number.isNaN(Number(v)) ? 0 : Number(v));

/** Shift length in minutes; an end at or before the start runs into the next day. */
export function shiftLength(start: number, end: number) {
  return end <= start ? end + 1440 - start : end - start;
}

export function clock12(min: number) {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return `${h % 12 === 0 ? 12 : h % 12}:${String(mm).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

export function clock24(min: number) {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

export function hm(min: number) {
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  return m ? `${h}h ${m}m` : `${h}h`;
}

const rupees = (n: number) => '₹' + n.toLocaleString('en-IN', { maximumFractionDigits: 2 });

/** A stretch of the day as bar pieces (left/width in %), split at midnight. */
function pieces(from: number, length: number): { left: number; width: number }[] {
  const len = Math.max(0, Math.min(1440, length));
  if (len === 0) return [];
  const s = ((from % 1440) + 1440) % 1440;
  const pct = (x: number) => (x / 1440) * 100;
  if (s + len <= 1440) return [{ left: pct(s), width: pct(len) }];
  return [
    { left: pct(s), width: pct(1440 - s) },
    { left: 0, width: pct(s + len - 1440) },
  ];
}

const STRIPE = 'repeating-linear-gradient(45deg, var(--text-muted) 0 3px, var(--bg-card) 3px 6px)';

const STEP = 15; // drag and arrow keys move in 15-minute steps

/** A start/end handle on the bar: drag it, or focus it and use the arrow keys (15 min) / Page Up-Down (1 h). */
function Handle({ minute, label, track, onMove }: { minute: number; label: string; track: RefObject<HTMLDivElement | null>; onMove: (min: number) => void }) {
  const fromPointer = (clientX: number) => {
    const el = track.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const raw = ((clientX - r.left) / Math.max(1, r.width)) * 1440;
    onMove((Math.round(Math.min(1440, Math.max(0, raw)) / STEP) * STEP) % 1440);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLSpanElement>) => {
    const by = { ArrowLeft: -STEP, ArrowDown: -STEP, ArrowRight: STEP, ArrowUp: STEP, PageDown: -60, PageUp: 60 }[e.key];
    if (!by) return;
    e.preventDefault();
    onMove((((Math.round(minute / STEP) * STEP + by) % 1440) + 1440) % 1440);
  };
  return (
    <span
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={1440 - STEP}
      aria-valuenow={minute}
      aria-valuetext={`${clock24(minute)} (${clock12(minute)})`}
      title={`${label}: ${clock24(minute)} — drag, or use the arrow keys`}
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        e.currentTarget.focus();
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) fromPointer(e.clientX);
      }}
      onKeyDown={onKeyDown}
      className="absolute top-1/2 z-10 h-9 w-3 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize touch-none rounded border-2 shadow outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] focus-visible:ring-offset-1"
      style={{ left: `${(minute / 1440) * 100}%`, backgroundColor: 'var(--primary)', borderColor: 'var(--bg-card)' }}
    />
  );
}

/**
 * The shift on a 24-hour timeline: shift block, grace, break and the punch-in
 * window. With `onChange` the start and end get drag handles that write the
 * same HH:mm text the Starts at / Ends at boxes hold.
 */
export function DayBar({ values, onChange }: { values: V; onChange?: (name: 'startTime' | 'endTime', value: string) => void }) {
  const track = useRef<HTMLDivElement>(null);
  const start = toMinutes(values.startTime);
  const end = toMinutes(values.endTime);
  const frame = 'rounded-xl border p-4';
  const frameStyle = { borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' };
  if (start === null || end === null) {
    return (
      <div className={`${frame} text-xs`} style={{ ...frameStyle, color: 'var(--text-muted)' }}>
        Enter the start and end time (HH:mm) to see the day.
      </div>
    );
  }
  const len = shiftLength(start, end);
  const night = end <= start;
  const grace = Math.min(num(values.graceMinutes), len);
  const brk = Math.min(num(values.breakMinutes), len);
  const tol = Math.min(num(values.punchToleranceMinutes), 720);
  // Break time of day is not stored — it is drawn in the middle of the shift, length only.
  const brkFrom = start + Math.max(0, (len - brk) / 2);
  const layer = (from: number, length: number, style: CSSProperties, key: string) =>
    pieces(from, length).map((p, i) => <div key={`${key}${i}`} className="absolute top-0 h-full" style={{ left: `${p.left}%`, width: `${p.width}%`, ...style }} />);

  return (
    <div className={frame} style={frameStyle}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>24-hour timeline</span>
          <span className="rounded-full px-2 py-0.5 text-[11px] font-semibold" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--text-secondary)' }}>
            {night ? 'Night shift' : 'Day shift'}
          </span>
        </div>
        {onChange && <span className="text-xs" style={{ color: 'var(--text-muted)' }}>Drag the handles to change start and end</span>}
      </div>
      <div ref={track} className="relative py-1">
        <div className="relative h-7 overflow-hidden rounded-lg border" style={{ backgroundColor: 'var(--bg-card)', borderColor: 'var(--border-main)' }} aria-hidden>
          {tol > 0 && layer(start - tol, tol * 2, { backgroundColor: 'var(--primary-light)' }, 't')}
          {layer(start, len, { backgroundColor: 'var(--primary)', opacity: 0.85, top: '18%', height: '64%' }, 's')}
          {grace > 0 && layer(start, grace, { backgroundColor: 'var(--color-warning)', top: '18%', height: '64%' }, 'g')}
          {brk > 0 && layer(brkFrom, brk, { background: STRIPE, top: '18%', height: '64%' }, 'b')}
        </div>
        {onChange && (
          <>
            <Handle minute={start} label="Shift start" track={track} onMove={(m) => onChange('startTime', clock24(m))} />
            <Handle minute={end} label="Shift end" track={track} onMove={(m) => onChange('endTime', clock24(m))} />
          </>
        )}
      </div>
      <div className="mt-1.5 flex justify-between font-mono text-[11px] tabular-nums" style={{ color: 'var(--text-muted)' }}>
        <span>00:00</span><span>06:00</span><span>12:00</span><span>18:00</span><span>24:00</span>
      </div>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
        <Key bg="var(--primary)">Shift {clock24(start)}–{clock24(end)}{night ? ' (next day)' : ''}</Key>
        {grace > 0 && <Key bg="var(--color-warning)">Grace {grace} min</Key>}
        {brk > 0 && <Key bg={STRIPE}>Break {brk} min (time of day not set)</Key>}
        {tol > 0 && <Key bg="var(--primary-light)">Punch window ({clock24(start - tol)}–{clock24(start + tol)})</Key>}
      </div>
    </div>
  );
}

function Key({ bg, children }: { bg: string; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 tabular-nums">
      <i className="inline-block h-2.5 w-2.5 rounded-full border" style={{ background: bg, borderColor: 'var(--border-main)' }} />
      {children}
    </span>
  );
}

export interface WordGroup {
  title: string;
  lines: ReactNode[];
}

/** The shift on screen (saved or not) as short sentences, grouped by editor step. */
export function shiftWordGroups(values: V): WordGroup[] {
  const start = toMinutes(values.startTime);
  const end = toMinutes(values.endTime);
  const timing: ReactNode[] = [];
  const late: ReactNode[] = [];
  if (start !== null && end !== null) {
    const len = shiftLength(start, end);
    const brk = num(values.breakMinutes);
    const span = `${clock12(start)} to ${clock12(end)}${end <= start ? ' the next day' : ''}`;
    timing.push(
      <>
        {span} → <strong className="font-semibold tabular-nums">{hm(Math.max(0, len - brk))}</strong> working{brk > 0 ? `, after a ${brk} min break.` : ', no break.'}
      </>,
    );
    const grace = num(values.graceMinutes);
    late.push(grace > 0 ? `Late only after ${clock12(start + grace)} (${grace} min grace).` : 'Late from the first minute after the start.');
    const tol = num(values.punchToleranceMinutes);
    if (tol > 0) late.push(`Punch-ins between ${clock12(start - tol)} and ${clock12(start + tol)} are matched to this shift.`);
  } else {
    timing.push('Start and end time not set yet.');
  }
  const buffer = num(values.bufferMinutes);
  if (buffer > 0) late.push(`${buffer} min buffer beyond the shift window.`);
  const allowances = [
    values.nightAllowed ? `night${num(values.nightAllowanceAmount) ? ` ${rupees(num(values.nightAllowanceAmount))}` : ''}` : '',
    values.snacksAllowed ? `snacks${num(values.snacksAllowanceAmount) ? ` ${rupees(num(values.snacksAllowanceAmount))}` : ''}` : '',
    values.mealsAllowed ? `meals${num(values.mealsAllowanceAmount) ? ` ${rupees(num(values.mealsAllowanceAmount))}` : ''}` : '',
  ].filter(Boolean);
  const pay: ReactNode[] = [allowances.length ? `Pays a day: ${allowances.join(', ')}.` : 'No shift allowances set (optional).'];
  if (values.isActive === false) pay.push('Marked inactive.');
  return [
    { title: '1. Timing', lines: timing },
    { title: '2. Late & punch', lines: late },
    { title: '3. Allowances', lines: pay },
  ];
}

/**
 * Hours of the day no active shift covers, longest first, as [from, to)
 * minutes after midnight (a stretch over midnight has to < from).
 */
export function coverageGaps(shifts: { startTime: unknown; endTime: unknown }[]): { from: number; to: number; length: number }[] {
  const covered = new Array<boolean>(1440).fill(false);
  let any = false;
  for (const s of shifts) {
    const a = toMinutes(s.startTime);
    const b = toMinutes(s.endTime);
    if (a === null || b === null) continue;
    any = true;
    const len = shiftLength(a, b);
    for (let m = 0; m < len; m++) covered[(a + m) % 1440] = true;
  }
  if (!any) return [];
  if (covered.every(Boolean)) return [];
  // Walk once round the clock, starting just after a covered minute so a gap over midnight stays in one piece.
  const firstCovered = covered.indexOf(true);
  const gaps: { from: number; to: number; length: number }[] = [];
  let runStart: number | null = null;
  for (let i = 1; i <= 1440; i++) {
    const m = (firstCovered + i) % 1440;
    if (!covered[m] && runStart === null) runStart = m;
    if (covered[m] && runStart !== null) {
      gaps.push({ from: runStart, to: m, length: (m - runStart + 1440) % 1440 });
      runStart = null;
    }
  }
  return gaps.sort((x, y) => y.length - x.length);
}
