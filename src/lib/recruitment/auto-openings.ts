/**
 * Automatic job openings (docs/RECRUITMENT_AUTO_OPENINGS_PLAN_2026-11-13.md,
 * Charts 1 and 5). Every opening this creates is a Draft — HR selects the JD,
 * sets the monthly gross and publishes it.
 *
 *   syncAutoOpenings      — after anything that changes a sub-department's
 *                           vacancy: raise or create a draft for the gap, or
 *                           lower / cancel unpublished drafts when there are
 *                           more places in hiring than room.
 *   onEmployeeLeft        — exit form saved or employee deactivated: a
 *                           Replacement draft for that person, then sync.
 *   onEmployeeReturned    — resignation withdrawn / employee reactivated:
 *                           Chart 5 rules for that person's replacement opening.
 *
 * Callers run these after their own write has committed and must not fail
 * their request if this throws — log and carry on (the daily check repairs).
 */

import { prisma } from '@/lib/prisma';
import { allocateJobCode } from './requisition-sequence';
import { getVacancy, LIVE_OPENING_STATUSES } from './vacancy';

export interface SyncResult {
  created: number[];
  raised: number[];
  lowered: number[];
  cancelled: number[];
}

const emptyResult = (): SyncResult => ({ created: [], raised: [], lowered: [], cancelled: [] });

/** The one Active JD to preselect, if exactly one matches. */
async function soleActiveJd(subDepartmentId: number, designationId: number | null) {
  const jds = await prisma.jobDescription.findMany({
    where: {
      deletedAt: null,
      status: 'Active',
      ...(designationId ? { designationId } : { subDepartmentId }),
    },
    select: { id: true, title: true, designationId: true, subDepartmentId: true },
    take: 5,
  });
  // A JD naming this sub-department wins over one that names none.
  const own = jds.filter((j) => j.subDepartmentId === subDepartmentId);
  const pool = own.length ? own : jds.filter((j) => j.subDepartmentId == null);
  return pool.length === 1 ? pool[0] : null;
}

async function createDraft(opts: {
  companyId: number;
  subDepartmentId: number;
  vacancies: number;
  source: 'Auto' | 'Replacement';
  designationId?: number | null;
  replacementForEmployeeId?: number | null;
  userId?: number | null;
}) {
  const sub = await prisma.subDepartment.findUnique({ where: { id: opts.subDepartmentId }, select: { name: true, departmentId: true } });
  if (!sub) return null;
  const jd = await soleActiveJd(opts.subDepartmentId, opts.designationId ?? null);
  const jobCode = await allocateJobCode();
  const created = await prisma.jobPosting.create({
    data: {
      title: jd?.title ?? `${sub.name} — ${opts.source === 'Replacement' ? 'replacement' : 'new'} opening`,
      departmentId: sub.departmentId,
      subDepartmentId: opts.subDepartmentId,
      designationId: jd?.designationId ?? opts.designationId ?? null,
      jdId: jd?.id ?? null,
      vacancies: opts.vacancies,
      status: 'Draft',
      source: opts.source,
      replacementForEmployeeId: opts.replacementForEmployeeId ?? null,
      companyId: opts.companyId,
      createdByUserId: opts.userId ?? null,
      jobCode,
    },
    select: { id: true },
  });
  return created.id;
}

