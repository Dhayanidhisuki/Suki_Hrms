/**
 * GET /api/compliance/form-25?year=&month=[&format=csv]
 *   Muster Roll (Factories Act Form 25, Rules 77(4)/103) — per-employee
 *   per-day register grid for one month: shift times, a day cell per
 *   calendar date carrying status + hours worked (incl. OT), and totals.
 *   format=csv emits the register with daily-hours columns 1..N.
 */

import { NextRequest, NextResponse } from 'next/server';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { prisma } from '@/lib/prisma';
import { empId } from '@/lib/employeeId';

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'workforce.attendance.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { searchParams } = new URL(request.url);
  const year = Number(searchParams.get('year'));
  const month = Number(searchParams.get('month'));
  const format = searchParams.get('format');
  if (!year || !month || month < 1 || month > 12) {
    return NextResponse.json({ error: 'year and month (1-12) are required' }, { status: 400 });
  }

  const start = new Date(Date.UTC(year, month - 1, 1));
  const end = new Date(Date.UTC(year, month, 0));

  const [days, employees] = await Promise.all([
    prisma.dailyAttendance.findMany({
      where: { employee: { companyId: scope.companyId, deletedAt: null }, date: { gte: start, lte: end } },
      select: {
        employeeId: true, date: true, status: true, workingMinutes: true,
        otMinutesCalculated: true, otMinutesApproved: true,
        shiftMaster: { select: { startTime: true, endTime: true, breakMinutes: true } },
      },
    }),
    prisma.employee.findMany({
      where: { companyId: scope.companyId, deletedAt: null, status: 'active' },
      select: {
        id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true,
        jobInfos: { where: { effectiveTo: null }, take: 1, select: { department: { select: { name: true } }, designation: { select: { name: true } } } },
      },
      orderBy: { employeeCode: 'asc' },
    }),
  ]);

  const dayCount = end.getUTCDate();
  type DayCell = { status: string; hours: number; startTime: string | null; endTime: string | null; restMinutes: number | null };
  const byEmp = new Map<number, Map<number, DayCell>>();
  for (const d of days) {
    const m = byEmp.get(d.employeeId) ?? new Map<number, DayCell>();
    const ot = d.otMinutesApproved ?? d.otMinutesCalculated ?? 0;
    m.set(new Date(d.date).getUTCDate(), {
      status: d.status,
      hours: Math.round((d.workingMinutes + ot) / 6) / 10,
      startTime: d.shiftMaster?.startTime ?? null,
      endTime: d.shiftMaster?.endTime ?? null,
      restMinutes: d.shiftMaster?.breakMinutes ?? null,
    });
    byEmp.set(d.employeeId, m);
  }

  const WORKED = new Set(['present', 'onduty', 'halfday']);
  const rows = employees.map((e) => {
    const empDays = byEmp.get(e.id) ?? new Map<number, DayCell>();
    const cells = Object.fromEntries([...Array(dayCount)].map((_, i) => [i + 1, empDays.get(i + 1) ?? null]));
    const vals = [...empDays.values()];
    const daysWorked = vals.reduce((s, d) => s + (d.status === 'halfday' ? 0.5 : WORKED.has(d.status) ? 1 : 0), 0);
    const first = empDays.values().next().value;
    return {
      id: e.id,
      employeeCode: empId(e),
      employeeName: `${e.firstName} ${e.lastName}`.trim(),
      department: e.jobInfos[0]?.department?.name ?? null,
      designation: e.jobInfos[0]?.designation?.name ?? null,
      // Form-25 header fields: shift window + rest interval (first day's
      // snapshot — shifts vary per day but the register takes one).
      workCommences: first?.startTime ?? null,
      restIntervalMinutes: first?.restMinutes ?? null,
      workEnds: first?.endTime ?? null,
      days: cells,
      totals: {
        daysWorked,
        hoursWorked: Math.round(vals.reduce((s, d) => s + d.hours, 0) * 10) / 10,
        present: vals.filter((d) => d.status === 'present' || d.status === 'onduty').length,
        absent: vals.filter((d) => d.status === 'absent').length,
        leave: vals.filter((d) => d.status.startsWith('leave') || d.status === 'lop').length,
      },
    };
  });

  if (format === 'csv') {
    const out: string[] = [
      `Form No. 25 — Muster Roll and Register of Compensatory Holidays`,
      `For the period ${MONTH_SHORT[month - 1]} ${year}`,
      ['S.No', 'Worker Identity No', 'Name of the Worker', 'Dept', 'Shift In', 'Shift Out',
        ...[...Array(dayCount)].map((_, i) => `Day ${i + 1}`), 'Total Days Worked', 'Total Hours Worked'].join(','),
    ];
    rows.forEach((r, i) => {
      out.push([
        i + 1, `"${r.employeeCode}"`, `"${r.employeeName}"`, `"${r.department ?? ''}"`,
        r.workCommences ?? '', r.workEnds ?? '',
        ...[...Array(dayCount)].map((_, d) => {
          const c = r.days[d + 1] as DayCell | null;
          return c ? `${c.status === 'present' || c.status === 'onduty' ? 'P' : c.status === 'halfday' ? '½P' : c.status === 'absent' ? 'A' : c.status === 'holiday' ? 'H' : c.status === 'weeklyoff' ? 'W' : 'L'} ${c.hours}h` : '';
        }),
        r.totals.daysWorked, r.totals.hoursWorked,
      ].join(','));
    });
    return new NextResponse(out.join('\n'), {
      headers: { 'Content-Type': 'text/csv', 'Content-Disposition': `attachment; filename="form-25-muster-${year}-${String(month).padStart(2, '0')}.csv"` },
    });
  }

  return NextResponse.json({ year, month, dayCount, rows });
}
