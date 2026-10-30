/**
 * "Only for departments / designations / employment types" on a document type.
 * Each restriction is a comma-separated list of names or codes; blank means
 * everyone. A type applies to an employee when every non-blank restriction
 * matches their current job profile.
 */

import { prisma } from '@/lib/prisma';

export type ApplicabilityType = {
  applicableDepartment?: string | null;
  applicableDesignation?: string | null;
  applicableEmploymentType?: string | null;
};

export type EmployeeJobProfile = {
  department: string[];
  designation: string[];
  employmentType: string[];
};

const tokens = (csv: string | null | undefined): string[] =>
  (csv ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);

/** Pure: does this type apply to a person with this profile? An unknown profile never hides a type. */
export function typeAppliesTo(type: ApplicabilityType, profile: EmployeeJobProfile | null): boolean {
  const checks: Array<[string | null | undefined, string[] | undefined]> = [
    [type.applicableDepartment, profile?.department],
    [type.applicableDesignation, profile?.designation],
    [type.applicableEmploymentType, profile?.employmentType],
  ];
  for (const [csv, have] of checks) {
    const wanted = tokens(csv);
    if (wanted.length === 0 || !have) continue;
    if (!have.some((h) => wanted.includes(h.toLowerCase()))) return false;
  }
  return true;
}

/** The employee's current job profile (names and codes), or null when they have none. */
export async function loadEmployeeJobProfile(employeeId: number): Promise<EmployeeJobProfile | null> {
  const job = await prisma.jobInfo.findFirst({
    where: { employeeId, effectiveTo: null },
    select: {
      department: { select: { code: true, name: true } },
      designation: { select: { code: true, name: true } },
      employeeType: { select: { code: true, name: true } },
    },
  });
  if (!job) return null;
  const pair = (x: { code: string; name: string }) => [x.code, x.name];
  return {
    department: pair(job.department),
    designation: pair(job.designation),
    employmentType: pair(job.employeeType),
  };
}