export async function syncAutoOpenings(
  subDepartmentId: number,
  ctx: { companyId: number; userId?: number | null; replacementFor?: { employeeId: number; designationId: number | null } | null }
): Promise<SyncResult> {
  const result = emptyResult();
  const v = await getVacancy(subDepartmentId, ctx.companyId);
  if (!v || v.sanctioned == null) return result;

  if (v.vacant > 0) {
    let remaining = v.vacant;
    if (ctx.replacementFor) {
      const existing = await prisma.jobPosting.findFirst({
        where: { replacementForEmployeeId: ctx.replacementFor.employeeId, deletedAt: null, status: { in: LIVE_OPENING_STATUSES } },
        select: { id: true },
      });
      if (!existing) {
        const id = await createDraft({
          companyId: ctx.companyId,
          subDepartmentId,
          vacancies: 1,
          source: 'Replacement',
          designationId: ctx.replacementFor.designationId,
          replacementForEmployeeId: ctx.replacementFor.employeeId,
          userId: ctx.userId,
        });
        if (id) {
          result.created.push(id);
          remaining -= 1;
        }
      }
    }
    if (remaining > 0) {
      const draft = await prisma.jobPosting.findFirst({
        where: { subDepartmentId, companyId: ctx.companyId, source: 'Auto', status: 'Draft', deletedAt: null },
        orderBy: { id: 'asc' },
        select: { id: true },
      });
      if (draft) {
        await prisma.jobPosting.update({ where: { id: draft.id }, data: { vacancies: { increment: remaining } } });
        result.raised.push(draft.id);
      } else {
        const id = await createDraft({ companyId: ctx.companyId, subDepartmentId, vacancies: remaining, source: 'Auto', userId: ctx.userId });
        if (id) result.created.push(id);
      }
    }
    return result;
  }

  // More places in hiring than room: give back unpublished drafts, Auto first.
  let overshoot = v.inHiring - Math.max(0, v.sanctioned - v.active);
  if (overshoot <= 0) return result;
  const drafts = await prisma.jobPosting.findMany({
    where: { subDepartmentId, status: 'Draft', source: { in: ['Auto', 'Replacement'] }, deletedAt: null },
    orderBy: [{ source: 'asc' }, { id: 'desc' }], // 'Auto' sorts before 'Replacement'
    select: { id: true, vacancies: true },
  });
  for (const d of drafts) {
    if (overshoot <= 0) break;
    const cut = Math.min(overshoot, d.vacancies);
    overshoot -= cut;
    if (cut >= d.vacancies) {
      await prisma.jobPosting.update({ where: { id: d.id }, data: { status: 'Cancelled' } });
      result.cancelled.push(d.id);
    } else {
      await prisma.jobPosting.update({ where: { id: d.id }, data: { vacancies: d.vacancies - cut } });
      result.lowered.push(d.id);
    }
  }
  return result;
}

/**
 * Planned sub-departments nobody works in yet (sanctioned headcount set, no
 * active employees, no live openings). Sub-departments are global, so the
 * company is taken from its department: every company with active employees
 * there. A department nobody works in either falls back to the one company
 * with active employees — skipped when there are several, as there is no way
 * to tell whose plan it is.
 */
export async function emptySubDepartmentPairs(seen: Set<number>, only?: { in: number[] }): Promise<string[]> {
  const empty = (
    await prisma.subDepartment.findMany({
      where: { deletedAt: null, isActive: true, NOT: { sanctionedHeadcount: null }, ...(only ? { id: only } : {}) },
      select: { id: true, departmentId: true },
    })
  ).filter((s) => !seen.has(s.id));
  if (empty.length === 0) return [];

  const [deptJobs, companies] = await Promise.all([
    prisma.jobInfo.findMany({
      where: { effectiveTo: null, departmentId: { in: [...new Set(empty.map((s) => s.departmentId))] }, employee: { isActive: true, deletedAt: null } },
      select: { departmentId: true, employee: { select: { companyId: true } } },
    }),
    prisma.employee.groupBy({ by: ['companyId'], where: { isActive: true, deletedAt: null }, _count: { _all: true } }),
  ]);
  return pairsForEmptySubDepartments(
    empty,
    deptJobs.map((j) => ({ departmentId: j.departmentId, companyId: j.employee.companyId })),
    companies.map((c) => c.companyId)
  );
}

/** Pure part of emptySubDepartmentPairs — "companyId:subDepartmentId" keys. */
export function pairsForEmptySubDepartments(
  empty: { id: number; departmentId: number }[],
  deptJobs: { departmentId: number; companyId: number }[],
  companiesWithEmployees: number[]
): string[] {
  const byDept = new Map<number, Set<number>>();
  for (const j of deptJobs) {
    if (!byDept.has(j.departmentId)) byDept.set(j.departmentId, new Set());
    byDept.get(j.departmentId)!.add(j.companyId);
  }
  const sole = companiesWithEmployees.length === 1 ? companiesWithEmployees[0] : null;
  const out: string[] = [];
  for (const s of empty) {
    const owners = byDept.get(s.departmentId);
    if (owners?.size) for (const c of owners) out.push(`${c}:${s.id}`);
    else if (sole != null) out.push(`${sole}:${s.id}`);
  }
  return out;
}

/**
 * Daily check: re-sync every (company, sub-department) pair that has active
 * employees or live openings there — catches anything a trigger missed.
 * Sub-departments are global, so a pair is only checked where that company
 * actually works in the sub-department — or, for a planned sub-department
 * nobody works in yet, in its department (emptySubDepartmentPairs).
 */
