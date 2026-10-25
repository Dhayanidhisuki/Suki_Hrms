'use client';

/**
 * Dashboard drill-down scope for approval queues. The Pending Approvals
 * dialog on Admin Overview links here with ?unitId=&departmentId=&shiftId=
 * &onlyEmployeeId= — the queues then list only those employees' requests,
 * matched on their current placement. Without those params nothing changes.
 * Reads useSearchParams, so the page must sit inside a <Suspense> boundary.
 */

import { useMemo } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEmployeeDirectory, type EmployeeDirectory, type EmployeeOrg } from '@/hooks/useEmployeeDirectory';

const KEYS = ['unitId', 'departmentId', 'shiftId', 'onlyEmployeeId'] as const;

function useScope() {
  const params = useSearchParams();
  return useMemo(() => {
    const n = (k: string) => (Number(params.get(k)) > 0 ? Number(params.get(k)) : undefined);
    const s = { unitId: n('unitId'), departmentId: n('departmentId'), shiftId: n('shiftId'), employeeId: n('onlyEmployeeId') };
    return Object.values(s).some((v) => v !== undefined) ? s : null;
  }, [params]);
}

/** `rows` narrowed to the dashboard's selection (unchanged when no scope is set). */
export function useDashboardScope<T>(rows: T[], lookup: (dir: EmployeeDirectory, row: T) => EmployeeOrg | undefined): T[] {
  const scope = useScope();
  const dir = useEmployeeDirectory();
  return useMemo(() => {
    if (!scope) return rows;
    return rows.filter((r) => {
      const o = lookup(dir, r);
      if (!o) return false;
      if (scope.employeeId !== undefined && o.id !== scope.employeeId) return false;
      if (scope.unitId !== undefined && o.unitId !== scope.unitId) return false;
      if (scope.departmentId !== undefined && o.departmentId !== scope.departmentId) return false;
      if (scope.shiftId !== undefined && o.shiftId !== scope.shiftId) return false;
      return true;
    });
  }, [rows, scope, dir, lookup]);
}

/** "Dashboard selection · Show everyone" strip; renders nothing without a scope. */
export function DashboardScopeBanner() {
  const scope = useScope();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  if (!scope) return null;
  const clear = () => {
    const next = new URLSearchParams(params.toString());
    for (const k of KEYS) next.delete(k);
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };
  return (
    <div
      className="flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-xs"
      style={{ borderColor: 'var(--border-main)', backgroundColor: 'var(--bg-subtle)', color: 'var(--text-secondary)' }}
    >
      <span className="font-semibold">Dashboard selection</span>
      <span>· only requests from employees matching the dashboard filters</span>
      <button type="button" onClick={clear} className="ml-auto cursor-pointer font-semibold hover:underline" style={{ color: 'var(--primary)' }}>
        Show everyone
      </button>
    </div>
  );
}
