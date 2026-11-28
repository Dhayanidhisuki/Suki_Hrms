/**
 * Overtime follows Masters > Approval Chain only — there is no built-in Manager → HR
 * for OT. With no approvers set, queued OT waits and nobody can decide it.
 *
 * A waiting day that has no step in the current flow (queued before the flow was set,
 * or the flow changed since) starts again at Approver 1.
 */

import { prisma } from './prisma';
import { chainStart, loadChain, pendingStatusFor, type ChainStage, type PendingStatus } from './approvalChainEngine';

export const NO_OT_FLOW_MESSAGE =
  'No approval flow is set for Overtime. Set it in Masters > Approval Chain Configuration — the OT waits until then.';

const PENDING: PendingStatus[] = ['pending_manager', 'pending_hr'];

/** SQL Server allows about 2100 parameters per statement. */
const CHUNK = 1000;

function chunks<T>(list: T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += CHUNK) out.push(list.slice(i, i + CHUNK));
  return out;
}

/**
 * Points waiting OT days at a step of the company's flow (all of them, or just `ids`)
 * and returns that flow. An empty flow means nothing is changed and nothing can be decided.
 */
export async function alignWaitingOt(companyId: number, ids?: number[]): Promise<ChainStage[]> {
  const chain = await loadChain(companyId, 'OT');
  if (chain.length === 0) return chain;

  const rows = await prisma.dailyAttendance.findMany({
    where: {
      ...(ids ? { id: { in: ids } } : {}),
      otApprovalStatus: { in: PENDING },
      employee: { companyId },
    },
    select: { id: true, employeeId: true, otApprovalStatus: true, otApprovalStage: true },
  });

  const starts = new Map<number, Awaited<ReturnType<typeof chainStart>>>();
  const moves = new Map<string, { stage: number; status: string; ids: number[] }>();
  for (const row of rows) {
    const current = chain.find((s) => s.stageOrder === row.otApprovalStage);
    let target: { stage: number; status: string } | null;
    if (current) {
      target = { stage: current.stageOrder, status: pendingStatusFor(current) };
    } else {
      if (!starts.has(row.employeeId)) starts.set(row.employeeId, await chainStart(companyId, 'OT', row.employeeId));
      target = starts.get(row.employeeId) ?? null;
    }
    if (!target || (target.stage === row.otApprovalStage && target.status === row.otApprovalStatus)) continue;
    const key = `${target.stage}:${target.status}`;
    const move = moves.get(key) ?? { ...target, ids: [] };
    move.ids.push(row.id);
    moves.set(key, move);
  }

  for (const move of moves.values()) {
    for (const part of chunks(move.ids)) {
      await prisma.dailyAttendance.updateMany({
        // Still pending: a decision made meanwhile is never reopened.
        where: { id: { in: part }, otApprovalStatus: { in: PENDING } },
        data: { otApprovalStage: move.stage, otApprovalStatus: move.status },
      });
    }
  }
  return chain;
}

/** The flow was changed on the master: every waiting day starts again at the new Approver 1. */
export async function restartWaitingOt(companyId: number): Promise<void> {
  const rows = await prisma.dailyAttendance.findMany({
    where: { otApprovalStatus: { in: PENDING }, employee: { companyId } },
    select: { id: true },
  });
  for (const part of chunks(rows.map((r) => r.id))) {
    await prisma.dailyAttendance.updateMany({
      where: { id: { in: part }, otApprovalStatus: { in: PENDING } },
      data: { otApprovalStage: null },
    });
  }
  await alignWaitingOt(companyId);
}

/**
 * Whether approving at `stage` ends the flow — that approver may change the OT minutes.
 * Later Reporting-Manager steps don't count for someone with no reporting manager.
 */
export function isFinalStage(chain: ChainStage[], stage: number | null, hasReportingManager: boolean): boolean {
  const at = chain.findIndex((s) => s.stageOrder === stage);
  if (at < 0) return false;
  return chain.slice(at + 1).every((s) => s.approverType === 'REPORTING_MANAGER' && !hasReportingManager);
}
