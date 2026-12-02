/**
 * GET  /api/workforce/mispunch?scope=mine|manager|hr[&employeeId=]
 *      — mine: the logged-in employee's own requests, any status.
 *      — manager: requests awaiting the logged-in employee's own approval
 *        as Reporting Manager (status=pending_manager, employee.reportingManagerId
 *        = caller). Hierarchy-gated, not RBAC-permission-gated — see
 *        src/lib/reportingManager.ts.
 *      — hr: requests awaiting final HR approval (status=pending_hr),
 *        gated by the workforce.mispunch.view permission.
 *      — employeeId (manager/hr only): narrows the scope's own result set to
 *        one employee — e.g. Attendance Overview deep-linking into a single
 *        flagged day. If that employee isn't actually in scope (not this
 *        manager's report / not this company), the param is silently
 *        ignored and the normal unfiltered scope list comes back — no error,
 *        so the response never reveals whether the id was valid.
 * POST /api/workforce/mispunch
 *      — the logged-in employee applies for a correction to one of their
 *        own days. Self-service: employeeId is resolved from the session,
 *        never taken from the request body. Starts at status=pending_manager.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { resolveOwnEmployeeId } from '@/lib/reportingManager';
import { chainStart, chainQueueStages } from '@/lib/approvalChainEngine';
import { mispunchRequestSchema } from '@/lib/validations/workforce';
import { notifyEssRequest, formatPeriod } from '@/lib/ess/notifyRequest';
import { getMispunchPolicy } from '@/lib/mispunchPolicy';
import { checkMonthNotFrozen } from '@/lib/attendanceFreeze';
import { findLinkedLeaveDates, linkedLeaveMessage } from '@/lib/leave/leaveDays';
import { flowOnHoldResponse } from '@/lib/approvalFlowAccess';
import { mispunchUsage, mispunchUsageFor, usageKeyResolver } from '@/lib/mispunchUsage';
import { describeDeductRule, mispunchDeduction, suggestedCorrectionType, typeIsLimited, type CorrectionType } from '@/lib/mispunchRules';
import { cycleOf, salaryCycle } from '@/lib/salaryCycle';
import { cycleRuleForCompany } from '@/lib/salaryCycleDb';
import { withMispunchEdits } from '@/lib/approvalRows';
import { ADMIN_APPROVED_SCOPE, ADMIN_APPROVED_STATUSES, ADMIN_APPROVED_TAKE, adminApprovedGuard } from '@/lib/adminApprovedScope';


/** Each request with its employee's limit usage for that salary month — what approvers see. */
async function withUsage<T extends { employeeId: number; date: Date }>(companyId: number, rows: T[]) {
  if (rows.length === 0) return [];
  const [usage, keyOf] = await Promise.all([mispunchUsageFor(companyId, rows), usageKeyResolver(companyId)]);
  return rows.map((r) => ({ ...r, usage: usage.get(keyOf(r.employeeId, r.date)) ?? null }));
}

