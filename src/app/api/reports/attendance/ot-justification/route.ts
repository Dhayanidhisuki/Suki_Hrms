/**
 * GET /api/reports/attendance/ot-justification?year=X&month=Y
 *     or ?period=week|day&from=&to= — the grid then has one column per day in the range.
 *
 * OT Justification Comparison (KUN "OT Justification Comparison" format):
 * per-employee day-grid of attendance codes (P, OOD, CO, CL, EL, WO, LOP…)
 * for the month with each day's approved OT hours, department roll-ups and
 * totals — the justification sheet for overtime worked.
 */

import { cycleRuleForCompany } from '@/lib/salaryCycleDb';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { EMP_ID_LABEL } from '@/lib/employeeId';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { loadPaidOtDayKeys } from '@/lib/payroll/paidOtDays';
import { arrangeTable, screenTablesFrom } from '@/lib/reportExportOrder';
import { isPeriodError, isoOf, parseReportPeriod } from '@/lib/reportPeriod';

/**
 * Short day codes shown in the grid (the page colours and explains them):
 * P present · HD half day · OD on duty · WO weekly off · H holiday · LOP loss
 * of pay · A absent · MP missing punch · CL / EL / CO / L leave (casual,
 * earned, comp-off, other) · PM permission.
 */
const STATUS_CODE: Record<string, string> = {
  present: 'P', halfday: 'HD', onduty: 'OD', weeklyoff: 'WO', holiday: 'H', lop: 'LOP', absent: 'A', missingpunch: 'MP', permission: 'PM',
};

