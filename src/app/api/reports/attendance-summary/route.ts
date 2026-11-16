/**
 * GET /api/reports/attendance-summary?year=X&month=Y
 *
 * Company-level attendance summary report — totals by status, LOP,
 * OT, late, early-out. Supports CSV export via ?format=csv.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { empId, EMP_ID_LABEL } from '@/lib/employeeId';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { employeeOrgWhere, parseOrgFilter } from '@/lib/dashboardOrgFilter';
import type { Prisma } from '@prisma/client';
import { loadLateAfterGrace } from '@/lib/lateGrace';
import { arrangeTable, screenTablesFrom } from '@/lib/reportExportOrder';

const DAY = 86400000;

/** ?from=&to= → UTC-day bounds (to capped at today), or null. */
function parseDayRange(from: string | null, to: string | null) {
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  if (!from || !to || !iso.test(from) || !iso.test(to)) return null;
  let start = new Date(`${from}T00:00:00Z`);
  let end = new Date(`${to}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;
  if (start > end) [start, end] = [end, start];
  const now = new Date();
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  if (end > today) end = today;
  if (start > end) start = end;
  return { start, end };
}

/**
 * The monthly report's shape, aggregated from DailyAttendance over
 * [start, end]: Absent days (½ per half day), LOP days, payable = days in
 * range − absent − LOP (the monthly summary's own definition), and the OT /
 * late / early-out minutes recorded on those days.
 */
async function rangeReport(companyId: number, start: Date, end: Date, org: Prisma.EmployeeWhereInput, afterGrace: boolean) {
  const rows = await prisma.dailyAttendance.findMany({
    where: { date: { gte: start, lte: end }, employee: { companyId, deletedAt: null, ...org } },
    select: {
      employeeId: true, date: true, status: true, lateMinutes: true, earlyOutMinutes: true, otMinutesCalculated: true, shiftMasterId: true,
      employee: {
        select: {
          employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true,
          jobInfos: { where: { effectiveTo: null }, take: 1, select: { department: { select: { name: true } } } },
        },
      },
    },
  });
  const days = Math.round((end.getTime() - start.getTime()) / DAY) + 1;
  // ?late=afterGrace: late-in after the shift grace (same rule as LOM and the
  // Attendance Statement). Without it the raw minutes are kept — the HR
  // dashboard reads this endpoint and is deliberately left unchanged.
  const graceRule = afterGrace ? await loadLateAfterGrace(companyId, rows) : null;
  const lateShown = (r: (typeof rows)[number]) => (graceRule ? graceRule(r) : Number(r.lateMinutes ?? 0));
  type Acc = { code: string; oldCode: string | null; name: string; dept: string; absent: number; lop: number; ot: number; late: number; early: number };
  const byEmp = new Map<number, Acc>();
  for (const r of rows) {
    const e = byEmp.get(r.employeeId) ?? {
      code: r.employee.employeeCode,
      oldCode: r.employee.oldEmployeeCode,
      name: `${r.employee.firstName} ${r.employee.lastName ?? ''}`.trim(),
      dept: r.employee.jobInfos[0]?.department?.name ?? 'Unknown',
      absent: 0, lop: 0, ot: 0, late: 0, early: 0,
    };
    if (r.status === 'Absent') e.absent += 1;
    else if (r.status === 'HalfDay') e.absent += 0.5;
    else if (r.status === 'LOP') e.lop += 1;
    e.ot += Number(r.otMinutesCalculated ?? 0);
    e.late += lateShown(r);
    e.early += Number(r.earlyOutMinutes ?? 0);
    byEmp.set(r.employeeId, e);
  }
  const employees = [...byEmp.values()].map((e) => {
    const payable = Math.max(0, days - e.absent - e.lop);
    return {
      employeeCode: e.code, oldEmployeeCode: e.oldCode, name: e.name, totalWorkingDays: days, payableDays: payable, lopDays: e.lop, absentDays: e.absent,
      payableToDate: payable, otMinutes: e.ot, lateMinutes: e.late, earlyOutMinutes: e.early, status: 'DAILY',
    };
  });
  const sum = (f: (x: (typeof employees)[number]) => number) => employees.reduce((s, x) => s + f(x), 0);
  const byDept = new Map<string, { count: number; lopDays: number; otMinutes: number; lateMinutes: number }>();
  for (const e of byEmp.values()) {
    const d = byDept.get(e.dept) ?? { count: 0, lopDays: 0, otMinutes: 0, lateMinutes: 0 };
    d.count++; d.lopDays += e.lop; d.otMinutes += e.ot; d.lateMinutes += e.late;
    byDept.set(e.dept, d);
  }
  return {
    period: {
      year: end.getUTCFullYear(), month: end.getUTCMonth() + 1, calendarDays: days, daysElapsed: days,
      from: start.toISOString().slice(0, 10), to: end.toISOString().slice(0, 10),
    },
    headcount: employees.length,
    totals: {
      headcount: employees.length,
      absentDays: sum((e) => e.absentDays), payableToDate: sum((e) => e.payableDays), personDaysToDate: employees.length * days,
      totalWorkingDays: employees.length * days, payableDays: sum((e) => e.payableDays), lopDays: sum((e) => e.lopDays),
      otMinutesTotal: sum((e) => e.otMinutes), lateMinutesTotal: sum((e) => e.lateMinutes), earlyOutMinutesTotal: sum((e) => e.earlyOutMinutes),
      permissionHours: 0, permissionExcessHours: 0, holidayWorkedDays: 0,
    },
    statusCounts: { DAILY: employees.length },
    byDepartment: [...byDept.entries()].map(([department, d]) => ({ department, ...d })),
    employees,
  };
}

type CsvEmployee = {
  employeeCode: string; oldEmployeeCode?: string | null; name: string; totalWorkingDays: number; payableDays: number;
  absentDays: number; lopDays: number; otMinutes: number; lateMinutes: number; earlyOutMinutes: number; status: string;
};

/** The per-employee CSV — same file for a month or a week / day range. */
function csvResponse(employees: CsvEmployee[], searchParams: URLSearchParams, fileName: string) {
  // Absent days are unpaid too (payable = days − absent − LOP), so the file
  // carries Absent and the total Unpaid days — LOP alone understated them.
  const headers = [EMP_ID_LABEL, 'Name', 'Working Days', 'Payable Days', 'Absent Days', 'LOP Days', 'Unpaid Days', 'OT Min', 'Late Min', 'Early Out Min', 'Status'];
  const rows = employees.map((e) => [
    empId(e), `"${e.name}"`, String(e.totalWorkingDays), String(e.payableDays), String(e.absentDays),
    String(e.lopDays), String(Number(e.absentDays) + Number(e.lopDays)), String(e.otMinutes), String(e.lateMinutes), String(e.earlyOutMinutes), e.status,
  ]);
  // Same column order / hidden columns as the table on screen (?cols=); unchanged without it.
  const out = arrangeTable(headers, rows, screenTablesFrom(searchParams), {
    aliases: { 'Working Days': 'WD', 'Payable Days': 'PD', 'LOP Days': 'LOP', 'OT Min': 'OT', 'Late Min': 'Late' },
  });
  const csv = [out.headers.join(','), ...out.rows.map((r) => r.join(','))].join('\n');
  return new NextResponse(csv, {
    headers: { 'Content-Type': 'text/csv', 'Content-Disposition': `attachment; filename="${fileName}"` },
  });
}

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'workforce.attendance.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { searchParams } = new URL(request.url);
  const afterGrace = searchParams.get('late') === 'afterGrace';
  const year = parseInt(searchParams.get('year') ?? '0');
  const month = parseInt(searchParams.get('month') ?? '0');
  const format = searchParams.get('format');

  // Optional ?from=&to= (YYYY-MM-DD, the dashboard's date range): the same
  // response shape built from daily attendance for exactly those days, so a
  // range need not be a whole processed month. Absent → monthly, as before.
  const range = parseDayRange(searchParams.get('from'), searchParams.get('to'));
  if (range) {
    const report = await rangeReport(scope.companyId, range.start, range.end, employeeOrgWhere(parseOrgFilter(searchParams)), afterGrace);
    if (format === 'csv') return csvResponse(report.employees, searchParams, `attendance_${report.period.from}_to_${report.period.to}.csv`);
    return NextResponse.json(report);
  }

  if (!year || !month) {
    return NextResponse.json({ error: 'year and month are required' }, { status: 400 });
  }

  const summaries = await prisma.monthlyAttendanceSummary.findMany({
    where: {
      year, month,
      employee: { companyId: scope.companyId, deletedAt: null },
    },
    include: {
      employee: {
        select: {
          employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true,
          jobInfos: { where: { effectiveTo: null }, take: 1, select: { department: { select: { name: true } } } },
        },
      },
    },
  });

  // Period window. MonthlyAttendanceSummary.totalWorkingDays is the calendar
  // length of the month and payableDays = calendar − absent − LOP, so for the
  // current month every future day reads as payable. `daysElapsed` lets the
  // dashboard show payable-to-date instead: days up to and including today
  // (UTC) for the current month, the whole month for a past one, 0 for future.
  const calendarDays = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const today = new Date();
  const curY = today.getUTCFullYear();
  const curM = today.getUTCMonth() + 1;
  const daysElapsed =
    year < curY || (year === curY && month < curM) ? calendarDays
      : year === curY && month === curM ? Math.min(calendarDays, today.getUTCDate())
        : 0;

  const payableToDateOf = (s: (typeof summaries)[number]) => {
    const notPayable = s.totalWorkingDays - Number(s.payableDays);
    return Math.max(0, Math.min(daysElapsed, s.totalWorkingDays) - notPayable);
  };

  // ?late=afterGrace: late-in after the shift grace, summed from the days (the
  // stored summary total adds up raw late minutes) — same figure as the
  // Attendance Statement. Without it the stored raw total is used, so the HR
  // dashboard that also reads this endpoint is unchanged.
  const lateDays = !afterGrace ? [] : await prisma.dailyAttendance.findMany({
    where: {
      employeeId: { in: summaries.map((s) => s.employeeId) },
      date: { gte: new Date(Date.UTC(year, month - 1, 1)), lt: new Date(Date.UTC(year, month, 1)) },
      lateMinutes: { gt: 0 },
    },
    select: { employeeId: true, date: true, lateMinutes: true, shiftMasterId: true },
  });
  const lateShown = await loadLateAfterGrace(scope.companyId, lateDays);
  const lateByEmp = new Map<number, number>();
  for (const d of lateDays) lateByEmp.set(d.employeeId, (lateByEmp.get(d.employeeId) ?? 0) + lateShown(d));
  const lateOf = (s: (typeof summaries)[number]) => (afterGrace ? lateByEmp.get(s.employeeId) ?? 0 : Number(s.lateMinutesTotal ?? 0));

  const statusCounts: Record<string, number> = {};
  for (const s of summaries) statusCounts[s.status] = (statusCounts[s.status] ?? 0) + 1;

  const totals = summaries.reduce(
    (acc, s) => {
      acc.absentDays += Number(s.absentDays);
      acc.payableToDate += payableToDateOf(s);
      acc.personDaysToDate += Math.min(daysElapsed, s.totalWorkingDays);
      acc.totalWorkingDays += s.totalWorkingDays;
      acc.payableDays += Number(s.payableDays);
      acc.lopDays += Number(s.lopDays);
      acc.otMinutesTotal += Number(s.otMinutesTotal ?? 0);
      acc.lateMinutesTotal += lateOf(s);
      acc.earlyOutMinutesTotal += Number(s.earlyOutMinutesTotal ?? 0);
      acc.permissionHours += Number(s.permissionHours ?? 0);
      acc.permissionExcessHours += Number(s.permissionExcessHours ?? 0);
      acc.holidayWorkedDays += Number(s.holidayWorkedDays ?? 0);
      return acc;
    },
    { absentDays: 0, payableToDate: 0, personDaysToDate: 0, totalWorkingDays: 0, payableDays: 0, lopDays: 0, otMinutesTotal: 0, lateMinutesTotal: 0, earlyOutMinutesTotal: 0, permissionHours: 0, permissionExcessHours: 0, holidayWorkedDays: 0 }
  );

  // By department.
  const byDept = new Map<string, { count: number; lopDays: number; otMinutes: number; lateMinutes: number }>();
  for (const s of summaries) {
    const dept = s.employee.jobInfos[0]?.department?.name ?? 'Unknown';
    const existing = byDept.get(dept) ?? { count: 0, lopDays: 0, otMinutes: 0, lateMinutes: 0 };
    existing.count++;
    existing.lopDays += Number(s.lopDays);
    existing.otMinutes += Number(s.otMinutesTotal ?? 0);
    existing.lateMinutes += lateOf(s);
    byDept.set(dept, existing);
  }

  const report = {
    period: { year, month, calendarDays, daysElapsed },
    headcount: summaries.length,
    totals: { ...totals, headcount: summaries.length },
    statusCounts,
    byDepartment: Array.from(byDept.entries()).map(([dept, data]) => ({ department: dept, ...data })),
    employees: summaries.map((s) => ({
      employeeCode: s.employee.employeeCode,
      oldEmployeeCode: s.employee.oldEmployeeCode,
      name: `${s.employee.firstName} ${s.employee.lastName}`.trim(),
      totalWorkingDays: s.totalWorkingDays,
      payableDays: Number(s.payableDays),
      lopDays: Number(s.lopDays),
      absentDays: Number(s.absentDays),
      payableToDate: payableToDateOf(s),
      otMinutes: Number(s.otMinutesTotal ?? 0),
      lateMinutes: lateOf(s),
      earlyOutMinutes: Number(s.earlyOutMinutesTotal ?? 0),
      status: s.status,
    })),
  };

  if (format === 'csv') return csvResponse(report.employees, searchParams, `attendance_${year}_${month}.csv`);

  return NextResponse.json(report);
}
