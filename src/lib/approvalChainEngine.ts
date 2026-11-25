/**
 * Approval chain engine — lets a flow follow the approvers set on Masters >
 * Approval Chain Configuration (ApprovalChainConfig, one row per Approver 1..N).
 *
 * A request that entered its flow while approvers were configured carries the
 * stage it is at (LeaveApplication.approvalStage, DailyAttendance.otApprovalStage).
 * Its status stays one of the two existing pending values so every screen that
 * already reads them keeps working: a Reporting-Manager stage is 'pending_manager',
 * any other stage is 'pending_hr'.
 *
 * A request with no stage — older requests, or a flow with no approvers set —
 * is 'legacy' and keeps the flow's built-in Manager → HR behaviour.
 */

import type { NextRequest } from 'next/server';
import type { Prisma, PrismaClient } from '@prisma/client';
import { prisma } from './prisma';
import { isAdminRequest } from './adminApproval';
import { checkSpecificPermission } from './rbac-employee';
import { resolveOwnEmployeeId, isReportingManagerOf, isManagerOfAnyLevel } from './reportingManager';

type Db = PrismaClient | Prisma.TransactionClient;

export interface ChainStage {
  stageOrder: number;
  approverType: string; // REPORTING_MANAGER | HR | ROLE | SPECIFIC_USER
  approverRoleId: number | null;
  approverUserId: number | null;
}

export type PendingStatus = 'pending_manager' | 'pending_hr';

export async function loadChain(companyId: number, module: string, db: Db = prisma): Promise<ChainStage[]> {
  return db.approvalChainConfig.findMany({
    where: { companyId, module, isActive: true },
    orderBy: { stageOrder: 'asc' },
    select: { stageOrder: true, approverType: true, approverRoleId: true, approverUserId: true },
  });
}

export const pendingStatusFor = (s: ChainStage): PendingStatus =>
  s.approverType === 'REPORTING_MANAGER' ? 'pending_manager' : 'pending_hr';

const isPending = (status: string | null | undefined) => status === 'pending_manager' || status === 'pending_hr';

async function hasReportingManager(employeeId: number, db: Db): Promise<boolean> {
  const e = await db.employee.findUnique({ where: { id: employeeId }, select: { reportingManagerId: true } });
  return e?.reportingManagerId != null;
}

/** The first stage at or after `fromIndex` that applies (a Reporting-Manager stage is skipped for someone with no manager). */
async function stageFrom(chain: ChainStage[], fromIndex: number, subjectEmployeeId: number, db: Db) {
  for (let i = fromIndex; i < chain.length; i++) {
    if (chain[i].approverType === 'REPORTING_MANAGER' && !(await hasReportingManager(subjectEmployeeId, db))) continue;
    return chain[i];
  }
  return null;
}

/**
 * Where a new request starts. null = no approvers configured (use the built-in flow).
 * If every configured stage is skipped, the request starts at the last one so a
 * person still decides it.
 */
export async function chainStart(
  companyId: number,
  module: string,
  subjectEmployeeId: number,
  db: Db = prisma
): Promise<{ stage: number; status: PendingStatus } | null> {
  const chain = await loadChain(companyId, module, db);
  if (chain.length === 0) return null;
  const first = (await stageFrom(chain, 0, subjectEmployeeId, db)) ?? chain[chain.length - 1];
  return { stage: first.stageOrder, status: pendingStatusFor(first) };
}

export interface ActorContext {
  request: NextRequest;
  userId: number;
  subjectEmployeeId: number;
  /** Permission that makes someone "HR" for this flow, e.g. workforce.leave.approve. */
  hrPermission: string;
  /** Leave lets any-level managers act; OT only the direct (L1) manager. */
  managerLevel: 'any' | 'l1';
}

