/**
 * Edit / delete for Salary Details revisions (Employee profile > Salary
 * Details), plus the CTC row that goes with each revision.
 *
 * Rules:
 *  - Date chain stays continuous. Moving a revision's Effective From moves
 *    the previous revision's Effective To with it. Deleting a revision hands
 *    its period to the previous one (deleting the current revision makes the
 *    previous one current again).
 *  - Paid months are locked. `lockedThrough` is the last calendar day of
 *    the latest payroll month for this employee whose run is LOCKED or POSTED.
 *    A revision that starts on/before that day can't be edited or deleted,
 *    and an edit can't move a start date onto/before it.
 *  - A revision created by an approved Salary Revision request can't be
 *    deleted here (the request still points at it).
 *  - The CTC row "paired" with a revision is the CTC row starting on the same
 *    calendar day; for the current revision it falls back to the current CTC
 *    row. CTC rows without a pair are never invented or touched.
 *  - Every edit/delete writes one EmployeeActivity row with old and new
 *    values and the reason typed by HR.
 */

import type { Prisma } from '@prisma/client';
import { logActivity } from '@/lib/activity-log';

type Tx = Prisma.TransactionClient;

export class SalaryEditError extends Error {
  constructor(message: string, public status = 409) {
    super(message);
  }
}

export interface CtcInput {
  basic: number;
  monthlyCtc: number;
  annualCtc: number;
  employerPf: number;
  employerEsi: number;
  components: { salaryComponentId: number; amount: number }[];
}

const DAY = (d: Date) => d.toISOString().slice(0, 10);

/** Last calendar day of the latest LOCKED/POSTED payroll month for this employee, or null. */
export async function lockedThroughFor(db: Tx, employeeId: number): Promise<Date | null> {
  const line = await db.payrollLine.findFirst({
    where: { employeeId, payrollRun: { status: { in: ['LOCKED', 'POSTED'] } } },
    orderBy: [{ payrollRun: { year: 'desc' } }, { payrollRun: { month: 'desc' } }],
    select: { payrollRun: { select: { year: true, month: true } } },
  });
  if (!line) return null;
  const { year, month } = line.payrollRun;
  return new Date(Date.UTC(year, month, 0)); // day 0 of next month = last day of this month
}

function isLocked(effectiveFrom: Date, lockedThrough: Date | null) {
  return lockedThrough !== null && DAY(effectiveFrom) <= DAY(lockedThrough);
}

async function chain(tx: Tx, employeeId: number, revisionId: number) {
  const all = await tx.employeeSalaryRevision.findMany({
    where: { employeeId },
    orderBy: { effectiveFrom: 'asc' },
    include: { components: { include: { salaryComponent: { select: { name: true } } } }, appliedFromRequest: { select: { id: true } } },
  });
  const idx = all.findIndex((r) => r.id === revisionId);
  if (idx < 0) throw new SalaryEditError('Salary revision not found', 404);
  return { rev: all[idx], prev: idx > 0 ? all[idx - 1] : null, next: idx < all.length - 1 ? all[idx + 1] : null };
}

async function pairedCtc(tx: Tx, employeeId: number, effectiveFrom: Date, isCurrent: boolean) {
  const rows = await tx.employeeCtc.findMany({ where: { employeeId }, orderBy: { effectiveFrom: 'asc' } });
  const sameDay = rows.find((c) => DAY(c.effectiveFrom) === DAY(effectiveFrom));
  if (sameDay) return { ctc: sameDay, rows };
  if (isCurrent) {
    const current = rows.find((c) => c.effectiveTo === null) ?? null;
    return { ctc: current, rows };
  }
  return { ctc: null, rows };
}

async function replaceCtcValues(tx: Tx, ctcId: number, ctc: CtcInput) {
  await tx.employeeCtc.update({
    where: { id: ctcId },
    data: { basic: ctc.basic, monthlyCtc: ctc.monthlyCtc, annualCtc: ctc.annualCtc, employerPf: ctc.employerPf, employerEsi: ctc.employerEsi },
  });
  await tx.employeeCtcComponent.deleteMany({ where: { employeeCtcId: ctcId } });
  if (ctc.components.length > 0) {
    await tx.employeeCtcComponent.createMany({
      data: ctc.components.map((c) => ({ employeeCtcId: ctcId, salaryComponentId: c.salaryComponentId, amount: c.amount })),
    });
  }
}

/**
 * Write the CTC figures for a revision that was just created or edited.
 * Paired CTC row → updated in place. Current revision with no same-day CTC
 * row → the current CTC row is closed and a new one opened on the revision's
 * date (or, if the current CTC row already starts on/after that date, it is
 * updated in place). Historical revision with no pair → left alone.
 */