export async function runAutoOpeningsCheck(
  opts: { subDepartmentIds?: number[] } = {}
): Promise<{ checked: number; created: number; raised: number; lowered: number; cancelled: number }> {
  const only = opts.subDepartmentIds ? { in: opts.subDepartmentIds } : undefined;
  const [jobs, openings] = await Promise.all([
    prisma.jobInfo.findMany({
      where: {
        effectiveTo: null,
        NOT: { subDepartmentId: null },
        ...(only ? { subDepartmentId: only } : {}),
        employee: { isActive: true, deletedAt: null },
        subDepartment: { deletedAt: null, NOT: { sanctionedHeadcount: null } },
      },
      select: { subDepartmentId: true, employee: { select: { companyId: true } } },
    }),
    prisma.jobPosting.findMany({
      where: {
        deletedAt: null,
        NOT: [{ subDepartmentId: null }, { companyId: null }],
        ...(only ? { subDepartmentId: only } : {}),
        status: { in: LIVE_OPENING_STATUSES },
      },
      select: { subDepartmentId: true, companyId: true },
    }),
  ]);
  const pairs = new Set<string>();
  for (const j of jobs) pairs.add(`${j.employee.companyId}:${j.subDepartmentId}`);
  for (const o of openings) pairs.add(`${o.companyId}:${o.subDepartmentId}`);
  for (const key of await emptySubDepartmentPairs(new Set([...pairs].map((k) => Number(k.split(':')[1]))), only)) pairs.add(key);
  const total = { checked: 0, created: 0, raised: 0, lowered: 0, cancelled: 0 };
  for (const key of pairs) {
    const [companyId, subDepartmentId] = key.split(':').map(Number);
    const r = await syncAutoOpenings(subDepartmentId, { companyId });
    total.checked += 1;
    total.created += r.created.length;
    total.raised += r.raised.length;
    total.lowered += r.lowered.length;
    total.cancelled += r.cancelled.length;
  }
  return total;
}

/** Exit form saved or employee deactivated directly. */
export async function onEmployeeLeft(employeeId: number, userId?: number | null): Promise<SyncResult> {
  const emp = await prisma.employee.findUnique({
    where: { id: employeeId },
    select: {
      companyId: true,
      jobInfos: { where: { effectiveTo: null }, select: { subDepartmentId: true, designationId: true }, take: 1 },
    },
  });
  const job = emp?.jobInfos[0];
  if (!emp || !job?.subDepartmentId) return emptyResult();
  return syncAutoOpenings(job.subDepartmentId, {
    companyId: emp.companyId,
    userId,
    replacementFor: { employeeId, designationId: job.designationId },
  });
}

export type ReturnOutcome = { jobPostingId: number; jobCode: string | null; outcome: 'cancelled' | 'lowered' | 'on_hold' | 'on_hold_offer_out' };

/** Resignation withdrawn / employee reactivated — Chart 5. */
export async function onEmployeeReturned(employeeId: number, userId?: number | null): Promise<ReturnOutcome[]> {
  const openings = await prisma.jobPosting.findMany({
    where: { replacementForEmployeeId: employeeId, deletedAt: null, status: { in: LIVE_OPENING_STATUSES } },
    select: {
      id: true,
      jobCode: true,
      status: true,
      vacancies: true,
      subDepartmentId: true,
      companyId: true,
      candidates: {
        where: { deletedAt: null, isActive: true },
        select: { id: true, convertedEmployeeId: true, offerLetters: { where: { status: { in: ['Generated', 'Sent', 'Accepted'] } }, select: { id: true } } },
      },
    },
  });
  const out: ReturnOutcome[] = [];
  for (const o of openings) {
    const offerOut = o.candidates.some((c) => c.convertedEmployeeId != null || c.offerLetters.length > 0);
    if (o.status === 'Draft' && o.vacancies > 1) {
      await prisma.jobPosting.update({ where: { id: o.id }, data: { vacancies: o.vacancies - 1 } });
      out.push({ jobPostingId: o.id, jobCode: o.jobCode, outcome: 'lowered' });
    } else if (o.status === 'Draft' || o.candidates.length === 0) {
      await prisma.jobPosting.update({ where: { id: o.id }, data: { status: 'Cancelled' } });
      out.push({ jobPostingId: o.id, jobCode: o.jobCode, outcome: 'cancelled' });
    } else {
      await prisma.jobPosting.update({ where: { id: o.id }, data: { status: 'OnHold' } });
      out.push({ jobPostingId: o.id, jobCode: o.jobCode, outcome: offerOut ? 'on_hold_offer_out' : 'on_hold' });
    }
  }
  // The returning employee is active again — give back any Auto draft the gap had opened.
  const job = await prisma.jobInfo.findFirst({ where: { employeeId, effectiveTo: null }, select: { subDepartmentId: true, employee: { select: { companyId: true } } } });
  if (job?.subDepartmentId) await syncAutoOpenings(job.subDepartmentId, { companyId: job.employee.companyId, userId });
  return out;
}
