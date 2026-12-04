/**
 * GET /api/workforce/attendance/ot?scope=manager|hr
 *   Queues follow Masters > Approval Chain only (src/lib/otFlow.ts). With no
 *   flow set both answer { data: [], noFlow: true }. Each row carries
 *   finalStage: approving it ends the flow, so OT minutes may be changed.
 *   — manager: DailyAttendance days with otApprovalStatus='pending_manager'
 *     where the logged-in employee is the requester's own Reporting
 *     Manager (hierarchy-gated, not RBAC — same pattern as Mispunch).
 *   — hr: days with otApprovalStatus='pending_hr' (RBAC-gated on
 *     workforce.ot.view). Rows land in either queue automatically the
 *     moment a write gives a day real, eligible OT minutes — see
 *     upsertDailyAttendanceWithHistory's auto-queue logic in
 *     src/lib/attendanceHistory.ts. There is no employee-submission step:
 *     OT approval is always after-the-fact on already-calculated minutes.
 *   — actioned: days this caller decided. approved (Admin only): every
 *     approved / revoked OT day in the company.
 *
 * &kind=ot | compoff (2026-12-04, Suki): split for the two approval pages.
 *   compoff = weekly-off / holiday work of an employee who is not OT-eligible
 *   (Approvals › Comp-Off (Worked Days)); ot = everything else (Approvals ›
 *   Overtime). Absent = both, as before.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { resolveOwnEmployeeId } from '@/lib/reportingManager';
import { chainQueueStages, type ChainStage } from '@/lib/approvalChainEngine';
import { alignWaitingOt, isFinalStage } from '@/lib/otFlow';
import { loadOtPlanLite, otPayLimits, type OtPlanLite } from '@/lib/otPayable';
import { withOtEdits } from '@/lib/approvalRows';
import { ADMIN_APPROVED_SCOPE, ADMIN_APPROVED_STATUSES, ADMIN_APPROVED_TAKE, adminApprovedGuard } from '@/lib/adminApprovedScope';

/** Adds otPayableMinutes (OT Pay) to each day; the approval queue works on that, not on raw OT. */
function withOtPay<T extends { otMinutesCalculated: number; outSourceRef: string | null; shiftMaster?: { endTime: string } | null }>(rows: T[], plan: OtPlanLite | null) {
  return rows.map((r) => {
    const limits = otPayLimits(r.otMinutesCalculated, plan, r.shiftMaster?.endTime, r.outSourceRef);
    return { ...r, otPayableMinutes: limits.payable, otMaxPayMinutes: limits.max };
  });
}

/** Marks the days whose approval ends the flow. */
function withFinalStage<T extends { otApprovalStage: number | null; employee: { reportingManagerId: number | null } }>(rows: T[], chain: ChainStage[]) {
  return rows.map((r) => ({ ...r, finalStage: isFinalStage(chain, r.otApprovalStage, r.employee.reportingManagerId != null) }));
}

/**
 * Flags comp-off candidates: weekly-off / holiday days of an employee who is
 * not OT-eligible. They carry 0 OT minutes (nothing to pay) and can only be
 * settled as comp-off, so the queue must list them although OT Pay is 0.
 */
async function withCompOffFlag<T extends { employeeId: number; isWeeklyOffWorked: boolean; isHolidayWorked: boolean }>(rows: T[]) {
  const ids = [...new Set(rows.map((r) => r.employeeId))];
  const jobs = ids.length
    ? await prisma.jobInfo.findMany({ where: { employeeId: { in: ids }, effectiveTo: null }, select: { employeeId: true, overtimeAllowed: true } })
    : [];
  const eligible = new Set(jobs.filter((j) => j.overtimeAllowed).map((j) => j.employeeId));
  return rows.map((r) => ({ ...r, compOffOnly: !eligible.has(r.employeeId) && (r.isWeeklyOffWorked || r.isHolidayWorked) }));
}

type OtKind = 'ot' | 'compoff' | null;

/** Keeps only the rows of one approval page; null keeps all. */
function ofKind<T extends { compOffOnly: boolean }>(rows: T[], kind: OtKind): T[] {
  if (kind === 'compoff') return rows.filter((r) => r.compOffOnly);
  if (kind === 'ot') return rows.filter((r) => !r.compOffOnly);
  return rows;
}

/** History rows: also a day already settled as comp-off belongs to the comp-off page. */
async function historyOfKind<T extends { employeeId: number; isWeeklyOffWorked: boolean; isHolidayWorked: boolean; otSettlementType: string | null }>(rows: T[], kind: OtKind) {
  if (!kind) return rows;
  const flagged = await withCompOffFlag(rows);
  return flagged.filter((r) => (r.compOffOnly || r.otSettlementType === 'COMP_OFF') === (kind === 'compoff'));
}