export async function canActOnStage(stage: ChainStage, ctx: ActorContext): Promise<boolean> {
  // Nobody approves their own request, whatever their role (security audit 2026-11-07, A4).
  const subject = await prisma.employee.findUnique({ where: { id: ctx.subjectEmployeeId }, select: { userId: true } });
  if (subject?.userId != null && subject.userId === ctx.userId) return false;
  switch (stage.approverType) {
    case 'REPORTING_MANAGER': {
      if (isAdminRequest(ctx.request)) return true; // admin on the manager's behalf; self-approval refused above
      const own = await resolveOwnEmployeeId(ctx.userId);
      if (!own) return false;
      return ctx.managerLevel === 'l1'
        ? isReportingManagerOf(own, ctx.subjectEmployeeId)
        : isManagerOfAnyLevel(own, ctx.subjectEmployeeId);
    }
    case 'HR':
      return (await checkSpecificPermission(ctx.request, ctx.hrPermission)) === null;
    case 'ROLE':
      return stage.approverRoleId != null && Number(ctx.request.headers.get('x-role-id')) === stage.approverRoleId;
    case 'SPECIFIC_USER':
      return stage.approverUserId != null && ctx.userId === stage.approverUserId;
    default:
      return false;
  }
}

export type ChainApproval =
  | { kind: 'legacy' }
  | { kind: 'forbidden'; message: string }
  | { kind: 'advance'; stage: number; status: PendingStatus; label: string }
  | { kind: 'final' };

/** What an approve click does to a request at `currentStage`. */
export async function decideChainApproval(
  companyId: number,
  module: string,
  record: { currentStage: number | null; status: string | null },
  ctx: ActorContext
): Promise<ChainApproval> {
  if (record.currentStage == null || !isPending(record.status)) return { kind: 'legacy' };
  const chain = await loadChain(companyId, module);
  const idx = chain.findIndex((s) => s.stageOrder === record.currentStage);
  if (idx < 0) return { kind: 'legacy' }; // approvers were changed since — fall back to Manager → HR
  if (!(await canActOnStage(chain[idx], ctx))) {
    return { kind: 'forbidden', message: `Forbidden — you are not Approver ${idx + 1} for this request` };
  }
  const next = await stageFrom(chain, idx + 1, ctx.subjectEmployeeId, prisma);
  if (!next) return { kind: 'final' };
  return { kind: 'advance', stage: next.stageOrder, status: pendingStatusFor(next), label: `Approver ${chain.indexOf(next) + 1}` };
}

/** Whether a reject click is allowed for a request at `currentStage` ('legacy' = use the built-in check). */
export async function decideChainReject(
  companyId: number,
  module: string,
  record: { currentStage: number | null; status: string | null },
  ctx: ActorContext
): Promise<{ kind: 'legacy' } | { kind: 'forbidden'; message: string } | { kind: 'allowed'; managerStage: boolean }> {
  if (record.currentStage == null || !isPending(record.status)) return { kind: 'legacy' };
  const chain = await loadChain(companyId, module);
  const idx = chain.findIndex((s) => s.stageOrder === record.currentStage);
  if (idx < 0) return { kind: 'legacy' };
  if (!(await canActOnStage(chain[idx], ctx))) {
    return { kind: 'forbidden', message: `Forbidden — you are not Approver ${idx + 1} for this request` };
  }
  return { kind: 'allowed', managerStage: chain[idx].approverType === 'REPORTING_MANAGER' };
}

/**
 * Stage numbers by who acts on them, for building queues:
 *   assigned — ROLE / SPECIFIC_USER stages this caller holds (their "My approval" queue)
 *   hr       — HR stages (the HR queue)
 *   other    — ROLE / SPECIFIC_USER stages held by someone else (kept out of the HR queue)
 */
export async function chainQueueStages(companyId: number, module: string, caller: { userId: number; roleId: number | null }) {
  const chain = await loadChain(companyId, module);
  const assigned: number[] = [];
  const hr: number[] = [];
  const other: number[] = [];
  for (const s of chain) {
    if (s.approverType === 'HR') hr.push(s.stageOrder);
    else if (s.approverType === 'ROLE' || s.approverType === 'SPECIFIC_USER') {
      const mine =
        (s.approverType === 'ROLE' && caller.roleId != null && s.approverRoleId === caller.roleId) ||
        (s.approverType === 'SPECIFIC_USER' && s.approverUserId === caller.userId);
      (mine ? assigned : other).push(s.stageOrder);
    }
  }
  return { assigned, hr, other };
}
