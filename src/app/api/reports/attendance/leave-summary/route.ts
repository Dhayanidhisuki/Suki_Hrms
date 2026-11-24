/**
 * GET /api/reports/attendance/leave-summary?year=X&month=Y&format=csv
 *     or ?period=week|day&from=&to= — applications overlapping those days, with
 *     `daysInMonth` holding the days inside the period. Balances stay per year.
 *
 * Leave Report — leave applications per employee for a selected period
 * with leave type, dates, days, status, and current leave balances.
 * Also includes a by-leave-type summary and status breakdown.
 */

import { cycleRuleForCompany } from '@/lib/salaryCycleDb';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { empId, EMP_ID_LABEL } from '@/lib/employeeId';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { isPeriodError, parseReportPeriod } from '@/lib/reportPeriod';
import { generateReportTablePdf, type PdfColumn } from '@/lib/reportTablePdf';
import { arrangeList, screenTablesFrom } from '@/lib/reportExportOrder';

const MONTH_NAMES = ['', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'workforce.attendance.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { searchParams } = new URL(request.url);
  const format = searchParams.get('format');

  const per = parseReportPeriod(searchParams, await cycleRuleForCompany(scope.companyId));
  if (isPeriodError(per)) return NextResponse.json({ error: per.error }, { status: 400 });
  if (!per) {
    return NextResponse.json({ error: 'year and month are required' }, { status: 400 });
  }
  const { year, month } = per;
  /** File-name part: "2026_11" for a month, "2026-11-09_to_2026-11-15" for a week / day. */
  const fileTag = per.isRange ? `${per.from}_to_${per.to}` : `${year}_${month}`;

  // Period bounds: the whole month, or the week / day picked (?from=&to=).
  const monthStart = per.start;
  const monthEnd = per.endExclusive;

  // ── Fetch leave applications for the month ──
  const applications = await prisma.leaveApplication.findMany({
    where: {
      employee: { companyId: scope.companyId, deletedAt: null },
      // Overlap with the month — also catches a leave that starts before
      // and ends after it (the old fromDate-in-month OR toDate-in-month
      // match missed those).
      fromDate: { lt: monthEnd },
      toDate: { gte: monthStart },
    },
    include: {
      employee: {
        select: {
          id: true,
          employeeCode: true,
          oldEmployeeCode: true,
          firstName: true,
          lastName: true,
          jobInfos: {
            where: { effectiveTo: null },
            take: 1,
            select: { department: { select: { name: true } } },
          },
        },
      },
      leaveMaster: {
        select: { id: true, code: true, name: true, isPaid: true },
      },
    },
    orderBy: { employee: { employeeCode: 'asc' } },
  });

  // ── Fetch leave balances for the year ──
  const balances = await prisma.leaveBalance.findMany({
    where: {
      employee: { companyId: scope.companyId, deletedAt: null },
      year,
      leaveMaster: { isActive: true, deletedAt: null },
    },
    include: {
      employee: { select: { employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true } },
      leaveMaster: { select: { code: true, name: true } },
    },
  });

  // Part of an application that falls inside this month. A leave crossing a
  // month edge was counted in full in BOTH months; pro-rate numberOfDays by
  // the calendar days that overlap the month (rounded to the half day).
  const DAY = 86_400_000;
  const daysInMonthOf = (a: (typeof applications)[number]) => {
    const total = Number(a.numberOfDays);
    const from = +a.fromDate, to = +a.toDate;
    const span = Math.round((to - from) / DAY) + 1;
    const overlap = Math.round((Math.min(to, +monthEnd - DAY) - Math.max(from, +monthStart)) / DAY) + 1;
    if (span <= 0 || overlap >= span) return total;
    return Math.max(0, Math.round(((total * overlap) / span) * 2) / 2);
  };

  // ── Build application rows ──
  const appRows = applications.map((a) => ({
    id: a.id,
    employeeCode: a.employee.employeeCode,
    oldEmployeeCode: a.employee.oldEmployeeCode,
    employeeName: `${a.employee.firstName} ${a.employee.lastName ?? ''}`.trim(),
    department: a.employee.jobInfos[0]?.department?.name ?? '—',
    leaveTypeCode: a.leaveMaster.code,
    leaveTypeName: a.leaveMaster.name,
    isPaid: a.leaveMaster.isPaid,
    fromDate: a.fromDate.toISOString().slice(0, 10),
    toDate: a.toDate.toISOString().slice(0, 10),
    numberOfDays: Number(a.numberOfDays),
    daysInMonth: daysInMonthOf(a),
    isHalfDay: a.isHalfDay,
    calendarDays: a.calendarDays ? Number(a.calendarDays) : null,
    status: a.status,
    reason: a.reason,
    appliedAt: a.appliedAt.toISOString().slice(0, 10),
    approvedAt: a.approvedAt ? a.approvedAt.toISOString().slice(0, 10) : null,
    rejectionReason: a.rejectionReason,
  }));

  // ── Build balance rows ──
  const balanceRows = balances.map((b) => ({
    employeeCode: b.employee.employeeCode,
    oldEmployeeCode: b.employee.oldEmployeeCode,
    employeeName: `${b.employee.firstName} ${b.employee.lastName ?? ''}`.trim(),
    leaveTypeCode: b.leaveMaster.code,
    leaveTypeName: b.leaveMaster.name,
    openingBalance: Number(b.openingBalance),
    accrued: Number(b.accrued),
    availed: Number(b.availed),
    adjusted: Number(b.adjusted),
    closingBalance: Number(b.closingBalance),
    encashed: Number(b.encashed),
    lapsed: Number(b.lapsed),
    expired: Number(b.expired),
    pendingApproval: Number(b.pendingApproval),
  }));

  // ── By leave type summary ──
  // `days` counts approved + pending only — rejected and cancelled leave is
  // never taken. `approvedDays` is the approved part on its own.
  const byLeaveType = new Map<string, { leaveType: string; count: number; days: number; approvedDays: number; approved: number; pending: number; rejected: number; cancelled: number }>();
  for (const a of appRows) {
    const key = a.leaveTypeCode;
    const entry = byLeaveType.get(key) ?? { leaveType: a.leaveTypeName, count: 0, days: 0, approvedDays: 0, approved: 0, pending: 0, rejected: 0, cancelled: 0 };
    entry.count++;
    if (a.status === 'approved' || a.status.startsWith('pending')) entry.days += a.daysInMonth;
    if (a.status === 'approved') entry.approvedDays += a.daysInMonth;
    if (a.status === 'cancelled') entry.cancelled++;
    if (a.status === 'approved') entry.approved++;
    else if (a.status.startsWith('pending')) entry.pending++;
    else if (a.status === 'rejected') entry.rejected++;
    byLeaveType.set(key, entry);
  }

  // ── Status summary ──
  const statusSummary = {
    total: appRows.length,
    approved: appRows.filter((a) => a.status === 'approved').length,
    pendingManager: appRows.filter((a) => a.status === 'pending_manager').length,
    pendingHr: appRows.filter((a) => a.status === 'pending_hr').length,
    rejected: appRows.filter((a) => a.status === 'rejected').length,
    cancelled: appRows.filter((a) => a.status === 'cancelled').length,
  };

  // ── CSV export ──
  if (format === 'pdf') {
    const company = await prisma.company.findUnique({ where: { id: scope.companyId }, select: { name: true } });
    const pdfBytes = await generateReportTablePdf({
      title: `${company?.name ?? 'Company'} — Leave Report`,
      subtitle: per.isRange ? `For ${per.label}` : `For the month of ${MONTH_NAMES[month]} ${year}`,
      // Same column order / hidden columns as the Leave Applications table on screen (?cols=); unchanged without it.
      columns: arrangeList([
        { label: 'Sl No', width: 30, value: (_r, i) => String(i + 1) },
        { label: EMP_ID_LABEL, width: 58, value: (r) => empId(r) },
        { label: 'Employee Name', width: 118, value: (r) => r.employeeName },
        { label: 'Department', width: 95, value: (r) => r.department },
        { label: 'Leave Type', width: 95, value: (r) => r.leaveTypeName },
        { label: 'From', width: 60, value: (r) => r.fromDate },
        { label: 'To', width: 60, value: (r) => r.toDate },
        { label: 'Days', width: 38, align: 'right', value: (r) => (r.daysInMonth !== r.numberOfDays ? `${r.daysInMonth.toFixed(2)}/${r.numberOfDays.toFixed(2)}` : r.numberOfDays.toFixed(2)) },
        { label: 'Half Day', width: 44, value: (r) => (r.isHalfDay ? 'Yes' : 'No') },
        { label: 'Status', width: 70, value: (r) => r.status },
        { label: 'Reason', width: 110, value: (r) => r.reason ?? '' },
        { label: 'Applied At', width: 62, value: (r) => r.appliedAt },
      ] satisfies PdfColumn<(typeof appRows)[number]>[], (c) => c.label, screenTablesFrom(searchParams), {
        table: 'Leave Applications',
        aliases: { 'Employee Name': 'Name', Department: 'Dept', 'Half Day': 'Half', 'Applied At': 'Applied On' },
      }),
      rows: appRows,
      footer: [
        { label: 'Applications', value: String(appRows.length) },
        // Days in this month of approved + pending leave only — rejected and
        // cancelled leave was never taken.
        { label: 'Total Days (approved + pending, this month)', value: appRows.filter((a) => a.status === 'approved' || a.status.startsWith('pending')).reduce((s, a) => s + a.daysInMonth, 0).toFixed(2) },
      ],
      emptyMessage: 'No leave applications for this period.',
    });
    return new NextResponse(Buffer.from(pdfBytes), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="leave_report_${fileTag}.pdf"`,
      },
    });
  }

  if (format === 'csv') {
    const headers = [
      EMP_ID_LABEL, 'Employee Name', 'Department', 'Leave Type',
      'From Date', 'To Date', 'Number of Days', per.isRange ? 'Days in this Period' : 'Days in this Month', 'Half Day',
      'Status', 'Reason', 'Applied At', 'Approved At',
    ];
    const csvRows = appRows.map((a) => [
      empId(a), a.employeeName, a.department, a.leaveTypeName,
      a.fromDate, a.toDate, a.numberOfDays.toFixed(2), a.daysInMonth.toFixed(2), a.isHalfDay ? 'Yes' : 'No',
      a.status, a.reason ?? '', a.appliedAt, a.approvedAt ?? '',
    ]);
    const csv = [headers.join(','), ...csvRows.map((r) => r.map((v) => `"${v}"`).join(','))].join('\n');
    return new NextResponse(csv, {
      headers: { 'Content-Type': 'text/csv', 'Content-Disposition': `attachment; filename="leave_report_${fileTag}.csv"` },
    });
  }

  return NextResponse.json({
    period: { year, month, mode: per.mode, from: per.from, to: per.to, label: per.label },
    statusSummary,
    byLeaveType: Array.from(byLeaveType.values()),
    applications: appRows,
    balances: balanceRows,
  });
}
