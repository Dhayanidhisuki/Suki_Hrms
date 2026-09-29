/**
 * GET /api/compliance/asi-return?financialYear=2026
 *
 * Annual Survey of Industries return figures (KUN "ASI RETURN" format) per
 * month: number of working days, male/female workers on the first and last
 * day of the month, mandays worked, absent days and trainees on roll.
 * Derived from DailyAttendance + Employee (gender from PersonalDetails,
 * trainee from the JobInfo employee type).
 *
 * Contract-worker and office-staff classifications are not in the sample's
 * derivable data — noted for the client's classification rules.
 */

import { NextRequest, NextResponse } from 'next/server';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { prisma } from '@/lib/prisma';

const FY_MONTHS = [4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3];
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'employee.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { searchParams } = new URL(request.url);
  const fy = parseInt(searchParams.get('financialYear') ?? '0') || new Date().getUTCFullYear();

  const [employees, exits, attendance, currentJobs] = await Promise.all([
    prisma.employee.findMany({
      where: { companyId: scope.companyId, deletedAt: null },
      select: {
        id: true,
        personalDetails: { select: { gender: true } },
        jobInfos: { orderBy: { effectiveFrom: 'asc' }, take: 1, select: { joinDate: true, effectiveFrom: true } },
      },
    }),
    prisma.exitInterview.findMany({ where: { employee: { companyId: scope.companyId } }, select: { employeeId: true, exitDate: true } }),
    prisma.dailyAttendance.findMany({
      where: { employee: { companyId: scope.companyId }, date: { gte: new Date(Date.UTC(fy, 3, 1)), lte: new Date(Date.UTC(fy + 1, 2, 31, 23, 59, 59)) } },
      select: { date: true, status: true },
    }),
    prisma.jobInfo.findMany({
      where: { employee: { companyId: scope.companyId, deletedAt: null }, effectiveTo: null },
      select: { employeeId: true, employeeType: { select: { name: true } } },
    }),
  ]);

  const joinDate = (e: (typeof employees)[number]) => e.jobInfos[0]?.joinDate ?? e.jobInfos[0]?.effectiveFrom ?? null;
  const exitByEmp = new Map(exits.map((e) => [e.employeeId, e.exitDate]));
  const genderOf = (e: (typeof employees)[number]) => (e.personalDetails?.gender ?? 'unknown').toLowerCase();
  const typeByEmp = new Map(currentJobs.map((j) => [j.employeeId, j.employeeType?.name ?? '']));
  const isTrainee = (e: (typeof employees)[number]) => /trainee/i.test(typeByEmp.get(e.id) ?? '');

  const fyMonths = FY_MONTHS.map((m) => ({ year: m >= 4 ? fy : fy + 1, month: m }));
  const attByMonth = new Map<string, { days: Set<string>; present: number; absent: number }>();
  for (const a of attendance) {
    const d = new Date(a.date);
    const key = `${d.getUTCFullYear()}-${d.getUTCMonth() + 1}`;
    const m = attByMonth.get(key) ?? { days: new Set<string>(), present: 0, absent: 0 };
    m.days.add(d.toISOString().slice(0, 10));
    if (a.status === 'present' || a.status === 'onduty' || a.status === 'halfday') m.present += 1;
    if (a.status === 'absent' || a.status === 'lop') m.absent += 1;
    attByMonth.set(key, m);
  }

  const months = fyMonths.map(({ year, month }, i) => {
    const firstDay = new Date(Date.UTC(year, month - 1, 1));
    const lastDay = new Date(Date.UTC(year, month, 0, 23, 59, 59));
    const onRoll = (bound: Date, gender: 'male' | 'female') =>
      employees.filter((e) => {
        const j = joinDate(e);
        const x = exitByEmp.get(e.id);
        return j && j <= bound && (!x || x > bound) && genderOf(e) === gender;
      }).length;
    const att = attByMonth.get(`${year}-${month}`);
    return {
      id: i,
      label: `${MONTH_NAMES[month - 1]} ${year}`,
      workingDays: att?.days.size ?? 0,
      maleFirstDay: onRoll(firstDay, 'male'),
      femaleFirstDay: onRoll(firstDay, 'female'),
      maleLastDay: onRoll(lastDay, 'male'),
      femaleLastDay: onRoll(lastDay, 'female'),
      mandays: att?.present ?? 0,
      absentDays: att?.absent ?? 0,
      traineesOnRoll: employees.filter((e) => {
        const j = joinDate(e);
        const x = exitByEmp.get(e.id);
        return j && j <= lastDay && (!x || x > lastDay) && isTrainee(e);
      }).length,
    };
  });

  return NextResponse.json({
    financialYear: fy,
    months,
    totals: {
      mandays: months.reduce((s, m) => s + m.mandays, 0),
      absentDays: months.reduce((s, m) => s + m.absentDays, 0),
    },
  });
}
