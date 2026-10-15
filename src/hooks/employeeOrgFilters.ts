import type { EmployeeDirectory, EmployeeOrg } from '@/hooks/useEmployeeDirectory';
import type { FilterDef } from '@/hooks/useTableFilters';

type OrgDim = 'department' | 'designation' | 'employeeType' | 'unit';

const LABELS: Record<OrgDim, string> = {
  department: 'Departments',
  designation: 'Designations',
  employeeType: 'Employee Types',
  unit: 'Units',
};

/**
 * Department / Designation / Employee Type / Unit dropdown defs for a table whose
 * rows reference an employee. `getOrg` maps a row to its EmployeeOrg (usually
 * `dir.byId.get(row.employeeId)`). Returns [] until the directory has people in it
 * (still loading, or the caller can't list employees) so no empty dropdowns show.
 * Memoise the result with the directory in the deps.
 */
export function employeeOrgFilters<T>(
  dir: EmployeeDirectory,
  getOrg: (row: T) => EmployeeOrg | undefined,
  dims: OrgDim[] = ['department', 'designation', 'employeeType'],
): FilterDef<T>[] {
  if (dir.byId.size === 0) return [];
  return dims.map((d) => ({
    key: d,
    label: LABELS[d],
    get: (row: T) => getOrg(row)?.[d] ?? '',
    width: 'w-48',
  }));
}
