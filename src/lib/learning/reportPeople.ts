/**
 * Who is on a learning report row: Emp ID, name and current department, plus
 * the department / employee filter every employee report applies.
 */

import { prisma } from '@/lib/prisma';
import { empId } from '@/lib/employeeId';

export interface ReportPerson {
  id: number;
  empId: string;
  name: string;
  departmentId: number | null;
  department: string;
  designation: string;
}

export interface PeopleFilter { departmentId?: number | null; employeeId?: number | null }

/** The people behind the given employee ids (any status — a report may show leavers). */
export async function reportPeople(companyId: number, ids: number[]): Promise<Map<number, ReportPerson>> {
  const unique = [...new Set(ids)].filter((id) => Number.isInteger(id));
  if (!unique.length) return new Map();
  const emps = await prisma.employee.findMany({
    where: { companyId, id: { in: unique } },
    select: {
      id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true,
      jobInfos: { where: { effectiveTo: null }, take: 1, select: { departmentId: true, department: { select: { name: true } }, designation: { select: { name: true } } } },
    },
  });
  return new Map(emps.map((e) => {
    const job = e.jobInfos[0];
    return [e.id, {
      id: e.id,
      empId: empId(e),
      name: [e.firstName, e.lastName].filter(Boolean).join(' '),
      departmentId: job?.departmentId ?? null,
      department: job?.department?.name ?? '',
      designation: job?.designation?.name ?? '',
    }];
  }));
}

/** Whether a row for this employee passes the department / employee filter. */
export function personPasses(person: ReportPerson | undefined, employeeId: number, f: PeopleFilter): boolean {
  if (f.employeeId && employeeId !== f.employeeId) return false;
  if (f.departmentId && person?.departmentId !== f.departmentId) return false;
  return true;
}
