/**
 * GET /api/reports/exceptions?year=X&month=Y
 *
 * Exception report — payroll issues (HOLD, negative net, zero gross, high
 * deductions) AND the attendance issues that decide pay: leave still pending
 * in the month, missing-punch days (paid as absent), paid days that differ
 * from attendance, and people with attendance or a mid-month exit but no
 * payroll line. Supports CSV export via ?format=csv.
 *
 * `?period=week|day&from=&to=` shows only the day-level exceptions in that
 * range (pending leave, missing punch, leavers). Payroll-line and paid-days
 * checks are per month, so they are left out (`period.amountsMonthly`).
 */

import { cycleRuleForCompany } from '@/lib/salaryCycleDb';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { empId, EMP_ID_LABEL } from '@/lib/employeeId';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { isPeriodError, parseReportPeriod } from '@/lib/reportPeriod';
import { arrangeTable, screenTablesFrom } from '@/lib/reportExportOrder';

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'payroll.processing.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { searchParams } = new URL(request.url);
  const format = searchParams.get('format');

  const per = parseReportPeriod(searchParams, await cycleRuleForCompany(scope.companyId));
  if (isPeriodError(per)) return NextResponse.json({ error: per.error }, { status: 400 });
  if (!per) {
    return NextResponse.json({ error: 'year and month are required' }, { status: 400 });
  }
  const { year, month } = per;
  /** File-name part: "2026_11" for a month, "2026-11-09_to_2026-11-15" for a week / day. */
  const fileTag = per.isRange ? `${per.from}_to_${per.to}` : `${year}_${month}`;

  // A week / day looks up the payroll run of the month it starts in (for the
  // leaver and "already paid" checks) but does not need one to exist.
  const run = await prisma.payrollRun.findFirst({
    where: { companyId: scope.companyId, year, month },
  });
  if (!run && !per.isRange) return NextResponse.json({ error: 'No payroll run for this period' }, { status: 404 });

  const lines = !run ? [] : await prisma.payrollLine.findMany({
    where: { payrollRunId: run.id },
    include: {
      employee: { select: { employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true } },
    },
  });

  const exceptions: Array<{
    employeeCode: string;
    oldEmployeeCode: string | null;
    name: string;
    exceptionType: string;
    details: string;
    severity: 'ERROR' | 'WARNING';
  }> = [];

  // Payroll-line checks are monthly — skipped for a week or a day.
  for (const l of per.isRange ? [] : lines) {
    const empName = `${l.employee.firstName} ${l.employee.lastName ?? ''}`.trim();

    if (l.status === 'HOLD') {
      exceptions.push({
        employeeCode: l.employee.employeeCode, oldEmployeeCode: l.employee.oldEmployeeCode, name: empName,
        exceptionType: 'HOLD', details: l.holdReason ?? 'On hold', severity: 'ERROR',
      });
    }
    if (Number(l.netSalary) < 0) {
      exceptions.push({
        employeeCode: l.employee.employeeCode, oldEmployeeCode: l.employee.oldEmployeeCode, name: empName,
        exceptionType: 'NEGATIVE_NET', details: `Net salary is ${Number(l.netSalary).toFixed(2)}`, severity: 'ERROR',
      });
    }
    // A HOLD line is zeroed by the engine — reporting ZERO_GROSS as well
    // counted the same employee twice.
    if (Number(l.grossEarnings) === 0 && l.status !== 'HOLD') {
      exceptions.push({
        employeeCode: l.employee.employeeCode, oldEmployeeCode: l.employee.oldEmployeeCode, name: empName,
        exceptionType: 'ZERO_GROSS', details: 'Gross earnings are zero', severity: 'WARNING',
      });
    }
    // otherDeductionsTotal already includes LOM, LWF, health insurance and LIC
    // (payrollCalculation adds them into it) — adding them again double-counts.
    const totalDeductions = Number(l.pfEmployee) + Number(l.esiEmployee) + Number(l.professionalTax) +
      Number(l.tds) + Number(l.otherDeductionsTotal);
    if (Number(l.grossEarnings) > 0 && totalDeductions / Number(l.grossEarnings) > 0.5) {
      exceptions.push({
        employeeCode: l.employee.employeeCode, oldEmployeeCode: l.employee.oldEmployeeCode, name: empName,
        exceptionType: 'HIGH_DEDUCTIONS', details: `Deductions are ${((totalDeductions / Number(l.grossEarnings)) * 100).toFixed(1)}% of gross`, severity: 'WARNING',
      });
    }
  }

  // ── Attendance exceptions that decide pay ─────────────────────────────
  // Period bounds: the whole month, or the week / day picked (?from=&to=).
  const monthStart = per.start;
  const monthEnd = per.endExclusive;
  const finalised = !!run && ['APPROVED', 'LOCKED', 'POSTED'].includes(run.status);
  const empSel = { select: { id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true } } as const;
  const nameOf = (e: { firstName: string; lastName: string | null }) => `${e.firstName} ${e.lastName ?? ''}`.trim();
  const lineByEmp = new Map(lines.map((l) => [l.employeeId, l]));
  const [pendingLeaves, summaries, missingPunch, exits] = await Promise.all([
    prisma.leaveApplication.findMany({
      where: {
        employee: { companyId: scope.companyId, deletedAt: null },
        status: { startsWith: 'pending' },
        fromDate: { lt: monthEnd },
        toDate: { gte: monthStart },
      },
      select: { fromDate: true, toDate: true, numberOfDays: true, status: true, leaveMaster: { select: { code: true } }, employee: empSel },
    }),
    prisma.monthlyAttendanceSummary.findMany({
      where: { year, month, employee: { companyId: scope.companyId, deletedAt: null } },
      select: { employeeId: true, payableDays: true, status: true, employee: empSel },
    }),
    prisma.dailyAttendance.groupBy({
      by: ['employeeId'],
      where: { status: 'MissingPunch', date: { gte: monthStart, lt: monthEnd }, employee: { companyId: scope.companyId, deletedAt: null } },
      _count: { _all: true },
    }),
    prisma.exitInterview.findMany({
      where: { exitDate: { gte: monthStart, lt: monthEnd }, employee: { companyId: scope.companyId, deletedAt: null } },
      select: { exitDate: true, employee: empSel },
    }),
  ]);
  const ymd = (d: Date) => d.toISOString().slice(0, 10);
  for (const a of pendingLeaves) {
    exceptions.push({
      employeeCode: a.employee.employeeCode, oldEmployeeCode: a.employee.oldEmployeeCode, name: nameOf(a.employee),
      exceptionType: 'PENDING_LEAVE',
      details: `${a.leaveMaster.code} ${ymd(a.fromDate)}${+a.toDate !== +a.fromDate ? ` to ${ymd(a.toDate)}` : ''} (${Number(a.numberOfDays)} day) still ${a.status.replace('_', ' ')}${finalised ? ' — payroll is already ' + run?.status + '; these days were paid as absent/LOP' : ''}`,
      severity: finalised ? 'ERROR' : 'WARNING',
    });
  }
  // Monthly attendance vs payroll — skipped for a week or a day.
  for (const s of per.isRange ? [] : summaries) {
    const l = lineByEmp.get(s.employeeId);
    if (!l) {
      exceptions.push({
        employeeCode: s.employee.employeeCode, oldEmployeeCode: s.employee.oldEmployeeCode, name: nameOf(s.employee),
        exceptionType: 'NO_PAYROLL_LINE', details: `Attendance for the month exists (${Number(s.payableDays)} payable days, ${s.status}) but there is no payroll line`, severity: 'ERROR',
      });
    } else if (l.status !== 'HOLD' && Math.abs(Number(l.payableDays) - Number(s.payableDays)) > 0.01) {
      exceptions.push({
        employeeCode: s.employee.employeeCode, oldEmployeeCode: s.employee.oldEmployeeCode, name: nameOf(s.employee),
        exceptionType: 'PAID_DAYS_MISMATCH', details: `Payroll paid ${Number(l.payableDays)} days; attendance now shows ${Number(s.payableDays)}`, severity: 'ERROR',
      });
    }
  }
  const summaryEmp = new Set(summaries.map((s) => s.employeeId));
  for (const x of exits) {
    if (lineByEmp.has(x.employee.id) || summaryEmp.has(x.employee.id)) continue;
    exceptions.push({
      employeeCode: x.employee.employeeCode, oldEmployeeCode: x.employee.oldEmployeeCode, name: nameOf(x.employee),
      exceptionType: 'LEAVER_NOT_PAID', details: `Left on ${ymd(x.exitDate)} — no attendance and no payroll line for the month (settle through Full & Final)`, severity: 'WARNING',
    });
  }
  if (missingPunch.length) {
    const emps = await prisma.employee.findMany({ where: { id: { in: missingPunch.map((m) => m.employeeId) } }, select: empSel.select });
    const byId = new Map(emps.map((e) => [e.id, e]));
    for (const m of missingPunch) {
      const e = byId.get(m.employeeId);
      if (!e) continue;
      exceptions.push({
        employeeCode: e.employeeCode, oldEmployeeCode: e.oldEmployeeCode, name: nameOf(e),
        exceptionType: 'MISSING_PUNCH', details: `${m._count._all} missing-punch day(s) — counted as absent (unpaid) unless regularised`, severity: 'WARNING',
      });
    }
  }

  const report = {
    period: { year, month, mode: per.mode, from: per.from, to: per.to, label: per.label, amountsMonthly: per.isRange },
    runStatus: run?.status ?? null,
    totalLines: lines.length,
    totalExceptions: exceptions.length,
    errorCount: exceptions.filter((e) => e.severity === 'ERROR').length,
    warningCount: exceptions.filter((e) => e.severity === 'WARNING').length,
    exceptions,
  };

  if (format === 'csv') {
    const headers = [EMP_ID_LABEL, 'Name', 'Exception Type', 'Details', 'Severity'];
    const q = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const rows = exceptions.map((e) => [empId(e), q(e.name), e.exceptionType, q(e.details), e.severity]);
    // Same column order / hidden columns as the table on screen (?cols=); unchanged without it.
    const out = arrangeTable(headers, rows, screenTablesFrom(searchParams), { aliases: { 'Exception Type': 'Type' } });
    const csv = [out.headers.join(','), ...out.rows.map((r) => r.join(','))].join('\n');
    return new NextResponse(csv, {
      headers: { 'Content-Type': 'text/csv', 'Content-Disposition': `attachment; filename="exceptions_${fileTag}.csv"` },
    });
  }

  return NextResponse.json(report);
}
