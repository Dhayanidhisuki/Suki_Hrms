'use client';

/**
 * Boxes an approver types into, in a queue row or a review window (2026-11-29):
 * hours + minutes, a time of day, comp-off days — and the "Was … · changed by …"
 * line under a value someone changed. A changed box turns amber.
 *
 * Times travel as "HH:mm" (24 h) — what the approve routes take. Stored times
 * are wall-clock instants read with UTC fields (see src/lib/approvalEdits.ts).
 */

import type { CSSProperties } from 'react';
import type { EditSummary } from '@/lib/approvalEdits';

/** 150 → "2h 30m"; 45 → "45m". */
export function hm(minutes: number | null | undefined): string {
  const m = Math.max(0, Math.round(minutes ?? 0));
  const h = Math.floor(m / 60);
  return h > 0 ? `${h}h ${String(m % 60).padStart(2, '0')}m` : `${m}m`;
}

/** Stored wall-clock instant → "HH:mm" (''). */
export function clockOf(iso: string | null | undefined): string {
  return iso ? new Date(iso).toISOString().slice(11, 16) : '';
}

/** "HH:mm" → "6:30 PM". */
export function clock12(hhmm: string | null | undefined): string {
  if (!hhmm) return '—';
  const [h, m] = hhmm.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return '—';
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
}

/** Stored wall-clock instant → "6:30 PM". */
export const clock12Of = (iso: string | null | undefined) => clock12(clockOf(iso));

/** Minutes between two "HH:mm" (the second on the next day when not after the first). */
export function minutesBetween(from: string, to: string, allowNextDay = false): number | null {
  if (!/^\d{1,2}:\d{2}$/.test(from) || !/^\d{1,2}:\d{2}$/.test(to)) return null;
  const [fh, fm] = from.split(':').map(Number);
  const [th, tm] = to.split(':').map(Number);
  let diff = th * 60 + tm - (fh * 60 + fm);
  if (diff <= 0 && allowNextDay) diff += 24 * 60;
  return diff > 0 ? diff : null;
}

/** 0.5 → "½ day", 1.5 → "1½ days". */
export function daysText(d: number | null | undefined): string {
  const v = d ?? 0;
  const whole = Math.floor(v);
  const half = v - whole >= 0.5;
  const n = `${whole > 0 ? whole : ''}${half ? '½' : ''}` || '0';
  return `${n} ${v > 1 ? 'days' : 'day'}`;
}

const boxStyle = (changed: boolean, invalid = false): CSSProperties => ({
  borderColor: invalid ? 'var(--color-danger)' : changed ? 'var(--color-warning)' : 'var(--border-main)',
  backgroundColor: changed ? 'var(--color-warning-bg)' : 'var(--bg-card)',
  color: 'var(--text-primary)',
  boxShadow: changed ? '0 0 0 2px color-mix(in srgb, var(--color-warning) 18%, transparent)' : undefined,
});

const stop = (e: { stopPropagation: () => void }) => e.stopPropagation();

/** Hours and minutes in two boxes — "2 h 15 m", not 135. `onChange` gets total minutes, kept within 0…max. */
export function HoursMinutesBox({
  minutes,
  max,
  onChange,
  changed = false,
  disabled = false,
  label,
}: {
  minutes: number;
  max?: number;
  onChange: (minutes: number) => void;
  changed?: boolean;
  disabled?: boolean;
  label?: string;
}) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const set = (hours: number, mins: number) => {
    let total = Math.max(0, Math.round(hours) * 60 + Math.round(mins));
    if (max != null) total = Math.min(total, max);
    onChange(total);
  };
  const num = (v: string) => (v === '' ? 0 : Number(v));
  return (
    <span className="inline-flex items-center gap-1" title={max != null ? `Up to ${hm(max)}` : undefined}>
      <input
        type="number"
        min={0}
        step={1}
        value={h}
        disabled={disabled}
        onClick={stop}
        onChange={(e) => Number.isFinite(num(e.target.value)) && set(num(e.target.value), m)}
        aria-label={label ? `${label} hours` : 'Hours'}
        className="w-11 rounded-md border px-1.5 py-1 text-center text-sm font-semibold tabular-nums"
        style={boxStyle(changed)}
      />
      <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>h</span>
      <input
        type="number"
        min={0}
        max={59}
        step={5}
        value={String(m).padStart(2, '0')}
        disabled={disabled}
        onClick={stop}
        onChange={(e) => {
          const v = num(e.target.value);
          if (!Number.isFinite(v)) return;
          // Typing past 59 rolls into the hours box.
          set(h + Math.floor(v / 60), v % 60);
        }}
        aria-label={label ? `${label} minutes` : 'Minutes'}
        className="w-12 rounded-md border px-1.5 py-1 text-center text-sm font-semibold tabular-nums"
        style={boxStyle(changed)}
      />
      <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>m</span>
    </span>
  );
}

/** A time of day, "HH:mm". */
export function TimeBox({
  value,
  onChange,
  changed = false,
  invalid = false,
  disabled = false,
  label,
}: {
  value: string;
  onChange: (hhmm: string) => void;
  changed?: boolean;
  invalid?: boolean;
  disabled?: boolean;
  label: string;
}) {
  return (
    <input
      type="time"
      value={value}
      disabled={disabled}
      onClick={stop}
      onChange={(e) => onChange(e.target.value)}
      aria-label={label}
      className="w-[112px] rounded-md border px-2 py-1 text-sm font-semibold tabular-nums"
      style={boxStyle(changed, invalid)}
    />
  );
}

export const CREDIT_DAY_OPTIONS = [0.5, 1, 1.5, 2];

/** Comp-off days to credit; the policy's value is marked. */
export function CreditDaysSelect({
  value,
  policy,
  onChange,
  changed = false,
  disabled = false,
}: {
  value: number;
  policy?: number | null;
  onChange: (days: number) => void;
  changed?: boolean;
  disabled?: boolean;
}) {
  const options = CREDIT_DAY_OPTIONS.includes(value) ? CREDIT_DAY_OPTIONS : [...CREDIT_DAY_OPTIONS, value].sort((a, b) => a - b);
  return (
    <select
      value={value}
      disabled={disabled}
      onClick={stop}
      onChange={(e) => onChange(Number(e.target.value))}
      aria-label="Comp-off days to credit"
      className="rounded-md border px-2 py-1 text-sm font-semibold"
      style={boxStyle(changed)}
    >
      {options.map((d) => (
        <option key={d} value={d}>
          {daysText(d)}{policy === d ? ' (policy)' : ''}
        </option>
      ))}
    </select>
  );
}

/**
 * "Was 2h 30m · changed by Meena R" under a value an approver changed. `mine`
 * marks a change typed on this page and not saved yet ("changed by you").
 */
export function ChangedNote({
  was,
  edit,
  mine = false,
  className = '',
  style,
}: {
  /** What it was, already formatted. */
  was: string;
  edit?: EditSummary | null;
  mine?: boolean;
  className?: string;
  style?: CSSProperties;
}) {
  const who = mine ? 'changed by you' : edit?.changedByName ? `changed by ${edit.changedByName}${edit.stageLabel ? ` (${edit.stageLabel})` : ''}` : 'changed';
  return (
    <div className={`mt-0.5 text-[11px] leading-tight ${className}`} style={{ color: 'var(--color-warning-text)', ...style }}>
      Was {was} · {who}
    </div>
  );
}
