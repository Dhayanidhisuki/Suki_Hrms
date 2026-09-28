/**
 * GET /api/compliance/periodic-return?from=YYYY-MM-DD&to=YYYY-MM-DD
 *   Aggregate figures for the half-yearly (Form 21) and annual (Form 22)
 *   returns: headcount at period bounds, joins/exits inside the window,
 *   man-days worked, leave days availed, and OT totals — the numbers the
 *   prescribed forms ask for, derived from live data (the official layouts
 *   still need the state's prescribed-format spec).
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
  const from = new Date(String(searchParams.get('from')));
  const to = new Date(String(searchParams.get('to')));
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from > to) {
    return NextResponse.json({ error: 'from and to (YYYY-MM-DD) are required, from ≤ to' }, { status: 400 });
  }

  const [employees, exits, attendance, leaveTxns] = await Promise.all([
    prisma.employee.findMany({
      where: { companyId: scope.companyId, deletedAt: null },
      select: { jobInfos: { orderBy: { effectiveFrom: 'asc' }, take: 1, select: { joinDate: true, effectiveFrom: true } } },
    }),
    prisma.exitInterview.findMany({ where: { employee: { companyId: scope.companyId } }, select: { exitDate: true } }),
    prisma.dailyAttendance.findMany({
      where: { employee: { companyId: scope.companyId }, date: { gte: from, lte: to } },
      select: { status: true, otMinutesApproved: true },
    }),
    prisma.leaveTransaction.findMany({
      where: { companyId: scope.companyId, txnType: 'AVAIL', txnDate: { gte: from, lte: to } },
      select: { days: true },
    }),
  ]);

  const joinDate = (e: (typeof employees)[number]) => e.jobInfos[0]?.joinDate ?? e.jobInfos[0]?.effectiveFrom ?? null;
  // headcount bounds: joined ≤ bound minus exited ≤ bound
  const headAt = (bound: Date) =>
    employees.filter((e) => { const j = joinDate(e); return j && j <= bound; }).length -
    exits.filter((x) => x.exitDate <= bound).length;

  const joined = employees.filter((e) => { const j = joinDate(e); return j && j >= from && j <= to; }).length;
  const exited = exits.filter((x) => x.exitDate >= from && x.exitDate <= to).length;

  const presentDays = attendance.filter((a) => a.status === 'present' || a.status === 'onduty' || a.status === 'halfday').length;
  const leaveDays = leaveTxns.reduce((s, t) => s + Math.abs(Number(t.days)), 0);
  const otMinutes = attendance.reduce((s, a) => s + (a.otMinutesApproved ?? 0), 0);

  return NextResponse.json({
    period: { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) },
    headStart: Math.max(0, headAt(new Date(from.getTime() - 1))),
    headEnd: Math.max(0, headAt(to)),
    joined,
    exited,
    manDaysWorked: presentDays,
    leaveDaysAvailed: leaveDays,
    overtimeHours: Number((otMinutes / 60).toFixed(1)),
  });
}
