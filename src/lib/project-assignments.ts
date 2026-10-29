/**
 * Business rules + serialisation for ProjectAssignment rows, shared by the
 * project-side (/api/masters/projects/[id]/assignments) and employee-side
 * (/api/employees/[id]/projects) routes so both enforce the same thing:
 *
 *   1. project and employee exist, are active, and belong to the same company;
 *   2. the same employee is not already on the same project for an
 *      overlapping period;
 *   3. across all of the employee's assignments, no day is committed above
 *      100% (so two non-overlapping 60% rows are fine; an overlapping pair
 *      is not).
 *
 * Pure functions (`periodsOverlap`, `maxCommittedPercent`) are exported for
 * unit tests; `assertAssignmentAllowed` does the DB reads.
 */

import type { Prisma } from '@prisma/client';

export interface Period {
  from: Date;
  /** null = open-ended */
  to: Date | null;
}

export interface PercentPeriod extends Period {
  percent: number;
}

export class AssignmentRuleError extends Error {
  constructor(message: string, public readonly status: 400 | 404 | 409) {
    super(message);
  }
}

const dayStart = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));

/** True when the two inclusive date ranges share at least one day. */
export function periodsOverlap(a: Period, b: Period): boolean {
  const aFrom = dayStart(a.from).getTime();
  const bFrom = dayStart(b.from).getTime();
  const aTo = a.to ? dayStart(a.to).getTime() : Number.POSITIVE_INFINITY;
  const bTo = b.to ? dayStart(b.to).getTime() : Number.POSITIVE_INFINITY;
  return aFrom <= bTo && bFrom <= aTo;
}

/**
 * Highest total % committed on any single day inside `candidate`, counting the
 * candidate itself plus every `existing` row that overlaps it. Evaluated at
 * each row's start day (the total can only change where a row begins), so it
 * is exact without walking every day.
 */
export function maxCommittedPercent(candidate: PercentPeriod, existing: PercentPeriod[]): number {
  const overlapping = existing.filter((e) => periodsOverlap(candidate, e));
  const candFrom = dayStart(candidate.from).getTime();
  const candTo = candidate.to ? dayStart(candidate.to).getTime() : Number.POSITIVE_INFINITY;
  const points = new Set<number>([candFrom]);
  for (const e of overlapping) {
    const t = dayStart(e.from).getTime();
    if (t >= candFrom && t <= candTo) points.add(t);
  }
  let max = 0;
  for (const t of points) {
    const probe: Period = { from: new Date(t), to: new Date(t) };
    const total = overlapping
      .filter((e) => periodsOverlap(probe, e))
      .reduce((sum, e) => sum + e.percent, candidate.percent);
    if (total > max) max = total;
  }
  return Math.round(max * 100) / 100;
}

export const toIsoDate = (d: Date | null | undefined): string | null => (d ? d.toISOString().slice(0, 10) : null);

export type AssignmentStatus = 'upcoming' | 'active' | 'ended';

export function assignmentStatus(from: Date, to: Date | null, today = new Date()): AssignmentStatus {
  const t = dayStart(today).getTime();
  if (dayStart(from).getTime() > t) return 'upcoming';
  if (to && dayStart(to).getTime() < t) return 'ended';
  return 'active';
}

/** Where-clause for rows that are current or future (used by the project deactivate/delete guards). */
export function liveAssignmentWhere(today = new Date()): Prisma.ProjectAssignmentWhereInput {
  return { OR: [{ effectiveTo: null }, { effectiveTo: { gte: dayStart(today) } }] };
}

export const assignmentInclude = {
  project: { select: { id: true, code: true, name: true, clientName: true, isActive: true } },
  employee: { select: { id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true } },
} satisfies Prisma.ProjectAssignmentInclude;

type AssignmentRow = Prisma.ProjectAssignmentGetPayload<{ include: typeof assignmentInclude }>;

