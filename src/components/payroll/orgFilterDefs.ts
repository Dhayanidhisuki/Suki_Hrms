import type { FilterDef } from '@/hooks/useTableFilters';
import type { EmployeeDirectory, EmployeeOrg } from '@/hooks/useEmployeeDirectory';

export type OrgDim = 'department' | 'designation' | 'employeeType' | 'unit';

const ORG_LABELS: Record<OrgDim, string> = {
  department: 'Departments',
  designation: 'Designations',
  employeeType: 'Employee Types',
  unit: 'Units',
};

/**
 * Department / Designation / Employee Type (/ Unit) dropdown defs for a table of
 * per-employee rows, resolved through the employee directory. Returns no defs
 * until the directory has loaded with at least one employee (a caller who can't
 * list employees simply gets no org dropdowns). Memoise the result on `dir`.
 */
export function orgFilterDefs<T>(
  dir: EmployeeDirectory,
  orgOf: (row: T) => EmployeeOrg | undefined,
  dims: OrgDim[] = ['department', 'designation', 'employeeType'],
): FilterDef<T>[] {
  if (dir.loading || dir.byId.size === 0) return [];
  return dims.map((d) => ({ key: d, label: ORG_LABELS[d], get: (r: T) => orgOf(r)?.[d] }));
}
