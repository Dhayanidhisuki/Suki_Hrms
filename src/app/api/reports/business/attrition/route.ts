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
import { istWallClock } from '@/lib/attendancePunch';

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'employee.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { searchParams } = new URL(request.url);
  const fy = Number(searchParams.get('financialYear')) || new Date().getUTCFullYear();

  // Join date lives on JobInfo — the earliest job row is the hire date.
  const employees = await prisma.employee.findMany({
    where: { companyId: scope.companyId, deletedAt: null },
    select: {
      jobInfos: { orderBy: { effectiveFrom: 'asc' }, take: 1, select: { joinDate: true, effectiveFrom: true } },
      exitInterview: { select: { exitDate: true } },
    },
  });

  // Dates on the Indian calendar (stored at UTC or at Indian midnight). An
  // exit dated before the join (bad data) counts in the join month, so nobody
  // is "exited" without having joined — same rule as the Headcount MIS grid.
  const people = employees.map((e) => {
    const rawJoin = e.jobInfos[0]?.joinDate ?? e.jobInfos[0]?.effectiveFrom ?? null;
    const join = rawJoin ? istWallClock(rawJoin) : null;
    const rawExit = e.exitInterview?.exitDate ?? null;
    const exit = rawExit ? istWallClock(rawExit) : null;
    return { join, exit: exit && join && exit < join ? join : exit };
  });
  const joinDates = people.map((x) => x.join).filter((d): d is Date => !!d);
  const exitDates = people.map((x) => x.exit).filter((d): d is Date => !!d);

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
