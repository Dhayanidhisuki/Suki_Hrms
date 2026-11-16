/**
 * Sanctioned headcount changes and the Headcount Extension flow
 * (docs/RECRUITMENT_AUTO_OPENINGS_PLAN_2026-11-13.md, Chart 4).
 *
 * - Every change to a sub-department's sanctioned headcount is logged
 *   (HeadcountChangeLog) and the department's figure is rolled up to the sum
 *   of its sub-departments (logged too).
 * - RECRUIT_HEADCOUNT on Masters > Approval Chain decides whether raising the
 *   headcount above the vacancy needs approval: Connected with at least one
 *   approver → the request waits for the chain; Blocked or no approvers → it
 *   applies at once.
 */

import type { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { canActOnStage, decideChainApproval, decideChainReject, loadChain, pendingStatusFor } from '@/lib/approvalChainEngine';
import { hrPermissionFor } from '@/lib/approvalFlows';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { recruitmentRole } from './access';
import { CAN } from './access-rules';
import { syncAutoOpenings } from './auto-openings';
import { getVacancy } from './vacancy';

export const HEADCOUNT_FLOW = 'RECRUIT_HEADCOUNT';

type HistoryEntry = { stage: number | null; action: string; userId: number | null; at: string; remarks?: string | null };
const appendHistory = (raw: string | null, entry: HistoryEntry) => JSON.stringify([...(raw ? (JSON.parse(raw) as HistoryEntry[]) : []), entry]);

/**
 * Who may see headcount extension requests / reach the decide endpoint: HR and Admin
 * (Recruitment `work`), anyone holding the flow's HR permission, or anyone named as an
 * approver (role / specific user) on the RECRUIT_HEADCOUNT chain. Whether they may decide
 * a particular request at its current stage is still checked by decideExtension().
 */
export async function canAccessHeadcountRequests(request: NextRequest, companyId: number): Promise<boolean> {
  if (CAN[await recruitmentRole(request)].work) return true;
  if ((await checkSpecificPermission(request, hrPermissionFor(HEADCOUNT_FLOW) ?? 'platform.workflow.act')) === null) return true;
  const userId = Number(request.headers.get('x-user-id')) || 0;
  const roleId = Number(request.headers.get('x-role-id')) || 0;
  const chain = await loadChain(companyId, HEADCOUNT_FLOW);
  return chain.some(
    (s) => (s.approverType === 'SPECIFIC_USER' && userId && s.approverUserId === userId) || (s.approverType === 'ROLE' && roleId && s.approverRoleId === roleId)
  );
}

/** Whether a headcount extension must be approved for this company right now. */
export async function headcountApprovalRequired(companyId: number): Promise<boolean> {
  const setting = await prisma.approvalFlowSetting.findUnique({
    where: { companyId_module: { companyId, module: HEADCOUNT_FLOW } },
    select: { status: true },
  });
  if (setting?.status === 'HOLD') return false;
  return (await loadChain(companyId, HEADCOUNT_FLOW)).length > 0;
}

/** Department sanctioned headcount = sum of its sub-departments (when any sub-department has one). */
export async function rollUpDepartment(departmentId: number, ctx: { companyId?: number | null; userId?: number | null; requestId?: number | null }) {
  const [dept, subs] = await Promise.all([
    prisma.department.findUnique({ where: { id: departmentId }, select: { sanctionedHeadcount: true } }),
    prisma.subDepartment.findMany({ where: { departmentId, deletedAt: null, NOT: { sanctionedHeadcount: null } }, select: { sanctionedHeadcount: true } }),
  ]);
  if (!dept || subs.length === 0) return;
  const sum = subs.reduce((s, x) => s + (x.sanctionedHeadcount ?? 0), 0);
  if (dept.sanctionedHeadcount === sum) return;
  await prisma.$transaction([
    prisma.department.update({ where: { id: departmentId }, data: { sanctionedHeadcount: sum } }),
    prisma.headcountChangeLog.create({
      data: {
        companyId: ctx.companyId ?? null,
        departmentId,
        oldValue: dept.sanctionedHeadcount,
        newValue: sum,
        reason: 'Sum of sub-departments',
        source: 'ROLLUP',
        requestId: ctx.requestId ?? null,
        changedByUserId: ctx.userId ?? null,
      },
    }),
  ]);
}

/**
 * After a sub-department's sanctioned headcount was saved: log it, roll the
 * department up and re-sync auto openings. Never throws — the save itself
 * has already succeeded.
 */
export async function afterSubDepartmentHeadcountSaved(opts: {
  subDepartmentId: number;
  departmentId: number;
  oldValue: number | null;
  newValue: number | null;
  companyId?: number | null;
  userId?: number | null;
  source?: string;
  reason?: string | null;
  requestId?: number | null;
}) {
  try {
    if (opts.oldValue !== opts.newValue) {
      await prisma.headcountChangeLog.create({
        data: {
          companyId: opts.companyId ?? null,
          departmentId: opts.departmentId,
          subDepartmentId: opts.subDepartmentId,
          oldValue: opts.oldValue,
          newValue: opts.newValue,
          reason: opts.reason ?? null,
          source: opts.source ?? 'MASTER',
          requestId: opts.requestId ?? null,
          changedByUserId: opts.userId ?? null,
        },
      });
    }
    await rollUpDepartment(opts.departmentId, opts);
    if (opts.companyId != null) await syncAutoOpenings(opts.subDepartmentId, { companyId: opts.companyId, userId: opts.userId });
  } catch (err) {
    console.error('[headcount] follow-up after save failed', err);
  }
}

/** Raises the sanctioned headcount by the request's extendBy, logs, rolls up, publishes / opens. */
async function applyExtension(requestId: number, userId: number | null) {
  const req = await prisma.headcountExtensionRequest.findUnique({ where: { id: requestId } });
  if (!req) return;
  const sub = await prisma.subDepartment.findUnique({ where: { id: req.subDepartmentId }, select: { sanctionedHeadcount: true, departmentId: true } });
  if (!sub) return;
  // "Not planned" (blank) becomes today's strength + places in hiring + the extension.
  let base = sub.sanctionedHeadcount;
  if (base == null) {
    const v = await getVacancy(req.subDepartmentId, req.companyId);
    base = (v?.active ?? 0) + (v?.inHiring ?? 0);
  }
  const newValue = base + req.extendBy;
  await prisma.subDepartment.update({ where: { id: req.subDepartmentId }, data: { sanctionedHeadcount: newValue } });
  await prisma.headcountChangeLog.create({
    data: {
      companyId: req.companyId,
      departmentId: sub.departmentId,
      subDepartmentId: req.subDepartmentId,
      oldValue: sub.sanctionedHeadcount,
      newValue,
      reason: req.reason,
      source: 'EXTENSION',
      requestId: req.id,
      changedByUserId: userId,
    },
  });
  await rollUpDepartment(sub.departmentId, { companyId: req.companyId, userId, requestId: req.id });
  if (req.jobPostingId) {
    // The opening that asked for the extension goes live if it is ready (JD + gross); else it stays a draft.
    const op = await prisma.jobPosting.findUnique({ where: { id: req.jobPostingId }, select: { status: true, jdId: true, monthlyGross: true } });
    if (op && op.status === 'Draft' && op.jdId && op.monthlyGross != null) {
      await prisma.jobPosting.update({ where: { id: req.jobPostingId }, data: { status: 'Open', publishedAt: new Date() } });
    }
  } else {
    await syncAutoOpenings(req.subDepartmentId, { companyId: req.companyId, userId });
  }
}

export interface RaiseExtensionInput {
  companyId: number;
  subDepartmentId: number;
  extendBy: number;
  reason?: string | null;
  jobPostingId?: number | null;
  userId: number | null;
  requesterEmployeeId: number | null;
}

/** Raises a Headcount Extension; applies it at once when no approval is required. */
export async function raiseExtension(input: RaiseExtensionInput) {
  const sub = await prisma.subDepartment.findFirst({ where: { id: input.subDepartmentId, deletedAt: null }, select: { departmentId: true, sanctionedHeadcount: true } });
  if (!sub) throw new Error('Sub-department not found');
  const needsApproval = await headcountApprovalRequired(input.companyId);
  let firstStage: { stageOrder: number; approverType: string } | null = null;
  if (needsApproval) {
    const chain = await loadChain(input.companyId, HEADCOUNT_FLOW);
    let hasManager = false;
    if (input.requesterEmployeeId) {
      const e = await prisma.employee.findUnique({ where: { id: input.requesterEmployeeId }, select: { reportingManagerId: true } });
      hasManager = e?.reportingManagerId != null;
    }
    firstStage = chain.find((s) => s.approverType !== 'REPORTING_MANAGER' || hasManager) ?? chain[chain.length - 1];
  }
  const now = new Date().toISOString();
  const created = await prisma.headcountExtensionRequest.create({
    data: {
      companyId: input.companyId,
      departmentId: sub.departmentId,
      subDepartmentId: input.subDepartmentId,
      currentHeadcount: sub.sanctionedHeadcount,
      extendBy: input.extendBy,
      reason: input.reason ?? null,
      jobPostingId: input.jobPostingId ?? null,
      requestedByUserId: input.userId,
      requesterEmployeeId: input.requesterEmployeeId,
      status: firstStage ? pendingStatusFor(firstStage as never) : 'approved',
      approvalStage: firstStage?.stageOrder ?? null,
      decidedAt: firstStage ? null : new Date(),
      decidedByUserId: firstStage ? null : input.userId,
      history: JSON.stringify([
        { stage: null, action: 'raised', userId: input.userId, at: now, remarks: input.reason ?? null },
        ...(firstStage ? [] : [{ stage: null, action: 'applied (no approval needed)', userId: input.userId, at: now }]),
      ]),
    },
  });
  if (!firstStage) await applyExtension(created.id, input.userId);
  return prisma.headcountExtensionRequest.findUnique({ where: { id: created.id } });
}

/** Approve / reject a pending extension at its current stage. */
export async function decideExtension(
  request: NextRequest,
  requestId: number,
  action: 'approve' | 'reject',
  userId: number,
  remarks?: string | null
): Promise<{ ok: true; status: string } | { ok: false; status: number; error: string }> {
  const req = await prisma.headcountExtensionRequest.findUnique({ where: { id: requestId } });
  if (!req) return { ok: false, status: 404, error: 'Request not found' };
  if (req.status !== 'pending_manager' && req.status !== 'pending_hr') return { ok: false, status: 409, error: `This request is already ${req.status}.` };
  const ctx = {
    request,
    userId,
    subjectEmployeeId: req.requesterEmployeeId ?? 0,
    hrPermission: hrPermissionFor(HEADCOUNT_FLOW) ?? 'platform.workflow.act',
    managerLevel: 'l1' as const,
  };
  if (req.requestedByUserId === userId) return { ok: false, status: 403, error: 'You cannot decide your own request.' };
  const record = { currentStage: req.approvalStage, status: req.status };
  const at = new Date().toISOString();

  if (action === 'reject') {
    const d = await decideChainReject(req.companyId, HEADCOUNT_FLOW, record, ctx);
    if (d.kind === 'forbidden') return { ok: false, status: 403, error: d.message };
    if (d.kind === 'legacy' && !(await legacyCanAct(req.companyId, req.approvalStage, ctx))) return { ok: false, status: 403, error: 'You are not an approver for this request.' };
    await prisma.headcountExtensionRequest.update({
      where: { id: req.id },
      data: { status: 'rejected', rejectReason: remarks ?? null, decidedAt: new Date(), decidedByUserId: userId, history: appendHistory(req.history, { stage: req.approvalStage, action: 'rejected', userId, at, remarks }) },
    });
    return { ok: true, status: 'rejected' };
  }

  const d = await decideChainApproval(req.companyId, HEADCOUNT_FLOW, record, ctx);
  if (d.kind === 'forbidden') return { ok: false, status: 403, error: d.message };
  if (d.kind === 'advance') {
    await prisma.headcountExtensionRequest.update({
      where: { id: req.id },
      data: { status: d.status, approvalStage: d.stage, history: appendHistory(req.history, { stage: req.approvalStage, action: 'approved', userId, at, remarks }) },
    });
    return { ok: true, status: d.status };
  }
  if (d.kind === 'legacy' && !(await legacyCanAct(req.companyId, req.approvalStage, ctx))) return { ok: false, status: 403, error: 'You are not an approver for this request.' };
  await prisma.headcountExtensionRequest.update({
    where: { id: req.id },
    data: { status: 'approved', decidedAt: new Date(), decidedByUserId: userId, history: appendHistory(req.history, { stage: req.approvalStage, action: 'approved (final)', userId, at, remarks }) },
  });
  await applyExtension(req.id, userId);
  return { ok: true, status: 'approved' };
}

/** Approvers were changed since the request started: whoever holds the flow's HR permission decides. */
async function legacyCanAct(companyId: number, stage: number | null, ctx: Parameters<typeof canActOnStage>[1]) {
  void companyId;
  void stage;
  return canActOnStage({ stageOrder: 0, approverType: 'HR', approverRoleId: null, approverUserId: null }, ctx);
}
