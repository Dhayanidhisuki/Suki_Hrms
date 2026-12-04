'use client';

/**
 * Leave "Split by day" (2026-11-29) — the line that opens under a leave row on
 * the Leave Approval page and in the admin "Pending Reporting Manager Approval"
 * list: a leave type for every day (working days, and the weekly offs /
 * holidays inside the leave, pre-filled by the company's sandwich rule), quick
 * choices, and what approving will save. GET .../day-line feeds it; the choice
 * goes to the approve route as { dayTypes }.
 */

import { useState } from 'react';
import { Button, useToast } from '@/components/ui';
import { fillOffDays, lopTypeId, type PlannedDay } from '@/lib/leave/sandwichRules';
import type { DayLine, DayLineType } from '@/lib/leave/dayTypes';

export type { DayLine, DayLineType, PlannedDay };

const dayLabel = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

const sideOf = (types: DayLineType[]) => (id: number) => {
  const t = types.find((x) => x.id === id);
  return t ? { leaveMasterId: t.id, isPaid: t.isPaid, countsSandwich: t.countsSandwich } : undefined;
};

/** Working days as given, off days re-filled by the company's rule. */
const refill = (line: DayLine, days: PlannedDay[]) => fillOffDays(days, sideOf(line.types), line.rule, lopTypeId(line.types));

export const sameDays = (a: PlannedDay[], b: PlannedDay[]) =>
  a.length === b.length && a.every((d, i) => d.leaveMasterId === b[i].leaveMasterId && (d.half ?? null) === (b[i].half ?? null));

export interface SplitPart { type: DayLineType | undefined; days: number }

export function partsOf(line: DayLine, days: PlannedDay[]): SplitPart[] {
  const half = line.days[0]?.appliedHalf ?? false;
  const counts = new Map<number, number>();
  for (const d of days) {
    if (d.leaveMasterId == null) continue;
    counts.set(d.leaveMasterId, (counts.get(d.leaveMasterId) ?? 0) + (d.kind === 'WORK' && (half || d.half) ? 0.5 : 1));
  }
  return [...counts].map(([id, n]) => ({ type: line.types.find((t) => t.id === id), days: n }));
}

/** "CL 1 day + LOP 2 days" */
export const partsText = (parts: SplitPart[]) => parts.map((p) => `${p.type?.short ?? 'Leave'} ${p.days} day${p.days === 1 ? '' : 's'}`).join(' + ');

/**
 * Open lines, loaded lines and the approver's choices for one table. `choiceOf`
 * is what to send as dayTypes — null when nothing differs from what the row
 * started with.
 */
export function useLeaveDayLines() {
  const toast = useToast();
  const [openId, setOpenId] = useState<number | null>(null);
  const [lines, setLines] = useState<Record<number, DayLine>>({});
  const [choices, setChoices] = useState<Record<number, PlannedDay[]>>({});
  const [loadingId, setLoadingId] = useState<number | null>(null);

  const toggle = async (id: number) => {
    if (openId === id) {
      setOpenId(null);
      return;
    }
    setOpenId(id);
    if (lines[id]) return;
    setLoadingId(id);
    try {
      const res = await fetch(`/api/workforce/leave/applications/${id}/day-line`);
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(json?.error ?? 'Could not load the days of this leave');
        setOpenId(null);
        return;
      }
      setLines((p) => ({ ...p, [id]: json.data as DayLine }));
    } finally {
      setLoadingId(null);
    }
  };

  const choiceOf = (id: number): PlannedDay[] | null => {
    const line = lines[id];
    const c = choices[id];
    if (!line || !c) return null;
    return sameDays(c, line.proposal ?? line.defaults) ? null : c;
  };

  /** "CL 1 day + LOP 2 days" for a row with a choice made here; null otherwise. */
  const choiceText = (id: number): string | null => {
    const c = choiceOf(id);
    return c && lines[id] ? partsText(partsOf(lines[id], c)) : null;
  };

  /** The line under the row with this id, when it is open. */
  const render = (id: number) => {
    const line = openId === id ? lines[id] : undefined;
    if (!line) return null;
    return <DayLineEditor line={line} value={choices[id] ?? line.proposal ?? line.defaults} onChange={(days) => setChoices((p) => ({ ...p, [id]: days }))} />;
  };

  return { openId, loadingId, lines, toggle, close: () => setOpenId(null), choiceOf, choiceText, render };
}

