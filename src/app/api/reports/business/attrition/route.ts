/**
 * GET /api/reports/business/attrition?financialYear=2026
 *
 * Monthly join/exit counts + attrition % over a financial year (Apr→Mar).
 * Joins come from Employee.joinDate; exits from ExitInterview.exitDate;
 * monthly headcount is derived from those two date series (employees joined
 * on or before month-end, minus those who exited on or before month-end).
 * Read-only — powers Reports > Business > Attrition.
 */

import { NextRequest, NextResponse } from 'next/server';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { prisma } from '@/lib/prisma';

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'employee.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { searchParams } = new URL(request.url);
  const fy = Number(searchParams.get('financialYear')) || new Date().getUTCFullYear();

  // Join date lives on JobInfo — the earliest job row is the hire date.
  const [employees, exits] = await Promise.all([
    prisma.employee.findMany({
      where: { companyId: scope.companyId, deletedAt: null },
      select: { jobInfos: { orderBy: { effectiveFrom: 'asc' }, take: 1, select: { joinDate: true, effectiveFrom: true } } },
    }),
    prisma.exitInterview.findMany({
      where: { employee: { companyId: scope.companyId } },
      select: { exitDate: true },
    }),
  ]);

  const joinDates = employees.map((e) => e.jobInfos[0]?.joinDate ?? e.jobInfos[0]?.effectiveFrom).filter((d): d is Date => !!d);
  const exitDates = exits.map((e) => e.exitDate);

  const fyMonths = [4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3].map((m) => ({ year: m >= 4 ? fy : fy + 1, month: m }));
  const monthName = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  const months = fyMonths.map(({ year, month }, i) => {
    const start = new Date(Date.UTC(year, month - 1, 1));
    const end = new Date(Date.UTC(year, month, 0, 23, 59, 59));
    const joinedByEnd = joinDates.filter((d) => d <= end).length;
    const exitedByEnd = exitDates.filter((d) => d <= end).length;
    const headStart = joinDates.filter((d) => d < start).length - exitDates.filter((d) => d < start).length;
    const headEnd = joinedByEnd - exitedByEnd;
    const joined = joinDates.filter((d) => d >= start && d <= end).length;
    const exited = exitDates.filter((d) => d >= start && d <= end).length;
    const avgHead = (headStart + headEnd) / 2;
    return {
      id: i,
      label: `${monthName[month - 1]} ${year}`,
      headStart: Math.max(0, headStart),
      headEnd: Math.max(0, headEnd),
      joined,
      exited,
      attritionPct: avgHead > 0 ? Number(((exited / avgHead) * 100).toFixed(2)) : 0,
    };
  });

  const totals = {
    joined: months.reduce((s, m) => s + m.joined, 0),
    exited: months.reduce((s, m) => s + m.exited, 0),
  };

  return NextResponse.json({ financialYear: fy, months, totals });
}