export async function writeCtcForRevision(tx: Tx, employeeId: number, effectiveFrom: Date, isCurrent: boolean, ctc: CtcInput) {
  const rows = await tx.employeeCtc.findMany({ where: { employeeId }, orderBy: { effectiveFrom: 'asc' } });
  const sameDay = rows.find((c) => DAY(c.effectiveFrom) === DAY(effectiveFrom));
  if (sameDay) {
    await replaceCtcValues(tx, sameDay.id, ctc);
    return sameDay.id;
  }
  if (!isCurrent) return null;
  const current = rows.find((c) => c.effectiveTo === null);
  if (current && current.effectiveFrom >= effectiveFrom) {
    await replaceCtcValues(tx, current.id, ctc);
    return current.id;
  }
  if (current) await tx.employeeCtc.update({ where: { id: current.id }, data: { effectiveTo: effectiveFrom } });
  const created = await tx.employeeCtc.create({
    data: { employeeId, effectiveFrom, basic: ctc.basic, monthlyCtc: ctc.monthlyCtc, annualCtc: ctc.annualCtc, employerPf: ctc.employerPf, employerEsi: ctc.employerEsi },
  });
  if (ctc.components.length > 0) {
    await tx.employeeCtcComponent.createMany({
      data: ctc.components.map((c) => ({ employeeCtcId: created.id, salaryComponentId: c.salaryComponentId, amount: c.amount })),
    });
  }
  return created.id;
}

/** Move a dated row (salary or CTC) and its previous row's end date, in an order the no-overlap trigger accepts. */
async function moveStart(
  update: (id: number, data: { effectiveFrom?: Date; effectiveTo?: Date | null }) => Promise<unknown>,
  row: { id: number; effectiveFrom: Date },
  prev: { id: number } | null,
  newFrom: Date
) {
  if (newFrom > row.effectiveFrom) {
    await update(row.id, { effectiveFrom: newFrom });
    if (prev) await update(prev.id, { effectiveTo: newFrom });
  } else {
    if (prev) await update(prev.id, { effectiveTo: newFrom });
    await update(row.id, { effectiveFrom: newFrom });
  }
}

function snapshot(
  rev: { effectiveFrom: Date; effectiveTo: Date | null; grossSalary: unknown; netSalary: unknown; financialYear: string | null; components: { amount: unknown; salaryComponent: { name: string } }[] },
  ctc: { monthlyCtc: unknown; annualCtc: unknown } | null
) {
  return {
    effectiveFrom: DAY(rev.effectiveFrom),
    effectiveTo: rev.effectiveTo ? DAY(rev.effectiveTo) : null,
    financialYear: rev.financialYear,
    grossSalary: Number(rev.grossSalary),
    netSalary: rev.netSalary == null ? null : Number(rev.netSalary),
    ...(ctc ? { monthlyCtc: Number(ctc.monthlyCtc), annualCtc: Number(ctc.annualCtc) } : {}),
    components: Object.fromEntries(rev.components.map((c) => [c.salaryComponent.name, Number(c.amount)])),
  };
}

export interface EditRevisionInput {
  employeeId: number;
  revisionId: number;
  effectiveFrom: Date;
  financialYear?: string | null;
  grossSalary: number;
  netSalary?: number | null;
  components: { salaryComponentId: number; amount: number }[];
  ctc?: CtcInput | null;
  reason: string;
  performedByUserId: number | null;
}

