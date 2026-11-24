'use client';

/**
 * Salary cycle — the from and to dates of the first cycle; the same days then
 * repeat every month (lib/salaryCycle.ts). Stored as the day it ends on and
 * the date it starts from.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Button, DateInput, SectionCard, StatusBadge, useToast } from '@/components/ui';
import { cycleLabel, cycleMonthOf, cycleOf, makeCycleRule, oneMonthEnd, ruleFromDates, salaryCycle } from '@/lib/salaryCycle';

const API = '/api/masters/payroll-workflow-config';
const iso = (d: Date) => d.toISOString().slice(0, 10);
const utc = (s: string) => new Date(`${s}T00:00:00.000Z`);
const today = () => utc(new Date().toLocaleDateString('en-CA'));

type Config = Record<string, unknown> & { cutoffDayOfMonth?: number | null; cycleFrom?: string | null };

export default function SalaryCyclePage() {
  const toast = useToast();
  const [saved, setSaved] = useState<Config | null>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [saving, setSaving] = useState(false);

  const show = useCallback((config: Config) => {
    setSaved(config);
    const rule = makeCycleRule(config.cutoffDayOfMonth, config.cycleFrom);
    setFrom(rule?.from ?? '');
    setTo(rule ? iso(cycleOf(utc(rule.from), rule).end) : '');
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch(API)
      .then(async (r) => {
        if (!r.ok) throw new Error('Could not load the salary cycle');
        const json = await r.json();
        if (!cancelled) show(json);
      })
      .catch((e) => { if (!cancelled) toast.error(e instanceof Error ? e.message : 'Unknown error'); });
    return () => { cancelled = true; };
  }, [show, toast]);

  const picked = useMemo(() => ruleFromDates(from, to), [from, to]);
  const error = 'error' in picked ? picked.error : null;
  const range: [string, string] | undefined = from && to ? [from, to] : undefined;
  const rule = 'rule' in picked ? picked.rule : null;

  // The month before the first cycle, then three cycles.
  const months = useMemo(() => {
    const first = rule ? cycleMonthOf(utc(rule.from), rule) : cycleMonthOf(today(), null);
    return [-1, 0, 1, 2].map((i) => {
      const d = new Date(Date.UTC(first.year, first.month - 1 + i, 1));
      return { name: d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }), cycle: salaryCycle(d.getUTCFullYear(), d.getUTCMonth() + 1, rule) };
    });
  }, [rule]);

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch(API, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...saved, cutoffDayOfMonth: rule?.cutoffDay ?? null, cycleFrom: rule?.from ?? null }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok) throw new Error(json?.error ?? 'Failed to save');
      show(json);
      toast.success('Saved successfully.');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Unknown error');
    } finally {
      setSaving(false);
    }
  };

  if (!saved) return <p className="p-12 text-center text-sm" style={{ color: 'var(--text-muted)' }}>Loading…</p>;

  // A day saved before start dates existed: it has no effect until dates are chosen.
  const unused = saved.cutoffDayOfMonth != null && !saved.cycleFrom;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold" style={{ color: 'var(--text-primary)' }}>Salary Cycle</h1>
        <p className="mt-1 text-sm" style={{ color: 'var(--text-muted)' }}>Attendance, payroll and payslips follow these dates.</p>
      </div>

      {unused && !from && (
        <Alert tone="warning">Day {saved.cutoffDayOfMonth} is saved as the end of the cycle but is not in use. Choose the dates below to use it.</Alert>
      )}

      <SectionCard title="First cycle" description="The same days repeat every month. Earlier dates stay in their calendar month. Leave both blank for the 1st to the month end.">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <span className="mb-1.5 block text-sm font-medium" style={{ color: 'var(--text-primary)' }}>From date</span>
            <DateInput aria-label="From date" highlightRange={range} value={from} onChange={(e) => { setFrom(e.target.value); setTo(oneMonthEnd(e.target.value)); }} />
          </div>
          <div>
            <span className="mb-1.5 block text-sm font-medium" style={{ color: 'var(--text-primary)' }}>To date</span>
            <DateInput aria-label="To date" highlightRange={range} value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
        </div>
        {error && <p role="alert" className="mt-3 text-sm" style={{ color: 'var(--color-danger)' }}>{error}</p>}
        <div className="mt-4 flex flex-wrap justify-end gap-3">
          <Button variant="ghost" onClick={() => { setFrom(''); setTo(''); }} disabled={saving || (!from && !to)}>Clear</Button>
          <Button variant="secondary" onClick={() => show(saved)} disabled={saving}>Reset</Button>
          <Button variant="primary" onClick={save} disabled={saving || !!error}>{saving ? 'Saving…' : 'Save'}</Button>
        </div>
      </SectionCard>

      {!error && (
        <SectionCard title="Salary months" flush>
          <ul>
            {months.map(({ name, cycle }) => (
              <li key={name} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-b px-4 py-3 text-sm last:border-b-0" style={{ borderColor: 'var(--border-main)' }}>
                <span className="w-40 font-medium" style={{ color: 'var(--text-primary)' }}>{name}</span>
                <span className="flex-1 whitespace-nowrap tabular-nums" style={{ color: 'var(--text-primary)' }}>{cycleLabel(cycle)}</span>
                {cycle.days < cycle.divisor
                  ? <StatusBadge tone="warning">{`Short month: paid ${cycle.days} of ${cycle.divisor} days`}</StatusBadge>
                  : <span className="tabular-nums" style={{ color: 'var(--text-muted)' }}>{cycle.days} days</span>}
              </li>
            ))}
          </ul>
        </SectionCard>
      )}
    </div>
  );
}
