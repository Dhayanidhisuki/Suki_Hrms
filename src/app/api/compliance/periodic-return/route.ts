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

  const [company, employees, exits, attendance, leaveTxns] = await Promise.all([
    prisma.company.findUnique({
      where: { id: scope.companyId },
      select: { name: true, factoryRegNo: true, addressLine1: true, addressLine2: true, city: true, state: true, pincode: true },
    }),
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
      where: { employee: { companyId: scope.companyId }, date: { gte: from, lte: to } },
      select: { date: true, status: true, otMinutesApproved: true },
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

  // Form-21 items 6–7: days the factory worked (distinct dates with any
  // attendance) and the end-of-period employment split by gender.
  const daysWorked = new Set(attendance.map((a) => a.date.toISOString().slice(0, 10))).size;
  const exitedIds = new Set(exits.filter((x) => x.exitDate <= to).map((x) => x.employeeId));
  const atEnd = employees.filter((e) => { const j = joinDate(e); return j && j <= to && !exitedIds.has(e.id); });
  const male = atEnd.filter((e) => (e.personalDetails?.gender ?? '').toLowerCase() === 'male').length;
  const female = atEnd.length - male;

  // Per-month working-days × manpower grid — the workbook's
  // "Days Calculation" helper sheet (month, days worked, man-days).
  const monthMap = new Map<string, { days: Set<string>; manDays: number }>();
  for (const a of attendance) {
    const key = a.date.toISOString().slice(0, 7);
    const cell = monthMap.get(key) ?? { days: new Set<string>(), manDays: 0 };
    cell.days.add(a.date.toISOString().slice(0, 10));
    if (a.status === 'present' || a.status === 'onduty' || a.status === 'halfday') cell.manDays += 1;
    monthMap.set(key, cell);
  }
  const months = [...monthMap.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key, v]) => ({
    month: key, daysWorked: v.days.size, manDays: v.manDays,
  }));

  const addr = [company?.addressLine1, company?.addressLine2, [company?.city, company?.state].filter(Boolean).join(', '), company?.pincode].filter(Boolean).join(', ');

  return NextResponse.json({
    period: { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) },
    headStart: Math.max(0, headAt(new Date(from.getTime() - 1))),
    headEnd: Math.max(0, headAt(to)),
    joined,
    exited,
    manDaysWorked: presentDays,
    leaveDaysAvailed: leaveDays,
    overtimeHours: Number((otMinutes / 60).toFixed(1)),
    // Form-21 items 1–2 and 6–7 (occupier/manager/industry are legal
    // signatory details — filled on the printed form, not stored).
    factory: { registrationNumber: company?.factoryRegNo ?? null, name: company?.name ?? null, address: addr || null },
    daysWorked,
    averageDailyWorkers: daysWorked > 0 ? Math.round(presentDays / daysWorked) : 0,
    employmentSplit: { male, female },
    months,
  });
}