/** "2026-10-15" → that UTC day; anything else → today. */
function dayParam(v: string | null): Date {
  const d = v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T00:00:00.000Z`) : new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

export async function GET(request: NextRequest) {
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
  }
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const scopeParam = request.nextUrl.searchParams.get('scope') ?? 'mine';
  const include = {
    employee: { select: { id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true, reportingManagerId: true } },
  };

  if (scopeParam === 'mine') {
    const ownEmployeeId = await resolveOwnEmployeeId(userId);
    if (!ownEmployeeId) {
      return NextResponse.json({ error: 'This login has no linked employee record' }, { status: 403 });
    }
    const data = await prisma.mispunchCorrection.findMany({
      where: { employeeId: ownEmployeeId },
      include,
      orderBy: { appliedAt: 'desc' },
    });
    const policy = await getMispunchPolicy(scope.companyId);
    // The salary month to show: ?year=&month= (the month the cycle ends in), else the one ?date= / today falls in.
    const rule = await cycleRuleForCompany(scope.companyId);
    const qYear = Number(request.nextUrl.searchParams.get('year'));
    const qMonth = Number(request.nextUrl.searchParams.get('month'));
    const cycle = Number.isInteger(qYear) && qYear > 2000 && Number.isInteger(qMonth) && qMonth >= 1 && qMonth <= 12
      ? salaryCycle(qYear, qMonth, rule)
      : cycleOf(dayParam(request.nextUrl.searchParams.get('date')), rule);
    const usage = await mispunchUsage(scope.companyId, ownEmployeeId, cycle.start, policy);

    // Days in that month the employee may need to correct: every missing
    // punch, plus any day that already has a request (e.g. a wrong time).
    const requested = data.filter((r) => r.date >= cycle.start && r.date < cycle.endExclusive);
    const dayRows = await prisma.dailyAttendance.findMany({
      where: {
        employeeId: ownEmployeeId,
        date: { gte: cycle.start, lt: cycle.endExclusive },
        OR: [{ status: 'MissingPunch' }, { date: { in: requested.map((r) => r.date) } }],
      },
      select: { date: true, status: true, inTime: true, outTime: true },
      orderBy: { date: 'asc' },
    });
    const latestRequest = (date: Date) =>
      requested.filter((r) => r.date.getTime() === date.getTime()).sort((a, b) => b.appliedAt.getTime() - a.appliedAt.getTime())[0] ?? null;
    const days = dayRows.map((d) => {
      const req = latestRequest(d.date);
      return {
        date: d.date,
        status: d.status,
        inTime: d.inTime,
        outTime: d.outTime,
        suggestedType: suggestedCorrectionType(d),
        request: req ? { id: req.id, status: req.status, correctionType: req.correctionType } : null,
      };
    });
    // Likely cost if nothing more is fixed: missing punches with no request waiting or approved.
    // A withdrawn (cancelled) request covers the day no more than a rejected one.
    const stillOpen = days.filter((d) => d.status === 'MissingPunch' && !(d.request && !['rejected', 'cancelled'].includes(d.request.status)));
    const deduction = mispunchDeduction(stillOpen.length, 0, { ...policy.deduct, offDayPaid: false });

    return NextResponse.json({
      data,
      days,
      policy: {
        maxBackdateDays: policy.maxBackdateDays,
        maxRequestsPerMonth: policy.maxRequestsPerMonth,
        countMissingPunch: policy.countMissingPunch,
        countWrongTime: policy.countWrongTime,
        countRejected: policy.countRejected,
        deductRule: describeDeductRule(policy.deduct),
        deductDaysEach: policy.deduct.mode === 'DAY' ? policy.deduct.days : null,
        // Kept for older screens.
        usedCount: usage.used,
        remainingCount: Math.max(0, usage.left),
      },
      usage,
      month: { year: cycle.year, month: cycle.month, start: cycle.start, end: cycle.end, label: usage.period },
      likelyDeductionDays: deduction.days,
    });
  }

  const employeeIdParam = Number(request.nextUrl.searchParams.get('employeeId')) || null;

  if (scopeParam === 'manager') {
    const ownEmployeeId = await resolveOwnEmployeeId(userId);
    // Requests assigned to this caller's role / login by Masters > Approval Chain.
    const { assigned } = await chainQueueStages(scope.companyId, 'MISPUNCH', { userId, roleId: Number(request.headers.get('x-role-id')) || null });
    if (!ownEmployeeId && assigned.length === 0) {
      return NextResponse.json({ error: 'This login has no linked employee record' }, { status: 403 });
    }
    // Only apply the filter if the requested employee is genuinely one of
    // this manager's reports — otherwise fall through to the normal
    // unfiltered list rather than erroring or returning a telling empty set.
    const target = employeeIdParam && ownEmployeeId
      ? await prisma.employee.findFirst({ where: { id: employeeIdParam, reportingManagerId: ownEmployeeId, companyId: scope.companyId }, select: { id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true } })
      : null;
    const data = await prisma.mispunchCorrection.findMany({
      where: {
        OR: [
          ...(ownEmployeeId ? [{ status: 'pending_manager', employee: { reportingManagerId: ownEmployeeId, companyId: scope.companyId } }] : []),
          ...(assigned.length ? [{ status: { in: ['pending_manager', 'pending_hr'] }, approvalStage: { in: assigned }, employee: { companyId: scope.companyId } }] : []),
        ],
        ...(target ? { employeeId: target.id } : {}),
      },
      include,
      orderBy: { appliedAt: 'asc' },
    });
    return NextResponse.json({ data: await withMispunchEdits(await withUsage(scope.companyId, data)), filteredEmployee: target });
  }

  if (scopeParam === 'hr') {
    const permErr = await checkSpecificPermission(request, 'workforce.mispunch.view');
    if (permErr) return permErr;
    // Stages Masters > Approval Chain gives to a role / named person are theirs, not the HR queue's.
    const chainSplit = await chainQueueStages(scope.companyId, 'MISPUNCH', { userId, roleId: Number(request.headers.get('x-role-id')) || null });
    const notHr = [...chainSplit.assigned, ...chainSplit.other];
    // HR already sees every pending_hr row company-wide, so "authorized" here
    // just means the id resolves to a real employee in this company.
    const target = employeeIdParam
      ? await prisma.employee.findFirst({ where: { id: employeeIdParam, companyId: scope.companyId }, select: { id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true } })
      : null;
    const data = await prisma.mispunchCorrection.findMany({
      where: {
        status: 'pending_hr', ...(notHr.length ? { OR: [{ approvalStage: null }, { approvalStage: { notIn: notHr } }] } : {}),
        employee: { companyId: scope.companyId },
        ...(target ? { employeeId: target.id } : {}),
      },
      include,
      orderBy: { appliedAt: 'asc' },
    });
    return NextResponse.json({ data: await withMispunchEdits(await withUsage(scope.companyId, data)), filteredEmployee: target });
  }

  // What this caller has already acted on, at either stage. Needs no grant:
  // it is filtered to their own recorded action, so it can only ever return
  // requests they personally decided. Without this an approval vanishes the
  // moment it is actioned, leaving the approver no record of what they did.
  if (scopeParam === 'actioned') {
    const data = await prisma.mispunchCorrection.findMany({
      where: {
        employee: { companyId: scope.companyId },
        OR: [{ managerActionByUserId: userId }, { hrActionByUserId: userId }],
      },
      include,
      orderBy: [{ hrActionAt: 'desc' }, { managerActionAt: 'desc' }],
      take: 50,
    });
    return NextResponse.json({ data: await withMispunchEdits(data) });
  }

  // Admin only: every approved / revoked request in the company, so the Admin
  // can revoke an approval someone else gave (src/lib/adminApprovedScope.ts).
  // Mis-punch records its final decision in hrActionAt (no approvedAt column).
  if (scopeParam === ADMIN_APPROVED_SCOPE) {
    const adminErr = adminApprovedGuard(request);
    if (adminErr) return adminErr;
    const data = await prisma.mispunchCorrection.findMany({
      where: { employee: { companyId: scope.companyId }, status: { in: ADMIN_APPROVED_STATUSES } },
      include,
      orderBy: [{ hrActionAt: 'desc' }, { id: 'desc' }],
      take: ADMIN_APPROVED_TAKE,
    });
    return NextResponse.json({ data: await withMispunchEdits(data) });
  }

  return NextResponse.json({ error: 'scope must be one of: mine, manager, hr, actioned, approved' }, { status: 400 });
}

export async function POST(request: NextRequest) {
  // Masters > Approval Chain: no new requests while this flow is on Hold.
  const flowHold = await flowOnHoldResponse(Number(request.headers.get('x-company-id')) || 0, 'MISPUNCH');
  if (flowHold) return flowHold;
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
  }
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const ownEmployeeId = await resolveOwnEmployeeId(userId);
  if (!ownEmployeeId) {
    return NextResponse.json({ error: 'This login has no linked employee record' }, { status: 403 });
  }

  const parsed = mispunchRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  // Locked month (frozen / handed to payroll / payroll processed): tell the
  // employee now rather than let a request sit that HR can never approve.
  const freezeErr = await checkMonthNotFrozen(ownEmployeeId, parsed.data.date);
  if (freezeErr) return freezeErr;

  // A full-day approved leave cannot be "corrected" into a worked day —
  // that is a leave conflict for HR (or a leave cancel). Half-day leave is
  // fine: the worked half may need its punch fixed.
  const linked = await findLinkedLeaveDates(ownEmployeeId, [parsed.data.date], { allowHalf: true });
  if (linked.length > 0) return NextResponse.json({ error: linkedLeaveMessage(linked) }, { status: 409 });

  const policy = await getMispunchPolicy(scope.companyId);

  // How far back this correction can be dated — configured in Masters, not hardcoded.
  const today = new Date();
  const todayUTC = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
  const reqUTC = Date.UTC(parsed.data.date.getUTCFullYear(), parsed.data.date.getUTCMonth(), parsed.data.date.getUTCDate());
  const daysBack = Math.round((todayUTC - reqUTC) / 86_400_000);
  if (daysBack > policy.maxBackdateDays) {
    return NextResponse.json(
      { error: `Cannot request a correction more than ${policy.maxBackdateDays} days in the past.` },
      { status: 400 }
    );
  }

  // Missing punch or wrong time: the employee's choice, else read from the day.
  const day = await prisma.dailyAttendance.findUnique({
    where: { employeeId_date: { employeeId: ownEmployeeId, date: parsed.data.date } },
    select: { inTime: true, outTime: true },
  });
  const correctionType: CorrectionType = parsed.data.correctionType ?? suggestedCorrectionType(day);

  // One shared cap for the salary month the date falls in (Masters > Mis-Punch
  // Policy says which types count). A type that isn't counted has no cap.
  if (typeIsLimited(correctionType, policy)) {
    const usage = await mispunchUsage(scope.companyId, ownEmployeeId, parsed.data.date, policy);
    if (usage.used >= usage.limit) {
      return NextResponse.json(
        { error: `You've used all ${usage.limit} correction requests for ${usage.period}. Contact HR to fix this day.` },
        { status: 400 }
      );
    }
  }

  // One open correction per day. Without this an employee could stack several
  // requests for the same date, and whichever the approver actioned last would
  // silently overwrite the attendance the earlier ones had already written.
  const existing = await prisma.mispunchCorrection.findFirst({
    where: {
      employeeId: ownEmployeeId,
      date: parsed.data.date,
      status: { in: ['pending_manager', 'pending_hr'] },
    },
    select: { id: true, status: true },
  });
  if (existing) {
    return NextResponse.json(
      { error: `You already have a correction request for this date awaiting approval (#${existing.id}). Withdraw it or wait for it to be actioned before raising another.` },
      { status: 409 }
    );
  }

  // Masters > Approval Chain: with approvers set for this flow, start at Approver 1.
  const chain = await chainStart((await prisma.employee.findUnique({ where: { id: ownEmployeeId }, select: { companyId: true } }))?.companyId ?? 0, 'MISPUNCH', ownEmployeeId);
  const record = await prisma.mispunchCorrection.create({
    data: {
      ...(chain ? { status: chain.status, approvalStage: chain.stage } : {}),
      employeeId: ownEmployeeId,
      date: parsed.data.date,
      requestedInTime: parsed.data.requestedInTime ?? null,
      requestedOutTime: parsed.data.requestedOutTime ?? null,
      reason: parsed.data.reason,
      correctionType,
    },
  });

  await notifyEssRequest({
    kind: 'MISPUNCH',
    action: 'SUBMITTED',
    employeeId: record.employeeId,
    requestId: record.id,
    period: formatPeriod(record.date),
    reason: record.reason,
    linkPath: `/approvals/workforce/mispunch?open=${record.id}`,
  });

  return NextResponse.json(record, { status: 201 });
}
