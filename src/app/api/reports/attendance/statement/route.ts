/**
 * GET /api/reports/attendance/statement?year=X&month=Y&employeeId=Z&format=csv
 *     or ?period=week|day&from=YYYY-MM-DD&to=YYYY-MM-DD (rows for those days only;
 *     the monthly summary header is left out, since it covers a whole month)
 *
 * Attendance Statement Report — per-employee daily attendance detail for
 * a selected month. One row per employee per day showing date, shift,
 * in/out times, working minutes, late minutes, early-out minutes, OT
 * minutes (calculated + approved), approval status, settlement type,
 * LOM minutes/status, day-type flags (holiday/weekly-off worked), and
 * attendance status.
 *
 * Optional ?employeeId=Z filters to a single employee.
 * The monthly summary (MonthlyAttendanceSummary) is included as a header
 * for each employee — payable days, LOP, OT total, late total, etc.
 */

import { cycleRuleForCompany } from '@/lib/salaryCycleDb';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { loadLateAfterGrace } from '@/lib/lateGrace';
import { empId, EMP_ID_LABEL } from '@/lib/employeeId';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { isPeriodError, parseReportPeriod } from '@/lib/reportPeriod';
import { arrangeTable, screenTablesFrom } from '@/lib/reportExportOrder';

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'workforce.attendance.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { searchParams } = new URL(request.url);
  const format = searchParams.get('format');
  const employeeIdParam = searchParams.get('employeeId');

  const per = parseReportPeriod(searchParams, await cycleRuleForCompany(scope.companyId));
  if (isPeriodError(per)) return NextResponse.json({ error: per.error }, { status: 400 });
  if (!per) {
    return NextResponse.json({ error: 'year and month are required' }, { status: 400 });
  }
  const { year, month } = per;
  const monthStart = per.start;
  const monthEnd = per.endExclusive;

  // ── Fetch employees ──
  const employeeFilter: Record<string, unknown> = {
    companyId: scope.companyId,
    deletedAt: null,
    isActive: true,
  };
  if (employeeIdParam) {
    employeeFilter.id = parseInt(employeeIdParam);
  }

  const employees = await prisma.employee.findMany({
    where: employeeFilter,
    select: {
      id: true,
      employeeCode: true,
      oldEmployeeCode: true,
      firstName: true,
      lastName: true,
      jobInfos: {
        where: { effectiveTo: null },
        take: 1,
        select: {
          department: { select: { name: true } },
          designation: { select: { name: true } },
        },
      },
    },
    orderBy: { employeeCode: 'asc' },
  });

  // ── Fetch daily attendance for the month ──
  const dailyRecords = await prisma.dailyAttendance.findMany({
    where: {
      employeeId: { in: employees.map((e) => e.id) },
      date: { gte: monthStart, lt: monthEnd },
    },
    include: {
      shiftMaster: { select: { code: true, name: true, startTime: true, endTime: true } },
    },
    orderBy: { date: 'asc' },
  });

  // Group by employee
  const dailyByEmp = new Map<number, typeof dailyRecords>();
  for (const d of dailyRecords) {
    const list = dailyByEmp.get(d.employeeId) ?? [];
    list.push(d);
    dailyByEmp.set(d.employeeId, list);
  }

  // ── Fetch monthly attendance summaries ──
  // A week or a day has no monthly summary of its own.
  const summaries = per.isRange ? [] : await prisma.monthlyAttendanceSummary.findMany({
    where: {
      employeeId: { in: employees.map((e) => e.id) },
      year,
      month,
    },
  });
  const summaryByEmp = new Map(summaries.map((s) => [s.employeeId, s]));

  // Late-in shown after the shift grace and approved permission (same order as LOM).
  const lateShown = await loadLateAfterGrace(scope.companyId, dailyRecords);

  // ── Build per-employee rows ──
  const rows = employees.map((emp) => {
    const jobInfo = emp.jobInfos[0];
    const summary = summaryByEmp.get(emp.id);
    const daily = dailyByEmp.get(emp.id) ?? [];

    const dailyBreakdown = daily.map((d) => ({
      id: d.id,
      date: d.date.toISOString().slice(0, 10),
      dayOfWeek: d.date.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }),
      shiftCode: d.shiftMaster?.code ?? '—',
      shiftName: d.shiftMaster?.name ?? '—',
      shiftTime: d.shiftMaster ? `${d.shiftMaster.startTime}-${d.shiftMaster.endTime}` : '—',
      status: d.status,
      inTime: d.inTime ? d.inTime.toISOString().slice(11, 19) : '—',
      outTime: d.outTime ? d.outTime.toISOString().slice(11, 19) : '—',
      workingMinutes: d.workingMinutes,
      workingHours: Number((d.workingMinutes / 60).toFixed(2)),
      lateMinutes: lateShown(d),
      earlyOutMinutes: d.earlyOutMinutes,
      otMinutesCalculated: d.otMinutesCalculated,
      otMinutesApproved: d.otMinutesApproved ? Number(d.otMinutesApproved) : null,
      otApprovalStatus: d.otApprovalStatus ?? '—',
      otSettlementType: d.otSettlementType ?? '—',
      lomApprovalStatus: d.lomApprovalStatus ?? '—',
      lomApprovedMinutes: d.lomApprovedMinutes ? Number(d.lomApprovedMinutes) : null,
      isHolidayWorked: d.isHolidayWorked,
      isWeeklyOffWorked: d.isWeeklyOffWorked,
      source: d.source,
      remarks: d.remarks,
    }));

    return {
      id: emp.id,
      employeeCode: emp.employeeCode,
      oldEmployeeCode: emp.oldEmployeeCode,
      employeeName: `${emp.firstName} ${emp.lastName ?? ''}`.trim(),
      department: jobInfo?.department?.name ?? '—',
      designation: jobInfo?.designation?.name ?? '—',
      // Monthly summary
      summary: summary ? {
        totalWorkingDays: summary.totalWorkingDays,
        payableDays: Number(summary.payableDays),
        presentDays: Number(summary.presentDays),
        absentDays: Number(summary.absentDays),
        leaveDays: Number(summary.leaveDays),
        lopDays: Number(summary.lopDays),
        otMinutesTotal: summary.otMinutesTotal,
        // After-grace late, summed from the days below (the stored total adds up raw late minutes).
        lateMinutesTotal: dailyBreakdown.reduce((a, d) => a + d.lateMinutes, 0),
        earlyOutMinutesTotal: summary.earlyOutMinutesTotal,
        holidayWorkedDays: summary.holidayWorkedDays,
        permissionHours: Number(summary.permissionHours),
        permissionExcessHours: Number(summary.permissionExcessHours),
        elDays: Number(summary.elDays),
        clDays: Number(summary.clDays),
        slDays: Number(summary.slDays),
        mlDays: Number(summary.mlDays),
        plDays: Number(summary.plDays),
        compOffDays: Number(summary.compOffDays),
        otherLeaveDays: Number(summary.otherLeaveDays),
        status: summary.status,
      } : null,
      // Daily detail
      dailyBreakdown,
      totalDays: daily.length,
      presentDays: daily.filter((d) => d.status === 'Present').length,
      absentDays: daily.filter((d) => d.status === 'Absent').length,
      halfDays: daily.filter((d) => d.status === 'HalfDay').length,
      weeklyOffDays: daily.filter((d) => d.status === 'WeeklyOff').length,
      holidayDays: daily.filter((d) => d.status === 'Holiday').length,
      leaveDays: daily.filter((d) => d.status === 'Leave').length,
      onDutyDays: daily.filter((d) => d.status === 'OnDuty').length,
      lopDays: daily.filter((d) => d.status === 'LOP').length,
      missingPunchDays: daily.filter((d) => d.status === 'MissingPunch').length,
      permissionDays: daily.filter((d) => d.status === 'Permission').length,
    };
  });

  // ── CSV export ──
  if (format === 'csv') {
    const headers = [
      EMP_ID_LABEL, 'Employee Name', 'Department', 'Date', 'Day',
      'Shift Code', 'Shift Time', 'Status',
      'In Time', 'Out Time', 'Working Hours',
      'Late Min', 'Early Out Min',
      'OT Calc Min', 'OT Approved Min', 'OT Approval', 'OT Settlement',
      'LOM Status', 'LOM Approved Min',
      'Holiday Worked', 'Weekly Off Worked',
      'Source', 'Remarks',
    ];
    const bodyRows: (string | number)[][] = [];
    for (const r of rows) {
      for (const d of r.dailyBreakdown) {
        bodyRows.push([
          empId(r), r.employeeName, r.department, d.date, d.dayOfWeek,
          d.shiftCode, d.shiftTime, d.status,
          d.inTime, d.outTime, d.workingHours.toFixed(2),
          d.lateMinutes, d.earlyOutMinutes,
          d.otMinutesCalculated, d.otMinutesApproved ?? '', d.otApprovalStatus, d.otSettlementType,
          d.lomApprovalStatus, d.lomApprovedMinutes ?? '',
          d.isHolidayWorked ? 'Yes' : 'No', d.isWeeklyOffWorked ? 'Yes' : 'No',
          d.source, d.remarks ?? '',
        ]);
      }
    }
    const arranged = arrangeTable(headers, bodyRows, screenTablesFrom(searchParams));
    const csv = [arranged.headers.join(','), ...arranged.rows.map((row) => row.map((v) => `"${v}"`).join(','))].join('\n');
    return new NextResponse(csv, {
      headers: { 'Content-Type': 'text/csv', 'Content-Disposition': `attachment; filename="attendance_statement_${per.isRange ? `${per.from}_to_${per.to}` : `${year}_${month}`}.csv"` },
    });
  }

  return NextResponse.json({
    period: { year, month, mode: per.mode, from: per.from, to: per.to, label: per.label },
    employees: rows.length,
    rows,
  });
}
