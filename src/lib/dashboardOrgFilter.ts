/**
 * Optional Unit / Department / Shift / Employee filter shared by the Dashboard
 * GET endpoints (?unitId=&departmentId=&shiftId=&employeeId=). Every param is
 * optional and ignored unless it is a positive integer, so a caller that sends
 * none of them gets exactly the unfiltered response it always got.
 *
 * Placement is the employee's *current* job record (effectiveTo = null) —
 * the same placement the employee directory and the dashboard pickers show.
 * Shift: a fixed shift, or a rotation that includes it (shiftJobWhere).
 */

import { Prisma } from '@prisma/client';

export interface OrgFilter {
  unitId?: number;
  departmentId?: number;
  shiftId?: number;
  employeeId?: number;
}

function positiveInt(v: string | null): number | undefined {
  if (!v) return undefined;
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : undefined;
}

export function parseOrgFilter(searchParams: URLSearchParams): OrgFilter {
  return {
    unitId: positiveInt(searchParams.get('unitId')),
    departmentId: positiveInt(searchParams.get('departmentId')),
    shiftId: positiveInt(searchParams.get('shiftId')),
    employeeId: positiveInt(searchParams.get('employeeId')),
  };
}

export function hasOrgFilter(f: OrgFilter): boolean {
  return f.unitId !== undefined || f.departmentId !== undefined || f.shiftId !== undefined || f.employeeId !== undefined;
}

/**
 * Prisma `JobInfo` where-fragment for "works this shift" — the same choice
 * resolveDailyShift makes: a rotational employee works the shifts of their
 * rotation plan, everyone else (and a rotation without slots) the fixed shift.
 */
export function shiftJobWhere(shiftId: number): Prisma.JobInfoWhereInput {
  return {
    OR: [
      { shiftAssignmentType: 'ROTATIONAL', shiftRotationPlan: { slots: { some: { shiftMasterId: shiftId } } } },
      {
        shiftMasterId: shiftId,
        OR: [
          { shiftAssignmentType: null },
          { shiftAssignmentType: { not: 'ROTATIONAL' } },
          { shiftRotationPlanId: null },
          { shiftRotationPlan: { slots: { none: {} } } },
        ],
      },
    ],
  };
}

/** Prisma `Employee` where-fragment for the filter; `{}` when no filter is set. */
export function employeeOrgWhere(f: OrgFilter): Prisma.EmployeeWhereInput {
  if (!hasOrgFilter(f)) return {};
  const job =
    f.unitId !== undefined || f.departmentId !== undefined || f.shiftId !== undefined
      ? {
          jobInfos: {
            some: {
              effectiveTo: null,
              ...(f.unitId !== undefined ? { unitId: f.unitId } : {}),
              ...(f.departmentId !== undefined ? { departmentId: f.departmentId } : {}),
              ...(f.shiftId !== undefined ? shiftJobWhere(f.shiftId) : {}),
            },
          },
        }
      : {};
  return { ...(f.employeeId !== undefined ? { id: f.employeeId } : {}), ...job };
}

/**
 * Raw-SQL condition for the filter against an `[Employee]` table aliased `e`,
 * starting with `AND` so it can be appended to an existing WHERE; empty when
 * no filter is set. Values are bound parameters, never interpolated text.
 */
export function employeeOrgSql(f: OrgFilter): Prisma.Sql {
  if (!hasOrgFilter(f)) return Prisma.empty;
  const job =
    f.unitId !== undefined || f.departmentId !== undefined || f.shiftId !== undefined
      ? Prisma.sql` AND EXISTS (SELECT 1 FROM [JobInfo] jf WHERE jf.[employeeId] = e.[id] AND jf.[effectiveTo] IS NULL${
          f.unitId !== undefined ? Prisma.sql` AND jf.[unitId] = ${f.unitId}` : Prisma.empty
        }${f.departmentId !== undefined ? Prisma.sql` AND jf.[departmentId] = ${f.departmentId}` : Prisma.empty}${
          f.shiftId !== undefined
            ? Prisma.sql` AND ((jf.[shiftAssignmentType] = 'ROTATIONAL' AND EXISTS (SELECT 1 FROM [ShiftRotationSlot] rs WHERE rs.[shiftRotationPlanId] = jf.[shiftRotationPlanId] AND rs.[shiftMasterId] = ${f.shiftId}))
                OR (jf.[shiftMasterId] = ${f.shiftId} AND (jf.[shiftAssignmentType] IS NULL OR jf.[shiftAssignmentType] <> 'ROTATIONAL'
                  OR NOT EXISTS (SELECT 1 FROM [ShiftRotationSlot] rs WHERE rs.[shiftRotationPlanId] = jf.[shiftRotationPlanId]))))`
            : Prisma.empty
        })`
      : Prisma.empty;
  const emp = f.employeeId !== undefined ? Prisma.sql` AND e.[id] = ${f.employeeId}` : Prisma.empty;
  return Prisma.sql`${emp}${job}`;
}

/**
 * Ids of the matching employees in a company — for endpoints that aggregate
 * in raw SQL or over rows keyed by employeeId. `null` means "no filter".
 */
export async function matchingEmployeeIds(
  db: { employee: { findMany: (args: { where: Prisma.EmployeeWhereInput; select: { id: true } }) => Promise<{ id: number }[]> } },
  companyId: number,
  f: OrgFilter,
): Promise<Set<number> | null> {
  if (!hasOrgFilter(f)) return null;
  const rows = await db.employee.findMany({ where: { companyId, ...employeeOrgWhere(f) }, select: { id: true } });
  return new Set(rows.map((r) => r.id));
}
