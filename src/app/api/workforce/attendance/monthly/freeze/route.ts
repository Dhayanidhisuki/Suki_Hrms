/**
 * POST /api/workforce/attendance/monthly/freeze
 * Body: { year, month, employeeId?, preview? }
 *
 * Locks a finalized month against further edits. Manual for Phase 1 — an
 * authorized HR user does it directly. Only FINALIZED months can be frozen.
 *
 * Days that are over and have no record are filled in first — LOP, or weekly
 * off / holiday — so no blank day is paid (2026-11-25, employedDays.ts). Days
 * still to come stay empty: a month frozen before its end pays them.
 * preview: true changes nothing and lists who gets LOP.
 *
 * Freezing also auto-triggers Payroll: any PayrollRun for this
 * company/year/month still in DRAFT or CALCULATED (i.e. not yet APPROVED/
 * LOCKED — see PayrollRun.status comment in prisma/schema.prisma) is
 * recalculated via calculatePayrollRun so per-employee HOLD lines that
 * existed only because attendance wasn't finalized yet clear automatically,
 * without a separate manual "Calculate" click. Runs already APPROVED/LOCKED
 * are never touched.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { checkDesk } from '@/lib/monthClose/server';
import { calculatePayrollRun } from '@/lib/payrollCalculation';
import { getPayrollMonthLock } from '@/lib/attendanceFreeze';
import { refreshMonthlySummary } from '@/lib/biometricConversion';
import { fillBlankDays, findBlankDays } from '@/lib/blankDays';
import { dayBefore } from '@/lib/employedDays';
import { salaryCycle } from '@/lib/salaryCycle';
import { cycleRuleForCompany } from '@/lib/salaryCycleDb';

export async function POST(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'workforce.attendance.edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const deskErr = await checkDesk(request, scope.companyId, 'freeze');
  if (deskErr) return deskErr;

  const body = await request.json().catch(() => null);
  const year = Number(body?.year);
  const month = Number(body?.month);
  const employeeIdFilter = body?.employeeId ? Number(body.employeeId) : undefined;

  if (!year || !month) {
    return NextResponse.json({ error: 'year and month are required' }, { status: 400 });
  }

  const where = {
    year,
    month,
    status: 'FINALIZED',
    employee: { companyId: scope.companyId, deletedAt: null },
    ...(employeeIdFilter ? { employeeId: employeeIdFilter } : {}),
  };

  // Attendance payroll already took for an employee is not touched.
  const [finalized, payrollLock, rule] = await Promise.all([
    prisma.monthlyAttendanceSummary.findMany({ where, select: { employeeId: true } }),
    getPayrollMonthLock(scope.companyId, year, month),
    cycleRuleForCompany(scope.companyId),
  ]);
  const open = payrollLock?.all ? [] : finalized.map((s) => s.employeeId).filter((id) => !payrollLock?.lines.has(id));
  const lastOver = dayBefore(new Date());
  const blank = await findBlankDays(scope.companyId, salaryCycle(year, month, rule), open, () => lastOver);
  const lopEmployees = blank.filter((e) => e.lop > 0);
  const lopDays = lopEmployees.reduce((sum, e) => sum + e.lop, 0);

  if (body?.preview === true) {
    return NextResponse.json({
      freezing: finalized.length,
      lopDays,
      employees: lopEmployees.map((e) => ({
        employeeId: e.employeeId,
        empId: e.empId,
        name: e.name,
        dates: e.days.filter((d) => d.status === 'LOP').map((d) => d.iso),
      })),
    });
  }

  const userId = Number(request.headers.get('x-user-id')) || null;
  for (const e of blank) {
    await fillBlankDays(e.employeeId, e.days, userId, 'system_freeze');
  }
  // Every open employee, not only those filled: a month finalised before the
  // employed-days rule still carries its old payable days.
  for (const id of open) {
    await refreshMonthlySummary(id, year, month);
  }

  const result = await prisma.monthlyAttendanceSummary.updateMany({
    where,
    data: { status: 'FROZEN', frozenAt: new Date() },
  });

  let payrollRecalculated = false;
  if (result.count > 0) {
    const recalculableRuns = await prisma.payrollRun.findMany({
      where: { companyId: scope.companyId, year, month, status: { in: ['DRAFT', 'CALCULATED'] } },
      select: { id: true },
    });
    for (const run of recalculableRuns) {
      await calculatePayrollRun(run.id);
      payrollRecalculated = true;
    }
  }

  return NextResponse.json({
    message: `Froze ${result.count} record(s)${lopDays ? `; ${lopDays} day(s) with no record marked LOP for ${lopEmployees.length} employee(s)` : ''}`,
    payrollRecalculated,
    lopDays,
  });
}
