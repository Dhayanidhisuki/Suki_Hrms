/**
 * The two identifiers every employee carries, and how the UI names them.
 *
 *  - Emp ID       — Employee.oldEmployeeCode: the company's own code, the same
 *                   value enrolled on the biometric device (E002, E049, …).
 *                   Biometric sync, app-attendance sync and Bulk Upload all
 *                   match on it. This is what people know an employee by.
 *  - Reference ID — Employee.employeeCode: the system-generated code
 *                   (EMP001, EMP002, …) from the company's code policy. Always
 *                   present; shown only where a second, internal key helps.
 *
 * Screens and exports label the first "Emp ID" and the second "Reference ID",
 * and searches match either.
 */

export const EMP_ID_LABEL = 'Emp ID';
export const REFERENCE_ID_LABEL = 'Reference ID';

export interface EmployeeCodes {
  employeeCode?: string | null;
  oldEmployeeCode?: string | null;
}

/**
 * The Emp ID to display: the biometric code, or the Reference ID for the rare
 * employee who has none yet (e.g. a new joiner not enrolled on a device), so
 * the cell is never blank.
 */
export function empId(e: EmployeeCodes | null | undefined): string {
  if (!e) return '';
  return e.oldEmployeeCode?.trim() || e.employeeCode?.trim() || '';
}

/** Prisma `where` fragment matching a search term against either code. */
export function employeeCodeSearch(term: string) {
  return [{ oldEmployeeCode: { contains: term } }, { employeeCode: { contains: term } }];
}
