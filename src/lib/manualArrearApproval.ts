/**
 * Approval of a manual arrear.
 *
 * Masters > Approval Chain > Manual Arrears (ARREARS) names the approvers. With
 * none set, anyone holding payroll.processing.manage decides. Either way the
 * person who added the arrear never decides it, nor does the employee it is for
 * — nor whoever last edited it (an edit sends it back to the first approver).
 */

import type { NextRequest } from 'next/server';
import { prisma } from './prisma';
import { canActOnStage, chainStart, decideChainApproval, decideChainReject, loadChain, type ActorContext, type ChainStage } from './approvalChainEngine';
import { hrPermissionFor } from './approvalFlows';
import { createInAppRow } from './platform/notification/inapp';

export const ARREAR_FLOW = 'ARREARS';
export const ARREAR_PERMISSION = hrPermissionFor(ARREAR_FLOW) ?? 'payroll.processing.manage';
const PAGE = '/payroll/processing/manual-arrears';

export interface ArrearHistoryEntry {
  action: 'added' | 'approved' | 'rejected' | 'edited';
  userId: number | null;
  at: string;
}

export function parseHistory(raw: string | null | undefined): ArrearHistoryEntry[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as ArrearHistoryEntry[]) : [];
  } catch {
    return [];
  }
}

/** The entries after the last edit — the decisions that still count. */
export function sinceLastEdit(history: ArrearHistoryEntry[]): ArrearHistoryEntry[] {
  const at = history.map((h) => h.action).lastIndexOf('edited');
  return at === -1 ? history : history.slice(at + 1);
}

/** Who last edited the arrear, if anyone. */
export function lastEditor(raw: string | null | undefined): number | null {
  return parseHistory(raw).filter((h) => h.action === 'edited').at(-1)?.userId ?? null;
}

export const appendHistory = (raw: string | null | undefined, action: ArrearHistoryEntry['action'], userId: number | null) =>
  JSON.stringify([...parseHistory(raw), { action, userId, at: new Date().toISOString() }]);

interface PendingArrear {
  employeeId: number;
  approvalStage: number | null;
  createdByUserId: number | null;
  approvalHistory?: string | null;
}

/** The stage a pending arrear is at now. null = no approvers are set on the master. */
async function currentStage(companyId: number, arrear: PendingArrear, chain: ChainStage[]): Promise<ChainStage | null> {
  if (chain.length === 0) return null;
  const at = chain.find((s) => s.stageOrder === arrear.approvalStage);
  if (at) return at;
  // Added before approvers were set, or that approver was removed since: start at the first one.
  const start = await chainStart(companyId, ARREAR_FLOW, arrear.employeeId);
  return chain.find((s) => s.stageOrder === start?.stage) ?? chain[0];
}

const HR_STAGE: ChainStage = { stageOrder: 0, approverType: 'HR', approverRoleId: null, approverUserId: null };

const contextFor = (request: NextRequest, arrear: PendingArrear): ActorContext => ({
  request,
  userId: Number(request.headers.get('x-user-id')),
  subjectEmployeeId: arrear.employeeId,
  hrPermission: ARREAR_PERMISSION,
  managerLevel: 'any',
});

const isAdder = (arrear: PendingArrear, userId: number) => arrear.createdByUserId != null && arrear.createdByUserId === userId;
const isEditor = (arrear: PendingArrear, userId: number) => lastEditor(arrear.approvalHistory) === userId;

/**
 * A Company Admin (or super admin) may decide an arrear they added themselves —
 * for a company with no second person to approve. Everyone else still needs
 * another approver.
 */
const isAdminRequest = (request: NextRequest) =>
  request.headers.get('x-is-superadmin') === 'true' || request.headers.get('x-role-code') === 'company-admin';

const blockedAsAdder = (request: NextRequest, arrear: PendingArrear, userId: number) =>
  (isAdder(arrear, userId) || isEditor(arrear, userId)) && !isAdminRequest(request);

/** Whether the caller may approve / reject this pending arrear right now, and who it is waiting for. */
export async function pendingState(request: NextRequest, companyId: number, arrear: PendingArrear, chain: ChainStage[]) {
  const stage = await currentStage(companyId, arrear, chain);
  const ctx = contextFor(request, arrear);
  const canAct = !blockedAsAdder(request, arrear, ctx.userId) && (await canActOnStage(stage ?? HR_STAGE, ctx));
  return { stage, canAct };
}

export type Decision =
  | { ok: true; status: 'PENDING' | 'APPROVED' | 'REJECTED'; message: string }
  | { ok: false; status: number; error: string };