export function serializeAssignment(row: AssignmentRow) {
  return {
    id: row.id,
    projectId: row.projectId,
    projectCode: row.project.code,
    projectName: row.project.name,
    clientName: row.project.clientName,
    projectActive: row.project.isActive,
    employeeId: row.employeeId,
    employeeCode: row.employee.employeeCode,
    oldEmployeeCode: row.employee.oldEmployeeCode,
    employeeName: `${row.employee.firstName} ${row.employee.lastName}`.trim(),
    contributionPercent: Number(row.contributionPercent),
    effectiveFrom: toIsoDate(row.effectiveFrom) as string,
    effectiveTo: toIsoDate(row.effectiveTo),
    batchName: row.batchName,
    remarks: row.remarks,
    status: assignmentStatus(row.effectiveFrom, row.effectiveTo),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export type SerializedAssignment = ReturnType<typeof serializeAssignment>;

export interface AssignmentCheckInput {
  companyId: number;
  employeeId: number;
  projectId: number;
  effectiveFrom: Date;
  effectiveTo: Date | null;
  contributionPercent: number;
  /** When editing, the row being replaced — excluded from the overlap maths. */
  excludeId?: number;
}

/**
 * Throws AssignmentRuleError (with an HTTP status) when the assignment would
 * break a rule; resolves silently when it is allowed.
 */
export async function assertAssignmentAllowed(
  db: Prisma.TransactionClient,
  input: AssignmentCheckInput
): Promise<void> {
  const [project, employee] = await Promise.all([
    db.project.findFirst({
      where: { id: input.projectId, companyId: input.companyId, deletedAt: null },
      select: { id: true, isActive: true, code: true },
    }),
    db.employee.findFirst({
      where: { id: input.employeeId, companyId: input.companyId, deletedAt: null },
      select: { id: true, employeeCode: true },
    }),
  ]);
  if (!project) throw new AssignmentRuleError('Project not found', 404);
  if (!employee) throw new AssignmentRuleError('Employee not found', 404);
  if (!project.isActive) throw new AssignmentRuleError(`Project ${project.code} is inactive`, 400);

  const others = await db.projectAssignment.findMany({
    where: {
      employeeId: input.employeeId,
      ...(input.excludeId ? { id: { not: input.excludeId } } : {}),
    },
    select: {
      id: true,
      projectId: true,
      contributionPercent: true,
      effectiveFrom: true,
      effectiveTo: true,
      project: { select: { code: true } },
    },
  });

  const candidate: PercentPeriod = {
    from: input.effectiveFrom,
    to: input.effectiveTo,
    percent: input.contributionPercent,
  };

  const sameProjectClash = others.find(
    (o) => o.projectId === input.projectId && periodsOverlap(candidate, { from: o.effectiveFrom, to: o.effectiveTo })
  );
  if (sameProjectClash) {
    throw new AssignmentRuleError('Employee is already assigned to this project for an overlapping period', 409);
  }

  const peak = maxCommittedPercent(
    candidate,
    others.map((o) => ({ from: o.effectiveFrom, to: o.effectiveTo, percent: Number(o.contributionPercent) }))
  );
  if (peak > 100) {
    const available = Math.max(0, Math.round((100 - (peak - input.contributionPercent)) * 100) / 100);
    const range = `${toIsoDate(input.effectiveFrom)} → ${toIsoDate(input.effectiveTo) ?? 'open'}`;
    // Name what is already using the capacity so the admin knows where to look.
    const clashes = others
      .filter((o) => periodsOverlap(candidate, { from: o.effectiveFrom, to: o.effectiveTo }))
      .map((o) => `${Number(o.contributionPercent)}% on ${o.project.code} (${toIsoDate(o.effectiveFrom)} → ${toIsoDate(o.effectiveTo) ?? 'open'})`);
    throw new AssignmentRuleError(
      `Total contribution would reach ${peak}% for ${range}; only ${available}% is available. Already assigned: ${clashes.join(', ')}`,
      409
    );
  }
}