const HALF_CHOICES: { value: 'FIRST' | 'SECOND' | null; text: string }[] = [
  { value: null, text: 'Full day' },
  { value: 'FIRST', text: '½ · 1st half' },
  { value: 'SECOND', text: '½ · 2nd half' },
];

/** Full day / 1st half / 2nd half — a small segmented control under a working day's type. */
function HalfPicker({ value, changed, onChange, label }: { value: 'FIRST' | 'SECOND' | null; changed: boolean; onChange: (v: 'FIRST' | 'SECOND' | null) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={`${label} — full or half day`} className="mt-1 flex overflow-hidden rounded-md border text-[11px]" style={{ borderColor: changed ? 'var(--color-warning)' : 'var(--border-main)' }}>
      {HALF_CHOICES.map((c) => {
        const on = value === c.value;
        return (
          <button
            key={c.text}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={(e) => {
              e.stopPropagation();
              onChange(c.value);
            }}
            className="flex-1 px-1 py-0.5 font-medium"
            style={{ backgroundColor: on ? 'var(--primary-light)' : 'var(--bg-card)', color: on ? 'var(--primary)' : 'var(--text-secondary)' }}
          >
            {c.text}
          </button>
        );
      })}
    </div>
  );
}

/** The line under a leave row: a type for every day, with quick choices and what it saves. */
export function DayLineEditor({ line, value, onChange }: { line: DayLine; value: PlannedDay[]; onChange: (days: PlannedDay[]) => void }) {
  const paidFirst = [...line.types].sort((a, b) => Number(b.isPaid) - Number(a.isPaid));
  const lop = line.types.find((t) => !t.isPaid && t.short === 'LOP') ?? line.types.find((t) => !t.isPaid);
  const applied = line.types.find((t) => t.id === line.appliedLeaveMasterId);
  const parts = partsOf(line, value);
  const workTypes = new Set(value.filter((d) => d.kind === 'WORK').map((d) => d.leaveMasterId));
  const orphan = value.find((d) => d.kind !== 'WORK' && d.leaveMasterId != null && !workTypes.has(d.leaveMasterId));
  const start = line.proposal ?? line.defaults;

  const setWork = (date: string, id: number) => onChange(refill(line, value.map((d) => (d.date === date ? { ...d, leaveMasterId: id } : d))));
  const changedAt = (i: number) => value[i].leaveMasterId !== (line.defaults[i]?.leaveMasterId ?? null) || (value[i].half ?? null) !== (line.defaults[i]?.half ?? null);
  /** The approver halves a full day (1st / 2nd half is leave); the employee may claim the other half later. */
  const setHalf = (date: string, half: 'FIRST' | 'SECOND' | null) =>
    onChange(refill(line, value.map((d) => (d.date === date ? { ...d, half } : d))));
  const setOff = (date: string, id: number | null) => onChange(value.map((d) => (d.date === date ? { ...d, leaveMasterId: id } : d)));
  const wholeAs = (id: number) => onChange(refill(line, value.map((d) => (d.kind === 'WORK' ? { ...d, leaveMasterId: id } : d))));
  const balanceFirst = () => {
    if (!applied || !lop) return;
    let left = applied.left ?? 0;
    const step = line.days[0]?.appliedHalf ? 0.5 : 1;
    onChange(refill(line, value.map((d) => {
      if (d.kind !== 'WORK') return d;
      if (left >= step) {
        left -= step;
        return { ...d, leaveMasterId: applied.id };
      }
      return { ...d, leaveMasterId: lop.id };
    })));
  };

  const option = (t: DayLineType) => (
    <option key={t.id} value={t.id}>
      {t.label}{t.left != null ? ` · ${t.left} left` : t.isPaid ? '' : ' · unpaid'}
    </option>
  );
  const select = (val: number | null, onSel: (v: string) => void, changed: boolean, off: string | null, label: string) => (
    <select
      value={val ?? ''}
      onChange={(e) => onSel(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      aria-label={label}
      className="w-full rounded-md border px-2 py-1 text-sm font-medium"
      style={{ borderColor: changed ? 'var(--color-warning)' : 'var(--border-main)', backgroundColor: changed ? 'var(--color-warning-bg)' : 'var(--bg-card)', color: 'var(--text-primary)' }}
    >
      {off && <option value="">{off}</option>}
      {paidFirst.map(option)}
    </select>
  );

  return (
    <div className="space-y-3 px-4 py-3" style={{ backgroundColor: 'var(--color-warning-bg)' }} onClick={(e) => e.stopPropagation()}>
      <div className="flex flex-wrap items-center gap-2 text-xs" style={{ color: 'var(--text-secondary)' }}>
        <span className="font-semibold">Whole leave as</span>
        <span className="w-56">{select(null, (v) => v && wholeAs(Number(v)), false, 'Pick a type…', 'Whole leave as')}</span>
        {applied && lop && applied.id !== lop.id && applied.left != null && (
          <Button size="sm" variant="secondary" onClick={balanceFirst}>Use {applied.short} balance first, rest {lop.short}</Button>
        )}
        <Button size="sm" variant="secondary" onClick={() => onChange(start)} disabled={sameDays(value, start)}>Reset</Button>
        <span className="ml-auto">Off days follow the sandwich rule (Masters › Leave Masters); change any of them here.</span>
      </div>
      <div className="flex flex-wrap gap-2">
        {line.days.map((d, i) => {
          const v = value[i];
          const changed = changedAt(i);
          const off = d.kind !== 'WORK';
          return (
            <div key={d.date} className="w-56 rounded-lg border px-2 py-1.5" style={{ borderColor: 'var(--border-main)', backgroundColor: off ? 'var(--bg-subtle)' : 'var(--bg-card)' }}>
              <div className="mb-1 flex items-center justify-between text-[11px]" style={{ color: 'var(--text-muted)' }}>
                <span>{dayLabel(d.date)}{d.appliedHalf ? ' · ½' : ''}</span>
                {off && <span>{d.kind === 'HOLIDAY' ? 'Holiday' : 'Weekly off'}</span>}
              </div>
              {off
                ? select(v.leaveMasterId, (s) => setOff(d.date, s === '' ? null : Number(s)), changed, `${d.kind === 'HOLIDAY' ? 'Holiday' : 'Weekly off'} — not counted`, `${dayLabel(d.date)} counts as`)
                : select(v.leaveMasterId, (s) => s && setWork(d.date, Number(s)), changed, null, `${dayLabel(d.date)} leave type`)}
              {!off && !d.appliedHalf && <HalfPicker value={v.half ?? null} changed={(v.half ?? null) !== (line.defaults[i]?.half ?? null)} onChange={(h) => setHalf(d.date, h)} label={dayLabel(d.date)} />}
              {off && d.punched && <div className="mt-0.5 text-[10px]" style={{ color: 'var(--color-danger-text)' }}>Worked — keep it not counted</div>}
            </div>
          );
        })}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="rounded-md px-2 py-1 font-semibold" style={{ backgroundColor: 'var(--bg-card)', color: 'var(--color-warning-text)' }}>
          {parts.length > 1 ? `Saved as ${parts.length} leaves: ` : 'Saved as: '}{partsText(parts)}
        </span>
        {parts.filter((p) => p.type?.left != null).map((p) => {
          const after = (p.type!.left ?? 0) - p.days;
          return (
            <span key={p.type!.id} className="rounded-md px-2 py-1" style={{ backgroundColor: 'var(--bg-card)', color: after < 0 ? 'var(--color-danger-text)' : 'var(--text-secondary)' }}>
              {p.type!.short} left {p.type!.left} → {after}{after < 0 ? ' (short)' : ''}
            </span>
          );
        })}
        {orphan && (
          <span style={{ color: 'var(--color-danger-text)' }}>
            {dayLabel(orphan.date)} counts as {line.types.find((t) => t.id === orphan.leaveMasterId)?.short} but no working day is — pick another type or “not counted”.
          </span>
        )}
      </div>
    </div>
  );
}