export async function decideManualArrear(
  request: NextRequest,
  companyId: number,
  arrearId: number,
  action: 'approve' | 'reject',
  reason?: string
): Promise<Decision> {
  const arrear = await prisma.manualArrear.findFirst({ where: { id: arrearId, companyId } });
  if (!arrear) return { ok: false, status: 404, error: 'Arrear not found' };
  if (arrear.status !== 'PENDING') return { ok: false, status: 409, error: `Arrear is already ${arrear.status}` };

  const ctx = contextFor(request, arrear);
  if (blockedAsAdder(request, arrear, ctx.userId)) {
    const did = isEditor(arrear, ctx.userId) ? 'edited' : 'added';
    return { ok: false, status: 403, error: `You ${did} this arrear — another approver has to ${action} it.` };
  }

  const chain = await loadChain(companyId, ARREAR_FLOW);
  const stage = await currentStage(companyId, arrear, chain);
  const record = { currentStage: stage?.stageOrder ?? null, status: 'pending_hr' };
  let next: { stage: number; label: string } | null = null;

  if (!stage) {
    if (!(await canActOnStage(HR_STAGE, ctx))) return { ok: false, status: 403, error: 'You are not an approver for this arrear.' };
  } else if (action === 'approve') {
    const step = await decideChainApproval(companyId, ARREAR_FLOW, record, ctx);
    if (step.kind === 'forbidden') return { ok: false, status: 403, error: step.message };
    if (step.kind === 'legacy') return { ok: false, status: 409, error: 'The approvers were changed just now — refresh and try again.' };
    if (step.kind === 'advance') next = { stage: step.stage, label: step.label };
  } else {
    const step = await decideChainReject(companyId, ARREAR_FLOW, record, ctx);
    if (step.kind === 'forbidden') return { ok: false, status: 403, error: step.message };
    if (step.kind === 'legacy') return { ok: false, status: 409, error: 'The approvers were changed just now — refresh and try again.' };
  }

  const history = appendHistory(arrear.approvalHistory, action === 'approve' ? 'approved' : 'rejected', ctx.userId);
  const data =
    action === 'reject'
      ? { status: 'REJECTED', rejectReason: reason ?? null, approvalHistory: history }
      : next
        ? { approvalStage: next.stage, approvalHistory: history }
        : { status: 'APPROVED', approvedByUserId: ctx.userId, approvedAt: new Date(), approvalHistory: history };

  // Only if nobody decided it in between.
  const changed = await prisma.manualArrear.updateMany({
    where: { id: arrear.id, status: 'PENDING', approvalStage: arrear.approvalStage },
    data,
  });
  if (changed.count !== 1) return { ok: false, status: 409, error: 'This arrear was just decided by someone else — refresh.' };

  if (next) {
    const forward = { ...arrear, approvalStage: next.stage };
    await notifyApprovers(companyId, forward, chain.find((s) => s.stageOrder === next!.stage) ?? null);
    return { ok: true, status: 'PENDING', message: `Approved, forwarded to ${next.label}` };
  }
  const approved = action === 'approve';
  await notifyAdder(companyId, arrear, approved, reason);
  return { ok: true, status: approved ? 'APPROVED' : 'REJECTED', message: approved ? 'Arrear approved' : 'Arrear rejected' };
}

// ── Names ───────────────────────────────────────────────────────────────────

/** userId → employee name (else the login email). */
export async function userNames(ids: (number | null | undefined)[]): Promise<Map<number, string>> {
  const unique = [...new Set(ids.filter((x): x is number => typeof x === 'number' && x > 0))];
  if (unique.length === 0) return new Map();
  const users = await prisma.user.findMany({
    where: { id: { in: unique } },
    select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } },
  });
  return new Map(users.map((u) => [u.id, u.employee ? `${u.employee.firstName} ${u.employee.lastName ?? ''}`.trim() : u.email]));
}

/** "HR", "Reporting Manager", the role's name, or the person's name — for every stage of the chain. */
export async function stageLabels(chain: ChainStage[]): Promise<Map<number, string>> {
  const roleIds = chain.map((s) => s.approverRoleId).filter((x): x is number => x != null);
  const [roles, people] = await Promise.all([
    roleIds.length ? prisma.role.findMany({ where: { id: { in: roleIds } }, select: { id: true, name: true } }) : [],
    userNames(chain.map((s) => s.approverUserId)),
  ]);
  const roleName = new Map(roles.map((r) => [r.id, r.name]));
  return new Map(
    chain.map((s) => [
      s.stageOrder,
      s.approverType === 'REPORTING_MANAGER'
        ? 'Reporting Manager'
        : s.approverType === 'ROLE'
          ? (roleName.get(s.approverRoleId ?? 0) ?? 'Approver')
          : s.approverType === 'SPECIFIC_USER'
            ? (people.get(s.approverUserId ?? 0) ?? 'Approver')
            : 'HR',
    ])
  );
}

