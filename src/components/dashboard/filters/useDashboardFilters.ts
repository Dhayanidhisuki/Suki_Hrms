'use client';

import { useCallback, useMemo } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { useEmployeeDirectory, type EmployeeOrg } from '@/hooks/useEmployeeDirectory';

/** The five global slicers every Dashboard page shares. */
export type GlobalFilterKey = 'date' | 'unit' | 'department' | 'shift' | 'employee';

export interface DashboardFilters {
  /** Range start, YYYY-MM-DD (inclusive). */
  from: string;
  /** Range end, YYYY-MM-DD (inclusive). */
  to: string;
  /**
   * Derived from the range for the sections that still work per month:
   * the year of `to`, and its month when the range sits inside one month
   * (null = the range spans several months).
   */
  year: number;
  month: number | null;
  /** Every calendar month the range touches, oldest first. */
  months: Array<{ year: number; month: number }>;
  /** Unit id as a string ('' = all). */
  unit: string;
  /** Department id as a string ('' = all). */
  department: string;
  /** Shift master id as a string ('' = all). */
  shift: string;
  /** Employee id as a string ('' = all). */
  employee: string;
}

export const ORG_FILTER_KEYS = ['unit', 'department', 'shift', 'employee'] as const;
/** For a section whose data follows every global filter. */
export const ALL_FILTERS: GlobalFilterKey[] = ['date', 'unit', 'department', 'shift', 'employee'];
export type OrgFilterKey = (typeof ORG_FILTER_KEYS)[number];

type SettableKey = 'from' | 'to' | 'unit' | 'department' | 'shift' | 'employee';
const PARAM: Record<SettableKey, string> = {
  from: 'from',
  to: 'to',
  unit: 'unit',
  department: 'dept',
  shift: 'shift',
  employee: 'emp',
};
/** Pre-range links (?year=&month=) still resolve — to that month / year. */
const LEGACY = ['year', 'month'];

const pad = (n: number) => String(n).padStart(2, '0');
export const isoDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const isIso = (v: string | null): v is string => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
const monthEnd = (y: number, m: number) => isoDate(new Date(y, m, 0));

/** Quick picks for the Date filter, resolved against today. */
export function datePresets(today = new Date()): Array<{ key: string; label: string; from: string; to: string }> {
  const t = isoDate(today);
  const y = today.getFullYear();
  const m = today.getMonth();
  const dow = (today.getDay() + 6) % 7; // Monday-based week
  const weekStart = new Date(y, m, today.getDate() - dow);
  const lastMonth = new Date(y, m - 1, 1);
  const q = Math.floor(m / 3) * 3;
  return [
    { key: 'today', label: 'Today', from: t, to: t },
    { key: 'week', label: 'This week', from: isoDate(weekStart), to: t },
    { key: 'month', label: 'This month', from: isoDate(new Date(y, m, 1)), to: t },
    { key: 'last-month', label: 'Last month', from: isoDate(lastMonth), to: monthEnd(lastMonth.getFullYear(), lastMonth.getMonth() + 1) },
    { key: 'quarter', label: 'This quarter', from: isoDate(new Date(y, q, 1)), to: t },
    { key: 'year', label: 'This year', from: `${y}-01-01`, to: t },
  ];
}

function resolveRange(params: URLSearchParams): { from: string; to: string } {
  const today = new Date();
  const t = isoDate(today);
  const f = params.get('from');
  const to = params.get('to');
  if (isIso(f) && isIso(to)) return f <= to ? { from: f, to } : { from: to, to: f };
  const ly = Number(params.get('year'));
  const lm = params.get('month');
  if (Number.isInteger(ly) && ly > 2000) {
    if (lm === 'all') return { from: `${ly}-01-01`, to: `${ly}-12-31` < t ? `${ly}-12-31` : t };
    const m = Number(lm);
    if (Number.isInteger(m) && m >= 1 && m <= 12) {
      const end = monthEnd(ly, m);
      return { from: `${ly}-${pad(m)}-01`, to: end < t ? end : t };
    }
  }
  // No date chosen → today. Users widen it (This week / This month / custom) when they need to.
  return { from: t, to: t };
}