export async function GET(request: NextRequest) {
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
  }
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const scopeParam = request.nextUrl.searchParams.get('scope') ?? 'manager';
  const kindParam = request.nextUrl.searchParams.get('kind');
  const kind: OtKind = kindParam === 'ot' || kindParam === 'compoff' ? kindParam : null;
  const include = {
    employee: { select: { id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true, reportingManagerId: true } },
    shiftMaster: { select: { endTime: true } },
  };
  const plan = await loadOtPlanLite();

  const roleId = Number(request.headers.get('x-role-id')) || null;
  // Waiting days are placed on the current flow before the queues are read.
  const chain = scopeParam === 'manager' || scopeParam === 'hr' ? await alignWaitingOt(scope.companyId) : [];

  if (scopeParam === 'manager') {
    const ownEmployeeId = await resolveOwnEmployeeId(userId);
    // OT assigned to this caller's role / login by Masters > Approval Chain.
    const { assigned } = await chainQueueStages(scope.companyId, 'OT', { userId, roleId });
    if (!ownEmployeeId && assigned.length === 0) {
      return NextResponse.json({ error: 'This login has no linked employee record' }, { status: 403 });
    }
    if (chain.length === 0) return NextResponse.json({ data: [], noFlow: true });
    const mine: Record<string, unknown>[] = [];
    if (ownEmployeeId) mine.push({ otApprovalStatus: 'pending_manager', employee: { reportingManagerId: ownEmployeeId, companyId: scope.companyId } });
    if (assigned.length) mine.push({ otApprovalStatus: { in: ['pending_manager', 'pending_hr'] }, otApprovalStage: { in: assigned }, employee: { companyId: scope.companyId } });
    const data = await prisma.dailyAttendance.findMany({
      where: { OR: mine },
      include,
      orderBy: { date: 'asc' },
    });
    // Only days with OT Pay > 0 are approvable — raw OT under the plan's threshold pays nothing.
    // Comp-off candidates are the exception: they pay nothing by design.
    const flagged = ofKind(await withCompOffFlag(withOtPay(withFinalStage(data, chain), plan)), kind);
    return NextResponse.json({ data: await withOtEdits(flagged.filter((r) => r.otPayableMinutes > 0 || r.compOffOnly), scope.companyId) });
  }

  if (scopeParam === 'hr') {
    const permErr = await checkSpecificPermission(request, 'workforce.ot.view');
    if (permErr) return permErr;
    if (chain.length === 0) {
      const waiting = await prisma.dailyAttendance.count({
        where: { otApprovalStatus: { in: ['pending_manager', 'pending_hr'] }, employee: { companyId: scope.companyId } },
      });
      return NextResponse.json({ data: [], noFlow: true, waiting });
    }
    const data = await prisma.dailyAttendance.findMany({
      where: await (async () => {
        // Stages the chain gives to a role / named person are theirs, not the HR queue's.
        const { assigned, other } = await chainQueueStages(scope.companyId, 'OT', { userId, roleId });
        const notHr = [...assigned, ...other];
        return notHr.length
          ? { otApprovalStatus: 'pending_hr', employee: { companyId: scope.companyId }, OR: [{ otApprovalStage: null }, { otApprovalStage: { notIn: notHr } }] }
          : { otApprovalStatus: 'pending_hr', employee: { companyId: scope.companyId } };
      })(),
      include,
      orderBy: { date: 'asc' },
    });
    const flagged = ofKind(await withCompOffFlag(withOtPay(withFinalStage(data, chain), plan)), kind);
    return NextResponse.json({ data: await withOtEdits(flagged.filter((r) => r.otPayableMinutes > 0 || r.compOffOnly), scope.companyId) });
  }

  // What this caller has already acted on, at either stage. Needs no grant:
  // it is filtered to their own recorded action, so it can only ever return
  // days they personally decided.
  if (scopeParam === 'actioned') {
    const data = await prisma.dailyAttendance.findMany({
      where: {
        employee: { companyId: scope.companyId },
        OR: [{ otManagerActionByUserId: userId }, { otHrActionByUserId: userId }],
      },
      include,
      orderBy: [{ otHrActionAt: 'desc' }, { otManagerActionAt: 'desc' }],
      take: 50,
    });
    return NextResponse.json({ data: await withOtEdits(withOtPay(await historyOfKind(data, kind), plan), scope.companyId) });
  }

  // Admin only: every approved / revoked OT day in the company, so the Admin
  // can revoke an approval someone else gave (src/lib/adminApprovedScope.ts).
  if (scopeParam === ADMIN_APPROVED_SCOPE) {
    const adminErr = adminApprovedGuard(request);
    if (adminErr) return adminErr;
    const data = await prisma.dailyAttendance.findMany({
      where: { employee: { companyId: scope.companyId }, otApprovalStatus: { in: ADMIN_APPROVED_STATUSES } },
      include,
      orderBy: [{ otHrActionAt: 'desc' }, { otManagerActionAt: 'desc' }, { id: 'desc' }],
      take: ADMIN_APPROVED_TAKE,
    });
    return NextResponse.json({ data: await withOtEdits(withOtPay(await historyOfKind(data, kind), plan), scope.companyId) });
  }

  return NextResponse.json({ error: 'scope must be one of: manager, hr, actioned, approved' }, { status: 400 });
}
