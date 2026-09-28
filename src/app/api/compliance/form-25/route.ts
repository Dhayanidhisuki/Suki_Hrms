/**
 * GET /api/compliance/form-25?year=&month=
 *   Muster Roll (Factories Act Form 25) — per-employee per-day attendance
 *   for one month: the statutory register grid. Data is the existing
 *   DailyAttendance rows (status codes render as the day cells).
 */

import { NextRequest, NextResponse } from 'next/server';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { prisma } from '@/lib/prisma';

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'workforce.attendance.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { searchParams } = new URL(request.url);
  const year = Number(searchParams.get('year'));
  const month = Number(searchParams.get('month'));
  if (!year || !month || month < 1 || month > 12) {
    return NextResponse.json({ error: 'year and month (1-12) are required' }, { status: 400 });
  }

  const start = new Date(Date.UTC(year, month - 1, 1));
  const end = new Date(Date.UTC(year, month, 0));

  const [days, employees] = await Promise.all([
    prisma.dailyAttendance.findMany({
      where: { employee: { companyId: scope.companyId, deletedAt: null }, date: { gte: start, lte: end } },
      select: { employeeId: true, date: true, status: true },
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
  const byEmp = new Map<number, Map<number, string>>();
  for (const d of days) {
    const m = byEmp.get(d.employeeId) ?? new Map<number, string>();
    m.set(new Date(d.date).getUTCDate(), d.status);
    byEmp.set(d.employeeId, m);
  }

  return NextResponse.json({
    year, month, dayCount,
    rows: employees.map((e) => ({
      id: e.id,
      employeeCode: e.oldEmployeeCode ?? e.employeeCode,
      employeeName: `${e.firstName} ${e.lastName}`.trim(),
      department: e.jobInfos[0]?.department?.name ?? null,
      designation: e.jobInfos[0]?.designation?.name ?? null,
      days: Object.fromEntries([...Array(dayCount)].map((_, i) => [i + 1, byEmp.get(e.id)?.get(i + 1) ?? null])),
      totals: {
        present: [...(byEmp.get(e.id)?.values() ?? [])].filter((s) => s === 'present' || s === 'onduty').length,
        absent: [...(byEmp.get(e.id)?.values() ?? [])].filter((s) => s === 'absent').length,
        leave: [...(byEmp.get(e.id)?.values() ?? [])].filter((s) => s?.startsWith('leave') || s === 'lop').length,
      },
    })),
  });
}
