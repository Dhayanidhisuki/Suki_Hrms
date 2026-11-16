'use client';

/**
 * Clicking an employee in a report table opens that employee's page — the
 * one that fits the report: Birthday → profile Personal tab, KYC → KYC tab,
 * Payroll / Finance / Statutory → Salary tab, Attendance → the employee's
 * attendance overview, Performance → KPI / KRA tab, anything else → the
 * profile's Basic tab. Opens in the same browser tab (Back returns).
 *
 * The Reports layout provides this; DataTable reads it for its Employee /
 * Name / Emp ID cells. Outside Reports there's no provider, so other tables
 * are unchanged.
 */

import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { useEmployeeDirectory, nameKey, type EmployeeDirectory } from '@/hooks/useEmployeeDirectory';

/** The row's own employee: name or code column (not a manager / approver column). */
const NAME_KEY = /^(employeename|employee|name)$/i;
const NAME_LABEL = /^(employee|employee name|name)$/i;
const CODE_KEY = /^(employeecode|empcode|empid|oldemployeecode)$/i;
const CODE_LABEL = /^emp(loyee)? ?(id|code)$/i;

export function isEmployeeColumn(key: string, label: unknown): boolean {
  const l = typeof label === 'string' ? label.trim() : '';
  return NAME_KEY.test(key) || CODE_KEY.test(key) || (l !== '' && (NAME_LABEL.test(l) || CODE_LABEL.test(l)));
}

/** Where an employee link from this report goes. */
export function employeeHref(pathname: string, id: number): string {
  if (/^\/reports\/(attendance|attendance-summary)(\/|$)/.test(pathname)) return `/workforce/attendance/overview?employeeId=${id}`;
  const tab = pathname.startsWith('/reports/employee/birthday')
    ? 'personal'
    : pathname.startsWith('/reports/employee/kyc')
      ? 'kyc'
      : /^\/reports\/(payroll|payroll-summary|finance|statutory|exceptions|business)(\/|$)/.test(pathname)
        ? 'salary'
        : pathname.startsWith('/reports/performance')
          ? 'kra'
          : 'basic';
  return `/employees/${id}?tab=${tab}`;
}

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** The row's employee id: its own id field, a nested employee, its code, then a unique name. */
export function employeeIdOf(row: Record<string, unknown>, dir: Pick<EmployeeDirectory, 'byCode' | 'byName'>): number | null {
  if (typeof row.employeeId === 'number') return row.employeeId;
  const nested = row.employee && typeof row.employee === 'object' ? (row.employee as Record<string, unknown>) : null;
  if (nested && typeof nested.id === 'number') return nested.id;
  const code = str(row.employeeCode) ?? str(row.empCode) ?? str(row.empId) ?? (nested ? str(nested.employeeCode) : null);
  if (code) {
    const hit = dir.byCode.get(code);
    if (hit) return hit.id;
  }
  const name = str(row.employeeName) ?? (nested ? str(`${nested.firstName ?? ''} ${nested.lastName ?? ''}`) : null) ?? str(row.name);
  return name ? dir.byName.get(nameKey(name))?.id ?? null : null;
}

type LinkFor = (row: Record<string, unknown>, key: string, label: unknown) => string | null;

const Ctx = createContext<LinkFor | null>(null);

export function ReportEmployeeLinks({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const dir = useEmployeeDirectory();
  // Visitor reports name visitors, not employees — never link those.
  const off = pathname.startsWith('/reports/visitor');
  const linkFor = useMemo<LinkFor | null>(() => {
    if (off) return null;
    return (row, key, label) => {
      if (!isEmployeeColumn(key, label)) return null;
      const id = employeeIdOf(row, dir);
      return id ? employeeHref(pathname, id) : null;
    };
  }, [off, dir, pathname]);
  return <Ctx.Provider value={linkFor}>{children}</Ctx.Provider>;
}

/** DataTable: link for a cell, or null. Null outside Reports. */
export function useReportEmployeeLink() {
  return useContext(Ctx);
}
