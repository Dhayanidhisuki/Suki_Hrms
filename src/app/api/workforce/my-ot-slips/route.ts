/**
 * GET /api/workforce/my-ot-slips?month=M&year=Y
 *   The logged-in employee's own overtime for the month, day by day, straight
 *   from attendance — the same figures HR sees on the OT Approval page:
 *     rawMinutes  OT worked (OT Raw)
 *     payMinutes  OT Pay — the approved minutes once approved (as confirmed or
 *                 edited by HR); the computed OT Pay while the day is on hold
 *     status      APPROVED | HOLD | REJECTED | COMP_OFF | NOT_QUEUED | NOT_ELIGIBLE
 *   Hold = waiting for the Reporting Manager or HR; the stage says which.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { resolveOwnEmployeeId } from '@/lib/reportingManager';
import { loadOtPlanLite, otPayMinutes } from '@/lib/otPayable';

type OtSlipStatus = 'APPROVED' | 'HOLD' | 'REJECTED' | 'COMP_OFF' | 'NOT_QUEUED' | 'NOT_ELIGIBLE';

export async function GET(request: NextRequest) {
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const employeeId = await resolveOwnEmployeeId(userId);
  if (!employeeId) {
    return NextResponse.json({ error: 'This login has no linked employee record' }, { status: 403 });
  }

  const now = new Date();
  const month = Number(request.nextUrl.searchParams.get('month') ?? now.getMonth() + 1);
  const year = Number(request.nextUrl.searchParams.get('year') ?? now.getFullYear());
  if (!Number.isInteger(month) || month < 1 || month > 12 || !Number.isInteger(year) || year < 2000 || year > 2100) {
    return NextResponse.json({ error: 'month (1-12) and year are required' }, { status: 400 });
  }
  const monthStart = new Date(Date.UTC(year, month - 1, 1));
  const monthEnd = new Date(Date.UTC(year, month, 1));

  const [days, job, plan] = await Promise.all([
    prisma.dailyAttendance.findMany({
      where: { employeeId, date: { gte: monthStart, lt: monthEnd }, otMinutesCalculated: { gt: 0 } },
      include: { shiftMaster: { select: { endTime: true } } },
      orderBy: { date: 'desc' },
    }),
    prisma.jobInfo.findFirst({ where: { employeeId, effectiveTo: null }, select: { overtimeAllowed: true } }),
    loadOtPlanLite(),
  ]);
  const eligible = job?.overtimeAllowed ?? false;

  const data = days.map((d) => {
    const raw = d.otMinutesCalculated;
    const computed = otPayMinutes(raw, plan, d.shiftMaster?.endTime);
    let status: OtSlipStatus;
    let stage: string | null = null;
    let payMinutes = 0;
    if (d.otApprovalStatus === 'approved' && d.otSettlementType === 'OT') {
      status = 'APPROVED';
      payMinutes = d.otMinutesApproved ?? computed;
    } else if (d.otApprovalStatus === 'approved' && d.otSettlementType === 'COMP_OFF') {
      status = 'COMP_OFF';
    } else if (d.otApprovalStatus === 'pending_manager' || d.otApprovalStatus === 'pending_hr') {
      status = 'HOLD';
      stage = d.otApprovalStatus === 'pending_manager' ? 'With your Reporting Manager' : 'With HR';
      payMinutes = computed;
    } else if (d.otApprovalStatus === 'rejected') {
      status = 'REJECTED';
    } else {
      status = eligible ? 'NOT_QUEUED' : 'NOT_ELIGIBLE';
    }
    return {
      id: d.id,
      date: d.date.toISOString().slice(0, 10),
      // Wall-clock instants: read with UTC fields on the client.
      inTime: d.inTime ? d.inTime.toISOString() : null,
      outTime: d.outTime ? d.outTime.toISOString() : null,
      otStart: d.shiftMaster?.endTime ?? null,
      rawMinutes: raw,
      payMinutes,
      edited: status === 'APPROVED' && d.otMinutesApproved != null && d.otMinutesApproved !== computed,
      status,
      stage,
      rejectionReason: status === 'REJECTED' ? d.otRejectionReason ?? null : null,
      isWeeklyOffWorked: d.isWeeklyOffWorked,
      isHolidayWorked: d.isHolidayWorked,
    };
  });

  const summary = {
    rawMinutes: data.reduce((s, r) => s + r.rawMinutes, 0),
    approvedPayMinutes: data.filter((r) => r.status === 'APPROVED').reduce((s, r) => s + r.payMinutes, 0),
    holdDays: data.filter((r) => r.status === 'HOLD').length,
    declinedDays: data.filter((r) => r.status === 'REJECTED').length,
    eligible,
  };

  return NextResponse.json({ data, summary });
}
