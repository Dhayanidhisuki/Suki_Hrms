'use client';

/**
 * Shift Master display helpers (Masters redesign 2026-11-28): read the
 * shift's own field values and draw them — the 24-hour day bar and the
 * "In plain words" lines. Display only; nothing here is saved.
 */

import type { CSSProperties, ReactNode } from 'react';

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

/** The shift on a 24-hour bar: shift block, grace, break, and the punch-in window. */
export function DayBar({ values }: { values: V }) {
  const start = toMinutes(values.startTime);
  const end = toMinutes(values.endTime);
  if (start === null || end === null) {
    return (
      <div className="rounded-lg px-3 py-3 text-xs" style={{ backgroundColor: 'var(--bg-subtle)', color: 'var(--text-muted)' }}>
        Enter the start and end time (HH:mm) to see the day.
      </div>
    );
  }
  const len = shiftLength(start, end);
  const grace = Math.min(num(values.graceMinutes), len);
  const brk = Math.min(num(values.breakMinutes), len);
  const tol = Math.min(num(values.punchToleranceMinutes), 720);
  // Break time of day is not stored — it is drawn in the middle of the shift, length only.
  const brkFrom = start + Math.max(0, (len - brk) / 2);
  const layer = (from: number, length: number, style: CSSProperties, key: string) =>
    pieces(from, length).map((p, i) => <div key={`${key}${i}`} className="absolute top-0 h-full" style={{ left: `${p.left}%`, width: `${p.width}%`, ...style }} />);

  return (
    <div>
      <div className="relative h-9 overflow-hidden rounded-lg" style={{ backgroundColor: 'var(--bg-subtle)' }} aria-hidden>
        {layer(start - tol, tol * 2, { backgroundColor: 'var(--primary-light)' }, 't')}
        {layer(start, len, { backgroundColor: 'var(--primary)', top: '20%', height: '60%', borderRadius: 4 }, 's')}
        {grace > 0 && layer(start, grace, { backgroundColor: 'var(--color-warning)', top: '20%', height: '60%' }, 'g')}
        {brk > 0 && layer(brkFrom, brk, { background: STRIPE, top: '20%', height: '60%' }, 'b')}
      </div>
      <div className="mt-1 flex justify-between text-[10px]" style={{ color: 'var(--text-muted)' }}>
        <span>00:00</span><span>06:00</span><span>12:00</span><span>18:00</span><span>24:00</span>
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px]" style={{ color: 'var(--text-secondary)' }}>
        <Key bg="var(--primary)">Shift {clock24(start)}–{clock24(end)}{end <= start ? ' (next day)' : ''}</Key>
        {grace > 0 && <Key bg="var(--color-warning)">Grace {grace} min</Key>}
        {brk > 0 && <Key bg={STRIPE}>Break {brk} min (time of day not set)</Key>}
        {tol > 0 && <Key bg="var(--primary-light)">Punch-in matched to this shift</Key>}
      </div>
    </div>
  );
}

function Key({ bg, children }: { bg: string; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <i className="inline-block h-2.5 w-2.5 rounded-sm border" style={{ background: bg, borderColor: 'var(--border-main)' }} />
      {children}
    </span>
  );
}

/** The shift on screen (saved or not) as short sentences. */
export function shiftWords(values: V): string[] {
  const start = toMinutes(values.startTime);
  const end = toMinutes(values.endTime);
  const out: string[] = [];
  if (start !== null && end !== null) {
    const len = shiftLength(start, end);
    const brk = num(values.breakMinutes);
    out.push(
      `${clock12(start)} to ${clock12(end)}${end <= start ? ' the next day' : ''}` +
        (brk > 0 ? `, ${brk} min break → ${hm(Math.max(0, len - brk))} working.` : ` → ${hm(len)} working, no break.`),
    );
    const grace = num(values.graceMinutes);
    out.push(grace > 0 ? `Late only after ${clock12(start + grace)} (${grace} min grace).` : 'Late from the first minute after the start.');
    const tol = num(values.punchToleranceMinutes);
    if (tol > 0) out.push(`A punch-in between ${clock12(start - tol)} and ${clock12(start + tol)} is matched to this shift.`);
  } else {
    out.push('Start and end time not set yet.');
  }
  const buffer = num(values.bufferMinutes);
  if (buffer > 0) out.push(`${buffer} min buffer beyond the shift window.`);
  const allowances = [
    values.nightAllowed ? `night${num(values.nightAllowanceAmount) ? ` ${rupees(num(values.nightAllowanceAmount))}` : ''}` : '',
    values.snacksAllowed ? `snacks${num(values.snacksAllowanceAmount) ? ` ${rupees(num(values.snacksAllowanceAmount))}` : ''}` : '',
    values.mealsAllowed ? `meals${num(values.mealsAllowanceAmount) ? ` ${rupees(num(values.mealsAllowanceAmount))}` : ''}` : '',
  ].filter(Boolean);
  out.push(allowances.length ? `Allowances a day: ${allowances.join(', ')}.` : 'No shift allowances.');
  if (values.isActive === false) out.push('Marked inactive.');
  return out;
}