// ── Notifications (the bell) — a failure here never undoes the decision ──────

async function approverUserIds(companyId: number, stage: ChainStage | null, employeeId: number): Promise<number[]> {
  const live = { companyId, isActive: true, deletedAt: null };
  switch (stage?.approverType) {
    case 'SPECIFIC_USER':
      return stage.approverUserId ? [stage.approverUserId] : [];
    case 'ROLE':
      if (!stage.approverRoleId) return [];
      return (await prisma.user.findMany({ where: { ...live, roleId: stage.approverRoleId }, select: { id: true } })).map((u) => u.id);
    case 'REPORTING_MANAGER': {
      const emp = await prisma.employee.findUnique({ where: { id: employeeId }, select: { reportingManager: { select: { userId: true } } } });
      return emp?.reportingManager?.userId ? [emp.reportingManager.userId] : [];
    }
    default: {
      // Same match as hasPermission(): whoever holds the flow's permission.
      const [module, submodule, action] = ARREAR_PERMISSION.split('.');
      const users = await prisma.user.findMany({
        where: {
          ...live,
          role: {
            isActive: true,
            deletedAt: null,
            rolePermissions: {
              some: {
                permission: {
                  isActive: true, deletedAt: null, module, action,
                  OR: [{ submodule: null }, { submodule: '*' }, { submodule }],
                  AND: [{ OR: [{ page: null }, { page: '*' }] }],
                },
              },
            },
          },
        },
        select: { id: true },
      });
      return users.map((u) => u.id);
    }
  }
}

const employeeLabel = (e: { oldEmployeeCode: string | null; firstName: string; lastName: string | null } | null) =>
  e ? `${e.oldEmployeeCode ? `${e.oldEmployeeCode} — ` : ''}${e.firstName} ${e.lastName ?? ''}`.trim() : 'an employee';

async function subjectOf(employeeId: number) {
  return prisma.employee.findUnique({
    where: { id: employeeId },
    select: { oldEmployeeCode: true, firstName: true, lastName: true, userId: true },
  });
}

async function send(companyId: number, userIds: number[], eventCode: string, title: string, body: string) {
  for (const recipientUserId of userIds) {
    await createInAppRow({ companyId, recipientUserId, eventCode, title, body, linkPath: PAGE });
  }
}

const rupees = (v: unknown) => `₹${Number(v).toLocaleString('en-IN')}`;

export async function notifyApprovers(
  companyId: number,
  arrear: PendingArrear & { amount: unknown },
  stage?: ChainStage | null
): Promise<void> {
  try {
    const at = stage !== undefined ? stage : await currentStage(companyId, arrear, await loadChain(companyId, ARREAR_FLOW));
    const subject = await subjectOf(arrear.employeeId);
    const editor = lastEditor(arrear.approvalHistory);
    const ids = [...new Set(await approverUserIds(companyId, at, arrear.employeeId))].filter(
      (id) => id !== arrear.createdByUserId && id !== editor && id !== subject?.userId
    );
    await send(companyId, ids, 'MANUAL_ARREAR_PENDING', 'Manual arrear waiting for your approval', `${rupees(arrear.amount)} for ${employeeLabel(subject)}`);
  } catch (err) {
    console.error('[manual-arrears] notification failed', err);
  }
}

async function notifyAdder(companyId: number, arrear: PendingArrear & { amount: unknown }, approved: boolean, reason?: string) {
  if (!arrear.createdByUserId) return;
  try {
    const who = employeeLabel(await subjectOf(arrear.employeeId));
    await send(
      companyId,
      [arrear.createdByUserId],
      approved ? 'MANUAL_ARREAR_APPROVED' : 'MANUAL_ARREAR_REJECTED',
      approved ? 'Manual arrear approved' : 'Manual arrear rejected',
      `${rupees(arrear.amount)} for ${who}${approved ? ' — apply it to a payroll run' : reason ? ` — ${reason}` : ''}`
    );
  } catch (err) {
    console.error('[manual-arrears] notification failed', err);
  }
}
