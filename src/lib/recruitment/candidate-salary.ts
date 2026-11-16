/**
 * Applicant draft salary (docs/RECRUITMENT_AUTO_OPENINGS_PLAN_2026-11-13.md, Chart 2).
 *
 * - The draft is the applicant's own copy of the job opening's salary, made the
 *   first time it is needed. Negotiation changes only this copy.
 * - Who may change it, and the stage written to the log:
 *     an interview round whose process level allows salary negotiation → that round;
 *     before the offer is released (HR, final selection)               → "Before offer";
 *     after release, while the offer is Negotiating / Rejected / Expired → "Offer vN";
 *   never while an offer is out (Sent — mark it Negotiating first), and never
 *   once accepted or converted (then only Employee → Salary revision).
 */

import type { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { resolveOwnEmployeeId } from '@/lib/reportingManager';
import { recruitmentRole } from './access';
import { CAN } from './access-rules';
import { loadSalarySetup, toLines } from './salary-setup';
import { costOf, grossOf, type SalaryLine, type SplitRule, type StatutorySetup } from './salary-split';
import { linesJson, type SalaryState } from './salary-api';

/**
 * Who may see / change an applicant's draft salary:
 *   HR and Admin (Recruitment `work`)                 → see and change
 *   the assigned interviewer of `interviewScheduleId` → see and change (the round's own
 *                                                        negotiation rule is checked after this)
 *   View-only role                                    → see only
 *   anyone else                                       → nothing
 */
export async function canAccessCandidateSalary(request: NextRequest, interviewScheduleId?: number | null): Promise<{ read: boolean; write: boolean }> {
  const role = await recruitmentRole(request);
  if (CAN[role].work) return { read: true, write: true };
  if (interviewScheduleId) {
    const userId = Number(request.headers.get('x-user-id')) || 0;
    const own = userId ? await resolveOwnEmployeeId(userId) : null;
    if (own) {
      const schedule = await prisma.interviewSchedule.findUnique({ where: { id: interviewScheduleId }, select: { interviewerId: true } });
      if (schedule?.interviewerId === own) return { read: true, write: true };
    }
  }
  return { read: role === 'viewer', write: false };
}

const componentInclude = { components: { include: { salaryComponent: { select: { code: true, name: true } } } } } as const;

export interface DraftContext {
  candidateId: number;
  companyId: number;
  rules: SplitRule[];
  statutory: StatutorySetup;
  lines: SalaryLine[];
  draftId: number | null;
  jobPostingId: number | null;
  reference: { monthlyGross: number | null; annualCtc: number | null } | null;
  lockedReason: string | null;
  latestOffer: { id: number; status: string; version: number } | null;
}

/** Loads (and on first use creates, from the opening) the applicant's draft. */
export async function loadDraft(candidateId: number, companyId: number, userId?: number | null): Promise<DraftContext | null> {
  const candidate = await prisma.candidate.findFirst({
    where: { id: candidateId, deletedAt: null, OR: [{ companyId }, { companyId: null }] },
    select: {
      id: true,
      jobPostingId: true,
      convertedEmployeeId: true,
      salaryDraft: { include: componentInclude },
      jobPosting: { select: { id: true, monthlyGross: true, annualCtc: true, salaryComponents: { include: { salaryComponent: { select: { code: true, name: true } } } } } },
      offerLetters: { orderBy: { createdAt: 'desc' }, take: 1, select: { id: true, status: true, version: true } },
    },
  });
  if (!candidate) return null;
  const { rules, statutory } = await loadSalarySetup(companyId);

  let draft = candidate.salaryDraft;
  if (!draft && candidate.jobPosting && candidate.jobPosting.salaryComponents.length > 0) {
    // First use: copy the opening's salary.
    const lines = toLines(candidate.jobPosting.salaryComponents, rules);
    const totals = costOf(lines, statutory);
    draft = await prisma.candidateSalaryDraft.create({
      data: {
        candidateId,
        jobPostingId: candidate.jobPosting.id,
        monthlyGross: totals.monthlyGross,
        employerPf: totals.employerPf,
        employerEsi: totals.employerEsi,
        monthlyCtc: totals.monthlyCtc,
        annualCtc: totals.annualCtc,
        components: { create: lines.map((l) => ({ salaryComponentId: l.salaryComponentId, amount: l.amount })) },
      },
      include: componentInclude,
    });
    await prisma.salaryNegotiationLog.create({
      data: {
        candidateId,
        jobPostingId: candidate.jobPosting.id,
        stage: 'Job opening',
        action: 'INITIAL',
        grossAfter: totals.monthlyGross,
        annualCtcAfter: totals.annualCtc,
        afterJson: linesJson(lines),
        remarks: 'Copied from the job opening',
        changedByUserId: userId ?? null,
      },
    });
  }

  const latestOffer = candidate.offerLetters[0] ?? null;
  const lockedReason = draft?.lockedAt || candidate.convertedEmployeeId
    ? 'Locked — converted to employee. Change it through Employee → Salary revision.'
    : latestOffer?.status === 'Accepted' || latestOffer?.status === 'Closed'
      ? `Locked — offer ${latestOffer.status.toLowerCase()}.`
      : null;

  return {
    candidateId,
    companyId,
    rules,
    statutory,
    lines: draft ? toLines(draft.components, rules) : [],
    draftId: draft?.id ?? null,
    jobPostingId: candidate.jobPostingId,
    reference: candidate.jobPosting
      ? {
          monthlyGross: candidate.jobPosting.monthlyGross != null ? Number(candidate.jobPosting.monthlyGross) : null,
          annualCtc: candidate.jobPosting.annualCtc != null ? Number(candidate.jobPosting.annualCtc) : null,
        }
      : null,
    lockedReason,
    latestOffer,
  };
}

export type StageCheck = { allowed: true; stage: string; interviewLevelId: number | null; offerLetterId: number | null } | { allowed: false; reason: string };

/** Whether the draft may change now, and the stage to log. */
export async function negotiationStage(ctx: DraftContext, interviewScheduleId?: number | null): Promise<StageCheck> {
  if (ctx.lockedReason) return { allowed: false, reason: ctx.lockedReason };
  if (interviewScheduleId) {
    const schedule = await prisma.interviewSchedule.findFirst({
      where: { id: interviewScheduleId, candidateId: ctx.candidateId },
      select: { interviewLevelId: true, interviewLevel: { select: { levelName: true } }, candidate: { select: { departmentId: true, designationId: true } } },
    });
    if (!schedule) return { allowed: false, reason: 'That interview round is not this applicant’s.' };
    const level = await prisma.interviewProcessLevel.findFirst({
      where: {
        interviewLevelId: schedule.interviewLevelId,
        salaryNegotiationAllowed: true,
        process: {
          isActive: true,
          deletedAt: null,
          ...(schedule.candidate.departmentId ? { departmentId: schedule.candidate.departmentId } : {}),
          ...(schedule.candidate.designationId ? { designationId: schedule.candidate.designationId } : {}),
        },
      },
      select: { id: true },
    });
    if (!level) return { allowed: false, reason: `Salary negotiation is not allowed in ${schedule.interviewLevel.levelName} — tick it on Masters → Interview Process.` };
    return { allowed: true, stage: schedule.interviewLevel.levelName, interviewLevelId: schedule.interviewLevelId, offerLetterId: null };
  }
  const offer = ctx.latestOffer;
  if (!offer || ['Draft', 'Pending Offer', 'Generated'].includes(offer.status)) {
    return { allowed: true, stage: 'Before offer', interviewLevelId: null, offerLetterId: offer?.id ?? null };
  }
  if (['Negotiating', 'Rejected', 'Expired'].includes(offer.status)) {
    return { allowed: true, stage: `Offer v${offer.version} negotiation`, interviewLevelId: null, offerLetterId: offer.id };
  }
  if (offer.status === 'Sent') return { allowed: false, reason: 'The offer is with the applicant — mark it "Negotiating" on the offer first.' };
  return { allowed: false, reason: `The offer is ${offer.status}.` };
}

export function draftState(ctx: DraftContext, check?: StageCheck | null): SalaryState {
  const lines = ctx.lines;
  return {
    lines,
    totals: lines.length ? costOf(lines, ctx.statutory) : null,
    rules: ctx.rules,
    readOnly: check ? !check.allowed : Boolean(ctx.lockedReason),
    readOnlyReason: check && !check.allowed ? check.reason : ctx.lockedReason,
    reference: ctx.reference,
  };
}

/** Saves new lines to the draft (creating it if needed) and writes one log entry. */
export async function saveDraft(
  ctx: DraftContext,
  next: SalaryLine[],
  log: { stage: string; action: string; salaryComponentId: number | null; interviewLevelId: number | null; offerLetterId: number | null; remarks: string | null; userId: number | null }
) {
  const before = ctx.lines.length ? costOf(ctx.lines, ctx.statutory) : null;
  const after = costOf(next, ctx.statutory);
  const data = {
    monthlyGross: grossOf(next),
    employerPf: after.employerPf,
    employerEsi: after.employerEsi,
    monthlyCtc: after.monthlyCtc,
    annualCtc: after.annualCtc,
  };
  await prisma.$transaction(async (tx) => {
    const draft = ctx.draftId
      ? await tx.candidateSalaryDraft.update({ where: { id: ctx.draftId }, data })
      : await tx.candidateSalaryDraft.create({ data: { candidateId: ctx.candidateId, jobPostingId: ctx.jobPostingId, ...data } });
    await tx.candidateSalaryDraftComponent.deleteMany({ where: { draftId: draft.id } });
    await tx.candidateSalaryDraftComponent.createMany({ data: next.map((l) => ({ draftId: draft.id, salaryComponentId: l.salaryComponentId, amount: l.amount })) });
    await tx.salaryNegotiationLog.create({
      data: {
        candidateId: ctx.candidateId,
        jobPostingId: ctx.jobPostingId,
        stage: log.stage,
        interviewLevelId: log.interviewLevelId,
        offerLetterId: log.offerLetterId,
        action: log.action,
        salaryComponentId: log.salaryComponentId,
        grossBefore: before?.monthlyGross ?? null,
        grossAfter: after.monthlyGross,
        annualCtcBefore: before?.annualCtc ?? null,
        annualCtcAfter: after.annualCtc,
        beforeJson: ctx.lines.length ? linesJson(ctx.lines) : null,
        afterJson: linesJson(next),
        remarks: log.remarks,
        changedByUserId: log.userId,
      },
    });
  });
  ctx.lines = next;
}

/** "2026-27" for a date in the April–March financial year. */
const financialYearOf = (d: Date) => {
  const y = d.getUTCMonth() >= 3 ? d.getUTCFullYear() : d.getUTCFullYear() - 1;
  return `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
};

/** Before Convert to Employee: the opening's count may not be passed. Null = fine, else the message. */
export async function openingFullMessage(candidateId: number): Promise<string | null> {
  const cand = await prisma.candidate.findUnique({ where: { id: candidateId }, select: { jobPostingId: true } });
  if (!cand?.jobPostingId) return null;
  const posting = await prisma.jobPosting.findUnique({ where: { id: cand.jobPostingId }, select: { vacancies: true, jobCode: true } });
  if (!posting) return null;
  const joined = await prisma.candidate.count({ where: { jobPostingId: cand.jobPostingId, id: { not: candidateId }, convertedEmployeeId: { not: null } } });
  return joined >= posting.vacancies
    ? `Opening ${posting.jobCode ?? ''} is for ${posting.vacancies} and ${joined} ${joined === 1 ? 'has' : 'have'} already joined. Raise the opening's count (or the sub-department headcount) first.`
    : null;
}

/**
 * After Convert to Employee (docs plan, Batch 7): the accepted draft becomes the
 * employee's first salary revision (Employee → Salary Details), effective the
 * joining date; the draft is locked; the negotiation log follows the employee;
 * the opening closes itself as Filled once its count is reached.
 * Never throws — the employee already exists.
 */
export async function afterConversion(candidateId: number, employeeId: number, joinDate: Date, userId: number | null) {
  try {
    const draft = await prisma.candidateSalaryDraft.findUnique({ where: { candidateId }, include: { components: true } });
    if (draft && !draft.lockedAt && draft.components.length) {
      const hasRevision = await prisma.employeeSalaryRevision.count({ where: { employeeId } });
      await prisma.$transaction(async (tx) => {
        if (!hasRevision) {
          await tx.employeeSalaryRevision.create({
            data: {
              employeeId,
              financialYear: financialYearOf(joinDate),
              grossSalary: draft.monthlyGross,
              lastUpdatedByUserId: userId,
              effectiveFrom: joinDate,
              components: { create: draft.components.map((c) => ({ salaryComponentId: c.salaryComponentId, amount: c.amount })) },
            },
          });
        }
        await tx.candidateSalaryDraft.update({ where: { id: draft.id }, data: { lockedAt: new Date(), employeeId } });
        await tx.salaryNegotiationLog.updateMany({ where: { candidateId }, data: { employeeId } });
      });
    }
    const cand = await prisma.candidate.findUnique({ where: { id: candidateId }, select: { jobPostingId: true } });
    if (cand?.jobPostingId) {
      const posting = await prisma.jobPosting.findUnique({ where: { id: cand.jobPostingId }, select: { vacancies: true, status: true } });
      const joined = await prisma.candidate.count({ where: { jobPostingId: cand.jobPostingId, convertedEmployeeId: { not: null } } });
      if (posting && joined >= posting.vacancies && !['Filled', 'Cancelled', 'Closed'].includes(posting.status)) {
        await prisma.jobPosting.update({ where: { id: cand.jobPostingId }, data: { status: 'Filled' } });
      }
    }
  } catch (err) {
    console.error('[recruitment] after conversion', candidateId, err);
  }
}

/** Negotiation history, oldest first, with who changed it. */
export async function negotiationLog(where: { candidateId: number } | { employeeId: number }) {
  const rows = await prisma.salaryNegotiationLog.findMany({ where, orderBy: { createdAt: 'asc' } });
  const userIds = [...new Set(rows.map((r) => r.changedByUserId).filter((x): x is number => x != null))];
  const users = userIds.length
    ? await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } })
    : [];
  const nameOf = new Map(users.map((u) => [u.id, u.employee ? `${u.employee.firstName} ${u.employee.lastName}`.trim() : u.email]));
  return rows.map((r) => ({
    id: r.id,
    createdAt: r.createdAt,
    stage: r.stage,
    action: r.action,
    grossBefore: r.grossBefore != null ? Number(r.grossBefore) : null,
    grossAfter: Number(r.grossAfter),
    annualCtcBefore: r.annualCtcBefore != null ? Number(r.annualCtcBefore) : null,
    annualCtcAfter: Number(r.annualCtcAfter),
    before: r.beforeJson ? (JSON.parse(r.beforeJson) as { name: string; amount: number }[]) : [],
    after: JSON.parse(r.afterJson) as { name: string; amount: number }[],
    remarks: r.remarks,
    changedBy: r.changedByUserId ? nameOf.get(r.changedByUserId) ?? null : null,
  }));
}
