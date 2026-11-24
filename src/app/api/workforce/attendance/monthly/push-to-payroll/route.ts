/**
 * POST /api/workforce/attendance/monthly/push-to-payroll
 * Body: { year, month }
 *
 * Monthly Attendance → Salary Processing hand-off, after the month is frozen.
 * Only VERIFIED employees go: their frozen summaries become READY_FOR_PAYROLL.
 * Unverified ones stay behind (frozen) — payroll holds them with "Attendance
 * not verified" — and can be pushed later, once verified, with the same button.
 *
 * Then the month's payroll run is created if missing, marked as a run whose
 * payslips open in ESS only when circulated, and calculated:
 *   - DRAFT / CALCULATED run → full calculation;
 *   - APPROVED run           → only the employees pushed now (a late push),
 *                              so processed employees and HR holds are untouched;
 *   - LOCKED / POSTED run    → no calculation (the response says so).
 *
 * Returns { runId, year, month, pushed, notVerified } for the page to open
 * /payroll/processing/salary?year=&month=.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { checkDesk } from '@/lib/monthClose/server';
import { calculatePayrollRun } from '@/lib/payrollCalculation';
import { audit } from '@/lib/platform/audit/service';

export async function POST(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'workforce.attendance.edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const deskErr = await checkDesk(request, scope.companyId, 'push');
  if (deskErr) return deskErr;
  const { companyId } = scope;
  const userId = Number(request.headers.get('x-user-id')) || null;

  const body = await request.json().catch(() => null);
  const year = Number(body?.year);
  const month = Number(body?.month);
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    return NextResponse.json({ error: 'year and month are required' }, { status: 400 });
  }

  const empWhere = { companyId, deletedAt: null };
  const frozen = await prisma.monthlyAttendanceSummary.findMany({
    where: { year, month, status: 'FROZEN', employee: empWhere },
    select: { id: true, employeeId: true, verifiedAt: true },
  });
  const alreadyPushed = await prisma.monthlyAttendanceSummary.count({ where: { year, month, status: 'READY_FOR_PAYROLL', employee: empWhere } });
  const toPush = frozen.filter((s) => s.verifiedAt);
  const notVerified = frozen.length - toPush.length;

  if (toPush.length === 0 && alreadyPushed === 0) {
    return NextResponse.json(
      {
        error: frozen.length
          ? `None of the ${frozen.length} frozen employees is verified. Verify their attendance first — only verified employees go to Salary Processing.`
          : 'Freeze the month first — only a frozen month can be pushed to Salary Processing.',
      },
      { status: 409 },
    );
  }

  if (toPush.length) {
    await prisma.monthlyAttendanceSummary.updateMany({
      where: { id: { in: toPush.map((s) => s.id) }, status: 'FROZEN' },
      data: { status: 'READY_FOR_PAYROLL', readyForPayrollAt: new Date(), readyForPayrollByUserId: userId, readyForPayrollRemarks: 'Pushed from Monthly Attendance' },
    });
  }

  // The month's run: create it if needed; either way its payslips now wait for Circulate.
  let run = await prisma.payrollRun.findUnique({ where: { companyId_year_month: { companyId, year, month } } });
  if (!run) {
    run = await prisma.payrollRun.create({ data: { companyId, year, month, payslipOnCirculate: true } });
  } else if (!run.payslipOnCirculate) {
    run = await prisma.payrollRun.update({ where: { id: run.id }, data: { payslipOnCirculate: true } });
  }

  let calculation = 'none';
  if (run.status === 'DRAFT' || run.status === 'CALCULATED') {
    await calculatePayrollRun(run.id);
    calculation = 'full';
  } else if (run.status === 'APPROVED' && toPush.length) {
    await calculatePayrollRun(run.id, { onlyEmployeeIds: toPush.map((s) => s.employeeId) });
    calculation = 'pushed-only';
  }

  await audit({
    companyId,
    entityType: 'PayrollRun',
    entityId: run.id,
    entityRef: `${year}-${String(month).padStart(2, '0')}`,
    action: 'PUSH_FROM_ATTENDANCE',
    actor: { userId, source: 'user' },
    after: { pushed: toPush.length, notVerified, calculation },
    remark: `${toPush.length} verified employee(s) pushed from Monthly Attendance${notVerified ? `, ${notVerified} not verified left out` : ''}`,
  });

  const parts = [
    toPush.length ? `${toPush.length} verified employee(s) pushed to Salary Processing` : 'No new verified employees to push',
    notVerified ? `${notVerified} not verified, left out` : null,
    run.status === 'LOCKED' || run.status === 'POSTED' ? `the payroll run is ${run.status.toLowerCase()}, so it was not recalculated` : null,
  ].filter(Boolean);

  return NextResponse.json({
    message: parts.join('; ') + '.',
    runId: run.id,
    year,
    month,
    pushed: toPush.length,
    alreadyPushed,
    notVerified,
    calculation,
  });
}
