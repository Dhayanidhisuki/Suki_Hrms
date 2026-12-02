/**
 * GET /api/reports/leave?year=X&month=Y
 *
 * Leave report — leave applications, balances, and utilization by
 * leave type. Supports CSV export via ?format=csv.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { empId, EMP_ID_LABEL } from '@/lib/employeeId';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { generateReportTablePdf } from '@/lib/reportTablePdf';
import { employeeOrgWhere, parseOrgFilter } from '@/lib/dashboardOrgFilter';

const MONTH_NAMES = ['', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'workforce.attendance.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { searchParams } = new URL(request.url);
  const year = parseInt(searchParams.get('year') ?? '0');
  const month = parseInt(searchParams.get('month') ?? '0');
  const format = searchParams.get('format');

  if (!year || !month) {
    return NextResponse.json({ error: 'year and month are required' }, { status: 400 });
  }

  // Optional ?from=&to= (YYYY-MM-DD, the dashboard's range) replaces the
  // month window: applications overlapping it, days clipped to it, balances
  // for the range end's year. Absent → the month, as before.
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  const rf = searchParams.get('from');
  const rt = searchParams.get('to');
  const ranged = !!rf && !!rt && iso.test(rf) && iso.test(rt) && rf <= rt;
  const monthStart = ranged ? new Date(`${rf}T00:00:00Z`) : new Date(Date.UTC(year, month - 1, 1));
  // Exclusive end: the day after the range end.
  const monthEnd = ranged ? new Date(new Date(`${rt}T00:00:00Z`).getTime() + 86400000) : new Date(Date.UTC(year, month, 1));
  const balanceYear = ranged ? Number(rt!.slice(0, 4)) : year;
  // Optional dashboard filter (?unitId=&departmentId=&shiftId=&employeeId=);
  // absent, both queries are exactly as before.
  const orgWhere = employeeOrgWhere(parseOrgFilter(searchParams));

  // Leave applications in this month.
  const applications = await prisma.leaveApplication.findMany({
    where: {
      fromDate: { lt: monthEnd },
      toDate: { gte: monthStart },
      employee: { companyId: scope.companyId, deletedAt: null, ...orgWhere },
    },
    include: {
      employee: { select: { employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true } },
      leaveMaster: { select: { code: true, name: true } },
    },
  });

  // Leave balances — for the selected year only (LeaveBalance is keyed per
  // year; without this every year's closing was summed together).
  const balances = await prisma.leaveBalance.findMany({
    where: { year: balanceYear, employee: { companyId: scope.companyId, deletedAt: null, ...orgWhere }, leaveMaster: { isActive: true, deletedAt: null } },
    include: {
      employee: { select: { employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true } },
      leaveMaster: { select: { code: true, name: true } },
    },
  });

  // Days of an application that fall inside this month. A leave wholly inside
  // the month uses its stored numberOfDays (already net of half days and
  // non-counted days); one spanning the month boundary is clipped to the
  // calendar days that overlap the month; a half day counts 0.5.
  const lastDay = new Date(monthEnd.getTime() - 86400000);
  const daysInMonth = (app: (typeof applications)[number]) => {
    if (app.isHalfDay) return 0.5;
    const from = new Date(app.fromDate);
    const to = new Date(app.toDate);
    if (from >= monthStart && to <= lastDay) return Number(app.numberOfDays);
    const a = from < monthStart ? monthStart : from;
    const b = to > lastDay ? lastDay : to;
    return Math.max(0, Math.round((b.getTime() - a.getTime()) / 86400000) + 1);
  };

  // Aggregate by leave type.
  const byType = new Map<string, { count: number; days: number }>();
  for (const app of applications) {
    if (app.status !== 'approved') continue;
    const leaveType = app.leaveMaster?.name ?? 'Unknown';
    const days = daysInMonth(app);
    const existing = byType.get(leaveType) ?? { count: 0, days: 0 };
    existing.count++;
    existing.days += days;
    byType.set(leaveType, existing);
  }

  const report = {
    period: { year, month },
    totalApplications: applications.length,
    approved: applications.filter((a) => a.status === 'approved').length,
    pending: applications.filter((a) => a.status === 'pending_manager' || a.status === 'pending_hr').length,
    rejected: applications.filter((a) => a.status === 'rejected').length,
    cancelled: applications.filter((a) => a.status === 'cancelled').length,
    // Applications excluding cancelled and Admin-revoked — equals approved + pending + rejected.
    activeApplications: applications.filter((a) => a.status !== 'cancelled' && a.status !== 'revoked').length,
    byLeaveType: Array.from(byType.entries()).map(([type, data]) => ({ leaveType: type, ...data })),
    balances: balances.map((b) => ({
      employeeCode: b.employee.employeeCode,
      oldEmployeeCode: b.employee.oldEmployeeCode,
      name: `${b.employee.firstName} ${b.employee.lastName}`.trim(),
      leaveType: b.leaveMaster?.name ?? 'Unknown',
      opening: Number(b.openingBalance),
      accrued: Number(b.accrued),
      availed: Number(b.availed),
      closing: Number(b.closingBalance),
    })),
  };

  if (format === 'pdf') {
    const company = await prisma.company.findUnique({ where: { id: scope.companyId }, select: { name: true } });
    const pdfBytes = await generateReportTablePdf({
      title: `${company?.name ?? 'Company'} — Leave Summary Report`,
      subtitle: `For the month of ${MONTH_NAMES[month]} ${year}`,
      columns: [
        { label: 'Sl No', width: 32, value: (_r, i) => String(i + 1) },
        { label: EMP_ID_LABEL, width: 60, value: (r) => empId(r) },
        { label: 'Employee Name', width: 130, value: (r) => r.name },
        { label: 'Leave Type', width: 110, value: (r) => r.leaveType },
        { label: 'Opening', width: 55, align: 'right', value: (r) => r.opening.toFixed(2) },
        { label: 'Accrued', width: 55, align: 'right', value: (r) => r.accrued.toFixed(2) },
        { label: 'Availed', width: 55, align: 'right', value: (r) => r.availed.toFixed(2) },
        { label: 'Closing', width: 55, align: 'right', value: (r) => r.closing.toFixed(2) },
      ],
      rows: report.balances,
      footer: [
        { label: 'Balance Rows', value: String(report.balances.length) },
        { label: 'Applications', value: String(report.totalApplications) },
        { label: 'Approved', value: String(report.approved) },
        { label: 'Pending', value: String(report.pending) },
      ],
      emptyMessage: 'No leave balances for this period.',
    });
    return new NextResponse(Buffer.from(pdfBytes), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="leave_${year}_${String(month).padStart(2, '0')}.pdf"`,
      },
    });
  }

  if (format === 'csv') {
    const headers = [EMP_ID_LABEL, 'Name', 'Leave Type', 'Opening', 'Accrued', 'Availed', 'Closing'];
    const rows = report.balances.map((b) => [
      empId(b), `"${b.name}"`, `"${b.leaveType}"`,
      String(b.opening), String(b.accrued), String(b.availed), String(b.closing),
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    return new NextResponse(csv, {
      headers: { 'Content-Type': 'text/csv', 'Content-Disposition': `attachment; filename="leave_${year}_${month}.csv"` },
    });
  }

  return NextResponse.json(report);
}
