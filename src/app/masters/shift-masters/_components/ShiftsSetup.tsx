'use client';

/**
 * Shifts redesign (2026-12-04): the Time & Attendance setup strip and the
 * Shift Masters / Rotation Plans switch shown at the top of both pages.
 *
 * Display only. Every number comes from the existing list GETs (their
 * `pagination.total`) and the Attendance Rules GET; nothing here saves.
 */

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, ChevronDown, ChevronUp, CircleCheck, Circle, Lock } from 'lucide-react';

async function totalOf(url: string): Promise<number | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const json = await res.json();
    return typeof json?.pagination?.total === 'number' ? json.pagination.total : null;
  } catch {
    return null;
  }
}

/** Attendance Rules counts as set up once the company has saved it (the GET returns defaults with no id until then). */
async function rulesSaved(): Promise<boolean | null> {
  try {
    const res = await fetch('/api/masters/lom-config');
    if (!res.ok) return null;
    const json = await res.json();
    return Boolean(json?.id);
  } catch {
    return null;
  }
}

// ─── Shift Masters / Rotation Plans switch ──────────────────────────────

type ShiftsTab = 'shifts' | 'rotation';

/** The two Shifts pages as one segmented switch with their counts. Plain links — each page keeps its own URL. */
export function ShiftsTabs({ current, refreshKey = 0 }: { current: ShiftsTab; refreshKey?: number }) {
  const [counts, setCounts] = useState<{ shifts: number | null; plans: number | null }>({ shifts: null, plans: null });

  useEffect(() => {
    let cancelled = false;
    Promise.all([totalOf('/api/masters/shift-masters?limit=1'), totalOf('/api/masters/shift-rotation-plans?limit=1')]).then(([shifts, plans]) => {
      if (!cancelled) setCounts({ shifts, plans });
    });
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  const tabs: { k: ShiftsTab; label: string; href: string; n: number | null }[] = [
    { k: 'shifts', label: 'Shift Masters', href: '/masters/shift-masters', n: counts.shifts },
    { k: 'rotation', label: 'Rotation Plans', href: '/masters/shift-rotation-plans', n: counts.plans },
  ];

  return (
    <nav aria-label="Shifts pages" className="inline-flex items-center gap-0.5 self-start rounded-xl border p-1" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }}>
      {tabs.map((t) => {
        const on = t.k === current;
        return (
          <Link
            key={t.k}
            href={t.href}
            aria-current={on ? 'page' : undefined}
            className="inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-sm transition-colors"
            style={on ? { backgroundColor: 'var(--bg-card)', color: 'var(--text-primary)', fontWeight: 600, boxShadow: '0 1px 2px rgb(0 0 0 / 0.08)' } : { color: 'var(--text-muted)' }}
          >
            {t.label}
            {t.n !== null && (
              <span
                className="rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums"
                style={on ? { backgroundColor: 'var(--primary-light)', color: 'var(--primary)' } : { backgroundColor: 'var(--bg-card)', color: 'var(--text-muted)' }}
              >
                {t.n}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}

// ─── Time & Attendance setup strip ──────────────────────────────────────

type StageKey = 'org' | 'shifts' | 'rotation' | 'rules' | 'ot' | 'assign';

interface Stage {
  k: StageKey;
  label: string;
  href: string;
  /** true = set up, false = not yet, null = couldn't tell (no access / failed) or not a checkable step. */
  done: boolean | null;
  locked?: string;
  note: string;
  counted: boolean;
}

const COLLAPSE_KEY = 'ta-setup-collapsed';

/**
 * The Time & Attendance masters in setup order, each with whether it has
 * anything in it yet. "Assign staff" lives in Workforce and has no single
 * done/not-done count, so it is shown as the last step without a tick.
 */
export function SetupPipeline({ current, refreshKey = 0 }: { current: StageKey; refreshKey?: number }) {
  const [data, setData] = useState<{ org: number | null; shifts: number | null; rotation: number | null; ot: number | null; rules: boolean | null } | null>(null);
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setCollapsed(localStorage.getItem(COLLAPSE_KEY) === '1');
    } catch {
      /* storage blocked — stay open */
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      totalOf('/api/masters/departments?limit=1'),
      totalOf('/api/masters/shift-masters?limit=1&status=active'),
      totalOf('/api/masters/shift-rotation-plans?limit=1'),
      totalOf('/api/masters/ot-plans?limit=1'),
      rulesSaved(),
    ]).then(([org, shifts, rotation, ot, rules]) => {
      if (!cancelled) setData({ org, shifts, rotation, ot, rules });
    });
    return () => {
      cancelled = true;
    };
  }, [refreshKey]);

  const toggle = () => {
    setCollapsed((c) => {
      try {
        localStorage.setItem(COLLAPSE_KEY, c ? '0' : '1');
      } catch {
        /* storage blocked */
      }
      return !c;
    });
  };

  const has = (n: number | null | undefined) => (n === null || n === undefined ? null : n > 0);
  const noShift = data !== null && data.shifts === 0;
  const base: Stage[] = [
    { k: 'org', label: 'Org basics', href: '/masters/departments', done: has(data?.org), note: '', counted: true },
    { k: 'shifts', label: 'Shifts', href: '/masters/shift-masters', done: has(data?.shifts), note: '', counted: true },
    { k: 'rotation', label: 'Rotation Plans', href: '/masters/shift-rotation-plans', done: has(data?.rotation), locked: noShift ? 'Needs 1 shift' : undefined, note: '', counted: true },
    { k: 'rules', label: 'Attendance rules', href: '/masters/lom-config', done: data ? data.rules : null, note: '', counted: true },
    { k: 'ot', label: 'Overtime', href: '/masters/ot-plans', done: has(data?.ot), note: '', counted: true },
    { k: 'assign', label: 'Assign staff', href: '/workforce/shift-plan', done: null, locked: noShift ? 'Needs 1 shift' : undefined, note: 'Last step', counted: false },
  ];
  const stages: Stage[] = base.map((s) => ({
    ...s,
    note: s.note || (s.locked ? s.locked : s.done === true ? 'Done' : s.done === false ? (s.k === 'rules' ? 'Using defaults' : 'Not started') : data ? 'Open' : '…'),
  }));

  const counted = stages.filter((s) => s.counted);
  const doneCount = counted.filter((s) => s.done === true).length;
  const curIdx = stages.findIndex((s) => s.k === current);
  const next = stages.slice(curIdx + 1).find((s) => s.done !== true && !s.locked);

  const nextBtn = next && (
    <Link
      href={next.href}
      className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition hover:opacity-90"
      style={{ backgroundColor: 'var(--primary)', color: 'var(--primary-foreground, #fff)' }}
    >
      Next: {next.label}
      <ArrowRight className="h-3.5 w-3.5" aria-hidden />
    </Link>
  );

  return (
    <section aria-label="Time and Attendance setup" className="rounded-2xl border p-4" style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' }}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>Time &amp; Attendance setup</h2>
          {data && (
            <span className="rounded-full px-2.5 py-0.5 text-xs font-medium tabular-nums" style={{ backgroundColor: 'var(--primary-light)', color: 'var(--primary)' }}>
              {doneCount} of {counted.length} set up
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {nextBtn}
          <button
            type="button"
            onClick={toggle}
            aria-expanded={!collapsed}
            className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition hover:opacity-80"
            style={{ borderColor: 'var(--border-main)', color: 'var(--text-secondary)', backgroundColor: 'var(--bg-card)' }}
          >
            {collapsed ? <ChevronDown className="h-3.5 w-3.5" aria-hidden /> : <ChevronUp className="h-3.5 w-3.5" aria-hidden />}
            {collapsed ? 'Show steps' : 'Hide'}
          </button>
        </div>
      </div>

      {!collapsed && (
        <ol className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">
          {stages.map((s, i) => {
            const on = s.k === current;
            const icon = s.locked ? (
              <Lock className="h-4 w-4" style={{ color: 'var(--text-muted)' }} aria-hidden />
            ) : s.done ? (
              <CircleCheck className="h-4 w-4" style={{ color: 'var(--color-success)' }} aria-hidden />
            ) : on ? (
              <span className="mr-0.5 h-2.5 w-2.5 rounded-full" style={{ backgroundColor: 'var(--primary)' }} aria-hidden />
            ) : (
              <Circle className="h-4 w-4" style={{ color: 'var(--text-subtle, var(--text-muted))' }} aria-hidden />
            );
            const look = on
              ? { borderColor: 'var(--primary)', backgroundColor: 'var(--primary-light)', boxShadow: '0 0 0 1px var(--primary)' }
              : s.locked
                ? { borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)' }
                : { borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-card)' };
            const noteColor = s.done && !on ? 'var(--color-success-text)' : on ? 'var(--primary)' : 'var(--text-muted)';
            const inner = (
              <>
                <span className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-semibold" style={{ color: on ? 'var(--primary)' : s.locked ? 'var(--text-muted)' : 'var(--text-primary)' }}>
                    {i + 1}. {s.label}
                  </span>
                  {icon}
                </span>
                <span className="text-xs font-medium" style={{ color: noteColor }}>
                  {on ? (s.done ? 'Done · you are here' : 'You are here') : s.note}
                </span>
              </>
            );
            return (
              <li key={s.k} className="min-w-0">
                {s.locked ? (
                  <div title={`${s.locked} first`} className="flex h-full flex-col justify-between gap-1.5 rounded-xl border p-3" style={look}>
                    {inner}
                  </div>
                ) : (
                  <Link
                    href={s.href}
                    aria-current={on ? 'step' : undefined}
                    className="flex h-full flex-col justify-between gap-1.5 rounded-xl border p-3 transition-shadow hover:shadow-sm"
                    style={look}
                  >
                    {inner}
                  </Link>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
