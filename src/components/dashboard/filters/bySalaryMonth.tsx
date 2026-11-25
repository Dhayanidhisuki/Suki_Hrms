'use client';

import { useEffect, useMemo, useState, type ComponentType } from 'react';
import { Alert, Spinner } from '@/components/ui';
import type { CycleRule } from '@/lib/salaryCycle';
import { salaryMonthsBetween } from '@/lib/payroll/salaryMonths';
import type { DashboardSectionProps } from './DashboardPageShell';

/**
 * Wraps a section that reads `filters.year` / `month` / `months` so they are
 * the salary months of the dates picked (26 Nov on a 26–25 cycle is December),
 * not the calendar months. A company on calendar months is unaffected.
 */
export function bySalaryMonth(Component: ComponentType<DashboardSectionProps>): ComponentType<DashboardSectionProps> {
  function BySalaryMonth({ filters }: DashboardSectionProps) {
    const [loaded, setLoaded] = useState<{ rule: CycleRule | null } | null>(null);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
      let cancelled = false;
      (async () => {
        try {
          const res = await fetch('/api/payroll/runs?limit=1');
          const json = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
          if (!cancelled) setLoaded({ rule: json.cycleRule ?? null });
        } catch (e) {
          if (!cancelled) setError(e instanceof Error ? e.message : 'Could not load the salary cycle');
        }
      })();
      return () => {
        cancelled = true;
      };
    }, []);

    const scoped = useMemo(() => {
      if (!loaded) return null;
      const months = salaryMonthsBetween(filters.from, filters.to, loaded.rule).map(({ year, month }) => ({ year, month }));
      const last = months[months.length - 1];
      return { ...filters, months, year: last.year, month: months.length === 1 ? last.month : null };
    }, [loaded, filters]);

    if (error) return <Alert tone="danger">{error}</Alert>;
    if (!scoped) return <div className="flex min-h-[30vh] items-center justify-center"><Spinner /></div>;
    return <Component filters={scoped} />;
  }
  return BySalaryMonth;
}
