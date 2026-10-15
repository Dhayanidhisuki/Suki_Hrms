'use client';

import { useMemo } from 'react';
import { useEmployeeDirectory, type EmployeeDirectory, type EmployeeOrg } from '@/hooks/useEmployeeDirectory';
import { useTableFilters, type FilterDef } from '@/hooks/useTableFilters';

const NO_EXTRA: never[] = [];

/**
 * Approval queues are per-employee request lists whose rows carry only an
 * employee id / code. This wraps useTableFilters with the Department /
 * Designation / Employee Type dropdowns resolved through the employee
 * directory, plus whatever page-specific dimensions (Month, Leave Type, ...)
 * the caller passes in `extra`.
 *
 * `lookup` must be a stable (module-level) function. If the caller cannot list
 * employees the directory is empty and the three org dropdowns are left out
 * instead of showing a select with no options. A row that already carries its
 * department can pass `rowDepartment` (module-level too): Department then comes
 * from the row and stays available without the directory.
 */
export function useApprovalFilters<T>(
  rows: T[],
  lookup: (dir: EmployeeDirectory, row: T) => EmployeeOrg | undefined,
  extra: FilterDef<T>[] = NO_EXTRA,
  rowDepartment?: (row: T) => string | null | undefined,
) {
  const dir = useEmployeeDirectory();
  const hasDir = dir.byId.size > 0;
  const defs = useMemo<FilterDef<T>[]>(() => {
    const org = (pick: (o: EmployeeOrg) => string) => (r: T) => {
      const o = lookup(dir, r);
      return o ? pick(o) : '';
    };
    return [
      ...(rowDepartment && !hasDir ? ([{ key: 'department', label: 'Departments', get: rowDepartment }] satisfies FilterDef<T>[]) : []),
      ...(hasDir
        ? ([
            { key: 'department', label: 'Departments', get: rowDepartment ?? org((o) => o.department) },
            { key: 'designation', label: 'Designations', get: org((o) => o.designation) },
            { key: 'employeeType', label: 'Employee Types', get: org((o) => o.employeeType) },
          ] satisfies FilterDef<T>[])
        : []),
      ...extra,
    ];
  }, [dir, hasDir, lookup, extra, rowDepartment]);
  return useTableFilters(rows, defs);
}