export async function editSalaryRevision(tx: Tx, input: EditRevisionInput) {
  const { employeeId, revisionId, effectiveFrom: newFrom, reason, performedByUserId } = input;
  const { rev, prev, next } = await chain(tx, employeeId, revisionId);
  const lockedThrough = await lockedThroughFor(tx, employeeId);

  if (isLocked(rev.effectiveFrom, lockedThrough)) {
    throw new SalaryEditError(`This revision was used in a paid payroll month (locked through ${DAY(lockedThrough!)}), so it can't be edited.`);
  }
  if (isLocked(newFrom, lockedThrough)) {
    throw new SalaryEditError(`Effective From must be after ${DAY(lockedThrough!)} — payroll is already paid up to that date.`);
  }
  if (prev && newFrom <= prev.effectiveFrom) {
    throw new SalaryEditError(`Effective From must be after the previous revision's start (${DAY(prev.effectiveFrom)}).`);
  }
  if (next && newFrom >= next.effectiveFrom) {
    throw new SalaryEditError(`Effective From must be before the next revision's start (${DAY(next.effectiveFrom)}).`);
  }

  const isCurrent = rev.effectiveTo === null;
  const { ctc: oldCtc, rows: ctcRows } = await pairedCtc(tx, employeeId, rev.effectiveFrom, isCurrent);
  const before = snapshot(rev, oldCtc);

  // 1. Salary date chain.
  if (DAY(newFrom) !== DAY(rev.effectiveFrom)) {
    await moveStart((id, data) => tx.employeeSalaryRevision.update({ where: { id }, data }), rev, prev, newFrom);
  }

  // 2. Amounts + components.
  await tx.employeeSalaryRevision.update({
    where: { id: rev.id },
    data: {
      financialYear: input.financialYear ?? null,
      grossSalary: input.grossSalary,
      netSalary: input.netSalary ?? null,
      lastUpdatedByUserId: performedByUserId,
    },
  });
  await tx.employeeSalaryComponent.deleteMany({ where: { salaryRevisionId: rev.id } });
  if (input.components.length > 0) {
    await tx.employeeSalaryComponent.createMany({
      data: input.components.map((c) => ({ salaryRevisionId: rev.id, salaryComponentId: c.salaryComponentId, amount: c.amount })),
    });
  }

  // 3. CTC: move the same-day CTC row with the revision (only when that is
  // possible without crossing the previous CTC row), then write the figures.
  if (oldCtc && DAY(oldCtc.effectiveFrom) === DAY(rev.effectiveFrom) && DAY(newFrom) !== DAY(rev.effectiveFrom)) {
    const i = ctcRows.findIndex((c) => c.id === oldCtc.id);
    const prevCtc = i > 0 ? ctcRows[i - 1] : null;
    const nextCtc = i < ctcRows.length - 1 ? ctcRows[i + 1] : null;
    if ((!prevCtc || newFrom > prevCtc.effectiveFrom) && (!nextCtc || newFrom < nextCtc.effectiveFrom)) {
      await moveStart((id, data) => tx.employeeCtc.update({ where: { id }, data }), oldCtc, prevCtc, newFrom);
    }
  }
  if (input.ctc) await writeCtcForRevision(tx, employeeId, newFrom, isCurrent, input.ctc);

  const after = await chain(tx, employeeId, revisionId);
  const { ctc: newCtc } = await pairedCtc(tx, employeeId, after.rev.effectiveFrom, isCurrent);
  const afterSnap = snapshot(after.rev, newCtc);

  await logActivity(tx, {
    employeeId,
    activityType: before.effectiveFrom !== afterSnap.effectiveFrom ? 'salary_effective_date_changed' : 'salary_revision_edited',
    module: 'salary',
    performedByUserId,
    oldValue: before,
    newValue: afterSnap,
    remarks: reason.slice(0, 500),
    relatedRecordId: rev.id,
  });
  return after.rev;
}

export async function deleteSalaryRevision(tx: Tx, input: { employeeId: number; revisionId: number; reason: string; performedByUserId: number | null }) {
  const { employeeId, revisionId, reason, performedByUserId } = input;
  const { rev, prev } = await chain(tx, employeeId, revisionId);
  const lockedThrough = await lockedThroughFor(tx, employeeId);

  if (isLocked(rev.effectiveFrom, lockedThrough)) {
    throw new SalaryEditError(`This revision was used in a paid payroll month (locked through ${DAY(lockedThrough!)}), so it can't be deleted.`);
  }
  if (rev.appliedFromRequest) {
    throw new SalaryEditError(`This revision came from Salary Revision request #${rev.appliedFromRequest.id}, so it can't be deleted here. Add a new revision instead.`);
  }

  const isCurrent = rev.effectiveTo === null;
  const { ctc, rows: ctcRows } = await pairedCtc(tx, employeeId, rev.effectiveFrom, isCurrent);
  // For the current revision, the current CTC row belongs to it only if it
  // started on/after the revision did — otherwise it covers earlier pay too.
  const ownsCtc = ctc !== null && (DAY(ctc.effectiveFrom) === DAY(rev.effectiveFrom) || (isCurrent && ctc.effectiveFrom >= rev.effectiveFrom));
  const before = snapshot(rev, ownsCtc ? ctc : null);

  await tx.employeeSalaryComponent.deleteMany({ where: { salaryRevisionId: rev.id } });
  await tx.employeeSalaryRevision.delete({ where: { id: rev.id } });
  if (prev) await tx.employeeSalaryRevision.update({ where: { id: prev.id }, data: { effectiveTo: rev.effectiveTo } });

  if (ownsCtc && ctc) {
    const i = ctcRows.findIndex((c) => c.id === ctc.id);
    const prevCtc = i > 0 ? ctcRows[i - 1] : null;
    await tx.employeeCtcComponent.deleteMany({ where: { employeeCtcId: ctc.id } });
    await tx.employeeCtc.delete({ where: { id: ctc.id } });
    if (prevCtc) await tx.employeeCtc.update({ where: { id: prevCtc.id }, data: { effectiveTo: ctc.effectiveTo } });
  }

  await logActivity(tx, {
    employeeId,
    activityType: 'salary_revision_deleted',
    module: 'salary',
    performedByUserId,
    oldValue: before,
    newValue: prev ? { previousRevisionNowRunsUntil: rev.effectiveTo ? DAY(rev.effectiveTo) : 'current' } : null,
    remarks: reason.slice(0, 500),
    relatedRecordId: rev.id,
  });
}