export function monthsInRange(from: string, to: string): Array<{ year: number; month: number }> {
  const out: Array<{ year: number; month: number }> = [];
  let y = Number(from.slice(0, 4));
  let m = Number(from.slice(5, 7));
  const ey = Number(to.slice(0, 4));
  const em = Number(to.slice(5, 7));
  while ((y < ey || (y === ey && m <= em)) && out.length < 60) {
    out.push({ year: y, month: m });
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}

/**
 * Global filter state for the Dashboard pages, kept in the URL so a filtered
 * view can be bookmarked or shared and survives switching sections. Must be
 * rendered inside a <Suspense> boundary (useSearchParams).
 */
export function useDashboardFilters() {
  const params = useSearchParams();
  const pathname = usePathname();

  const filters = useMemo<DashboardFilters>(() => {
    const { from, to } = resolveRange(params);
    const months = monthsInRange(from, to);
    return {
      from,
      to,
      year: Number(to.slice(0, 4)),
      month: months.length === 1 ? months[0].month : null,
      months,
      unit: params.get(PARAM.unit) ?? '',
      department: params.get(PARAM.department) ?? '',
      shift: params.get(PARAM.shift) ?? '',
      employee: params.get(PARAM.employee) ?? '',
    };
  }, [params]);

  /**
   * Updates the URL through the native History API, which Next keeps in sync
   * with useSearchParams — the page re-renders from the new params without a
   * server round-trip (router.replace re-requested the route and showed the
   * navigation overlay for seconds in dev). `push` adds a history entry, so
   * the browser's Back button undoes it (used for opening detail dialogs).
   */
  const setParams = useCallback(
    (patch: Record<string, string | null>, opts: { push?: boolean } = {}) => {
      const next = new URLSearchParams(params.toString());
      for (const [k, v] of Object.entries(patch)) {
        if (v === null || v === '') next.delete(k);
        else next.set(k, v);
      }
      const qs = next.toString();
      const url = qs ? `${pathname}?${qs}` : pathname;
      if (opts.push) window.history.pushState(null, '', url);
      else window.history.replaceState(null, '', url);
    },
    [params, pathname],
  );

  /** Sets one filter; `clear` drops others that no longer fit it, in the same step. */
  const setFilter = useCallback(
    (key: SettableKey, value: string, clear: SettableKey[] = []) =>
      setParams({ ...Object.fromEntries(clear.map((k) => [PARAM[k], null])), [PARAM[key]]: value || null }),
    [setParams],
  );

  /** Sets both ends at once (and drops any legacy ?year=&month=). */
  const setRange = useCallback(
    (from: string, to: string) => setParams({ from, to, ...Object.fromEntries(LEGACY.map((k) => [k, null])) }),
    [setParams],
  );

  const reset = useCallback(() => {
    setParams(Object.fromEntries([...Object.values(PARAM), ...LEGACY].map((p) => [p, null])));
  }, [setParams]);

  return { filters, setFilter, setRange, setParams, reset, params };
}

/** The date range as query params for the endpoints that accept it. */
export function rangeQuery(f: DashboardFilters): string {
  return `from=${f.from}&to=${f.to}`;
}

/**
 * The org filters as the optional query params the dashboard GET endpoints
 * accept (lib/dashboardOrgFilter): "unitId=3&departmentId=7", or '' when
 * none is set. Append with `&` to an existing query string.
 */
export function orgQuery(f: DashboardFilters): string {
  const p = new URLSearchParams();
  if (f.unit) p.set('unitId', f.unit);
  if (f.department) p.set('departmentId', f.department);
  if (f.shift) p.set('shiftId', f.shift);
  if (f.employee) p.set('employeeId', f.employee);
  return p.toString();
}

/** `?…` / `&…` suffix helpers for building request URLs. */
export const withOrg = (url: string, f: DashboardFilters) => {
  const q = orgQuery(f);
  return q ? `${url}${url.includes('?') ? '&' : '?'}${q}` : url;
};

/** Which org filters are currently set. */
export function activeOrgFilters(f: DashboardFilters): OrgFilterKey[] {
  return ORG_FILTER_KEYS.filter((k) => f[k] !== '');
}

/**
 * Tests a directory entry against the org filters. Sections that hold
 * per-employee rows use this to narrow those rows client-side.
 */
export function useOrgMatcher(f: DashboardFilters) {
  const dir = useEmployeeDirectory();
  return useMemo(() => {
    const active = activeOrgFilters(f);
    const matchOrg = (org: EmployeeOrg | undefined) => {
      if (active.length === 0) return true;
      if (!org) return false;
      if (f.unit && String(org.unitId ?? '') !== f.unit) return false;
      if (f.department && String(org.departmentId ?? '') !== f.department) return false;
      if (f.shift && !org.shiftIds.some((id) => String(id) === f.shift)) return false;
      if (f.employee && String(org.id) !== f.employee) return false;
      return true;
    };
    return {
      dir,
      active,
      /** True when any of unit / department / shift / employee is set. */
      isActive: active.length > 0,
      /** Only the department filter is set — department-grained data can follow it exactly. */
      departmentOnly: active.length === 1 && active[0] === 'department',
      matchOrg,
      matchCode: (code: string | null | undefined) => (active.length === 0 ? true : matchOrg(code ? dir.byCode.get(code) : undefined)),
      matchId: (id: number | null | undefined) => (active.length === 0 ? true : matchOrg(id != null ? dir.byId.get(id) : undefined)),
    };
  }, [dir, f]);
}

/**
 * A section that only works one month at a time uses the month of the
 * range end.
 */
export function singleMonth(f: DashboardFilters): number {
  return f.month ?? Number(f.to.slice(5, 7));
}
