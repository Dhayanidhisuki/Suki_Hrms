/**
 * The two identifiers every employee carries.
 *
 *  - Emp ID       — Employee.oldEmployeeCode: the company's own code, the same
 *                   value enrolled on the biometric device (E002, E049, …).
 *                   Biometric sync, app-attendance sync and Bulk Upload all
 *                   match on it. This is what people know an employee by, and
 *                   the only one shown. Numbered by Masters > Employee ID
 *                   (src/lib/employee/empIdPolicy.ts) or typed by HR.
 *  - Reference ID — Employee.employeeCode: the system-generated code
 *                   (EMP001, EMP002, …). Always present, kept in the database
 *                   and created in the background; never shown (2026-11-25).
 *
 * Searches still match either.
 */

export const EMP_ID_LABEL = 'Emp ID';
/** Shown for an employee who has no Emp ID. ASCII: it also reaches file names and response headers. */
export const NO_EMP_ID = '-';

export interface EmployeeCodes {
  employeeCode?: string | null;
  oldEmployeeCode?: string | null;
}

/**
 * The Emp ID to display, NO_EMP_ID when the employee has none. A row that does
 * not carry oldEmployeeCode at all (undefined) already has its Emp ID mapped
 * into employeeCode by the API.
 */
export function empId(e: EmployeeCodes | null | undefined): string {
  if (!e) return '';
  if (e.oldEmployeeCode === undefined) return e.employeeCode?.trim() || '';
  return e.oldEmployeeCode?.trim() || NO_EMP_ID;
}

/** Prisma `where` fragment matching a search term against either code. */
export function employeeCodeSearch(term: string) {
  return [{ oldEmployeeCode: { contains: term } }, { employeeCode: { contains: term } }];
}