function leaveCode(code: string, name: string): string {
  const c = code.toUpperCase();
  if (/^CL/.test(c) || /casual/i.test(name)) return 'CL';
  if (/^(EL|PL)/.test(c) || /earned|privilege/i.test(name)) return 'EL';
  if (/^CO/.test(c) || /comp/i.test(name)) return 'CO';
  return 'L';
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'workforce.attendance.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { searchParams } = new URL(request.url);
  const format = searchParams.get('format');
  const per = parseReportPeriod(searchParams, await cycleRuleForCompany(scope.companyId));
  if (isPeriodError(per)) return NextResponse.json({ error: per.error }, { status: 400 });
  if (!per) return NextResponse.json({ error: 'year and month are required' }, { status: 400 });
  const { year, month, start, end } = per;
  const dayCount = per.days;
  // One grid column per calendar day in the period (1st..last of a month, or the week / day picked).
  const dayDates = Array.from({ length: dayCount }, (_, i) => isoOf(new Date(+start + i * 86_400_000)));
  const dayIndex = (d: Date) => Math.round((+new Date(d) - +start) / 86_400_000) + 1;

  const [days, employees, leaves] = await Promise.all([
    prisma.dailyAttendance.findMany({
      where: { employee: { companyId: scope.companyId, deletedAt: null }, date: { gte: start, lte: end } },
      select: { employeeId: true, date: true, status: true, otMinutesApproved: true },
    }),
    prisma.employee.findMany({
      where: { companyId: scope.companyId, deletedAt: null, status: 'active' },
      select: {
        id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true,
        jobInfos: { where: { effectiveTo: null }, take: 1, select: { department: { select: { name: true } } } },
      },
      orderBy: { employeeCode: 'asc' },
    }),
    prisma.leaveApplication.findMany({
      where: { companyId: scope.companyId, status: 'approved', fromDate: { lte: end }, toDate: { gte: start } },
      select: { employeeId: true, fromDate: true, toDate: true, leaveMaster: { select: { code: true, name: true } } },
    }),
  ]);

  // employeeId → yyyy-mm-dd → leave code, so a 'Leave' day shows CL / EL / CO instead of a bare status.
  const leaveOn = new Map<number, Map<string, string>>();
  for (const l of leaves) {
    const code = leaveCode(l.leaveMaster.code, l.leaveMaster.name);
    const m = leaveOn.get(l.employeeId) ?? new Map<string, string>();
    for (let t = Math.max(+l.fromDate, +start); t <= Math.min(+l.toDate, +end); t += 86_400_000) m.set(new Date(t).toISOString().slice(0, 10), code);
    leaveOn.set(l.employeeId, m);
  }

  // OT hours count only the days payroll pays OT on (approved, settled as OT,
  // OT-eligible or converted) — see paidOtDays.ts.
  const paidOt = await loadPaidOtDayKeys(employees.map((e) => e.id), start, per.endExclusive);

  // employeeId → day → { code, otHours }
  const byEmp = new Map<number, Map<number, { code: string; otHours: number }>>();
  for (const d of days) {
    const m = byEmp.get(d.employeeId) ?? new Map<number, { code: string; otHours: number }>();
    const st = d.status.toLowerCase();
    const code = st === 'leave' ? leaveOn.get(d.employeeId)?.get(new Date(d.date).toISOString().slice(0, 10)) ?? 'L' : STATUS_CODE[st] ?? d.status.slice(0, 2).toUpperCase();
    const paid = paidOt.has(`${d.employeeId}|${new Date(d.date).toISOString().slice(0, 10)}`);
    m.set(dayIndex(d.date), { code, otHours: paid ? (d.otMinutesApproved ?? 0) / 60 : 0 });
    byEmp.set(d.employeeId, m);
  }

  const rows = employees.map((e) => {
    const grid = byEmp.get(e.id);
    const dayCells: Array<{ code: string | null; otHours: number | null }> = [...Array(dayCount)].map((_, i) => {
      const cell = grid?.get(i + 1);
      return cell ? { code: cell.code, otHours: cell.otHours } : { code: null, otHours: null };
    });
    const otHours = dayCells.reduce((s, c) => s + (c.otHours ?? 0), 0);
    return {
      id: e.id,
      employeeCode: e.oldEmployeeCode ?? e.employeeCode,
      employeeName: `${e.firstName} ${e.lastName}`.trim(),
      department: e.jobInfos[0]?.department?.name ?? null,
      dayCells,
      totalOtHours: Math.round(otHours * 100) / 100,
      presentDays: dayCells.reduce((n, c) => n + (c.code === 'P' || c.code === 'OD' ? 1 : c.code === 'HD' ? 0.5 : 0), 0),
      lopDays: dayCells.filter((c) => c.code === 'LOP' || c.code === 'A').length,
      weekOffDays: dayCells.filter((c) => c.code === 'WO' || c.code === 'H').length,
      leaveDays: dayCells.filter((c) => c.code === 'CL' || c.code === 'EL' || c.code === 'CO' || c.code === 'L').length,
    };
  });

  const byDept = new Map<string, { employees: number; otHours: number }>();
  for (const r of rows) {
    const d = r.department ?? 'Unassigned';
    const g = byDept.get(d) ?? { employees: 0, otHours: 0 };
    g.employees += 1; g.otHours += r.totalOtHours;
    byDept.set(d, g);
  }
  const departmentSummary = [...byDept.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([dept, g], i) => ({
    id: i, department: dept, employees: g.employees, otHours: Math.round(g.otHours * 100) / 100,
  }));

  if (format === 'csv') {
    const head = [EMP_ID_LABEL, 'Employee', 'Department', ...dayDates.map((d) => `${Number(d.slice(8, 10))}`), 'OT Hrs', 'P', 'LOP', 'WO/H', 'Leave'];
    const body = rows.map((r) => [
      r.employeeCode, r.employeeName, r.department ?? '',
      ...r.dayCells.map((c) => (c.code ? (c.otHours ? `${c.code}(${c.otHours.toFixed(1)})` : c.code) : '')),
      r.totalOtHours, r.presentDays, r.lopDays, r.weekOffDays, r.leaveDays,
    ]);
    // Same column order / hidden columns as the table on screen (?cols=); unchanged without it.
    const out = arrangeTable(head, body, screenTablesFrom(searchParams), { aliases: { Department: 'Dept' } });
    return new NextResponse([out.headers.join(','), ...out.rows.map((r) => r.join(','))].join('\n'), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="ot_justification_${per.isRange ? `${per.from}_to_${per.to}` : `${year}_${month}`}.csv"`,
        'X-Export-Count': String(rows.length),
      },
    });
  }

  return NextResponse.json({
    period: { year, month, mode: per.mode, from: per.from, to: per.to, label: per.label },
    dayCount,
    dayDates,
    rows,
    departmentSummary,
    totals: { employees: rows.length, otHours: Math.round(rows.reduce((s, r) => s + r.totalOtHours, 0) * 100) / 100 },
  });
}
