/**
 * GET /api/reports/attendance/overtime?year=X&month=Y&format=csv&detail=1
 *
 * Attendance OT Report — source + computed data side-by-side, matching
 * with OT payroll.
 *
 * For each employee:
 *   - Monthly summary: OT hours from DailyAttendance (source) vs OT amount
 *     from PayrollLine (computed), OT plan config, OT incentive slab.
 *   - Per-day detail: each day's OT minutes, approval status, settlement
 *     type, day-type, factor, shift code — the raw source data that
 *     payroll's calculatePayrollRun reads.
 *   - Reconciliation: source OT hours vs computed OT amount, with match
 *     indicator.
 *
 * `?detail=1` returns per-day rows for all employees (flat list).
 *
 * `?period=week|day&from=&to=` limits the day rows to that range. OT pay is
 * worked out per month, so a range leaves out the monthly summary, payroll
 * amounts and slab match (`period.amountsMonthly` tells the page to hide them).
 */

import { cycleRuleForCompany } from '@/lib/salaryCycleDb';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { empId, EMP_ID_LABEL } from '@/lib/employeeId';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { isPeriodError, parseReportPeriod } from '@/lib/reportPeriod';
import { otPayMinutes } from '@/lib/otPayable';
import { resolveOwnEmployeeId } from '@/lib/reportingManager';
import { arrangeTable, screenTablesFrom } from '@/lib/reportExportOrder';

/** CSV header → summary-table label, where the two names differ (for ?cols=). */
const SUMMARY_ALIASES = {
  'Employee Name': 'Name',
  Department: 'Dept',
  'OT Hours (Summary)': 'OT Hrs (Summary)',
  'Payable OT Hours (Per-Day)': 'Payable OT Hrs (Per-Day)',
  'Approved Cash': 'Approved',
  Pending: 'Hold',
  'Slab Code': 'Slab',
  'Line Status': 'Line',
};

export async function GET(request: NextRequest) {
  // OT 360: HR / admin (workforce.attendance.view) see every employee; anyone else
  // sees only their own OT and, when they manage people, their direct reports'.
  const isHr = (await checkSpecificPermission(request, 'workforce.attendance.view')) === null;
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) {
    return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
  }
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const ownEmployeeId = await resolveOwnEmployeeId(userId);
  let allowedIds: number[] | null = null; // null = everyone (HR)
  let viewerScope: 'all' | 'team' | 'self' = 'all';
  if (!isHr) {
    if (!ownEmployeeId) {
      return NextResponse.json({ error: 'This login has no linked employee record' }, { status: 403 });
    }
    const reports = await prisma.employee.findMany({
      where: { reportingManagerId: ownEmployeeId, companyId: scope.companyId, deletedAt: null, isActive: true },
      select: { id: true },
    });
    allowedIds = [ownEmployeeId, ...reports.map((r) => r.id)];
    viewerScope = reports.length > 0 ? 'team' : 'self';
  }
  const viewer = { scope: viewerScope, ownEmployeeId, canSeeAmounts: isHr };

  const { searchParams } = new URL(request.url);
  const format = searchParams.get('format');
  const detail = searchParams.get('detail') === '1';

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
  const periodInfo = { year, month, mode: per.mode, from: per.from, to: per.to, label: per.label, amountsMonthly: per.isRange };

  // ── Fetch OT plan config ──
  const otPlans = await prisma.oTPlan.findMany({
    where: { isActive: true, deletedAt: null },
  });
  const otPlan = otPlans.find((p) => p.isActive) ?? null;

  // ── Fetch OT incentive slabs ──
  const otIncentiveSlabs = await prisma.oTIncentiveSlab.findMany({
    where: { companyId: scope.companyId, isActive: true, effectiveTo: null },
  });

  // ── Fetch employees ──
  const employees = await prisma.employee.findMany({
    where: { companyId: scope.companyId, deletedAt: null, isActive: true, ...(allowedIds ? { id: { in: allowedIds } } : {}) },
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
          overtimeAllowed: true,
          overtimeFactor: true,
          overtimeRatePerHour: true,
          department: { select: { name: true } },
          designation: { select: { name: true } },
        },
      },
    },
    orderBy: { employeeCode: 'asc' },
  });

  // ── Fetch monthly attendance summaries ──
  // A week or a day has no monthly summary — totals then come from the day rows.
  const summaries = per.isRange ? [] : await prisma.monthlyAttendanceSummary.findMany({
    where: {
      employeeId: { in: employees.map((e) => e.id) },
      year,
      month,
    },
  });
  const summaryByEmp = new Map(summaries.map((s) => [s.employeeId, s]));

  // ── Fetch ALL daily attendance rows with OT (not just payable) ──
  const dailyOtRows = await prisma.dailyAttendance.findMany({
    where: {
      employeeId: { in: employees.map((e) => e.id) },
      date: { gte: monthStart, lt: monthEnd },
      otMinutesCalculated: { gt: 0 },
    },
    include: {
      shiftMaster: { select: { code: true, name: true, startTime: true, endTime: true } },
    },
    orderBy: { date: 'asc' },
  });

  // A non-OT-eligible employee is paid OT only for days HR approved converting
  // from comp-off to OT (OtConversionRequest COMPOFF_TO_OT) — the same rule as
  // the payroll engine (src/lib/payroll/otCalculation.ts).
  const conversions = await prisma.otConversionRequest.findMany({
    where: {
      employeeId: { in: employees.map((e) => e.id) },
      direction: 'COMPOFF_TO_OT',
      status: 'approved',
      workedDate: { gte: monthStart, lt: monthEnd },
    },
    select: { employeeId: true, workedDate: true },
  });
  const convertedDaysByEmp = new Map<number, Set<string>>();
  for (const c of conversions) {
    const set = convertedDaysByEmp.get(c.employeeId) ?? new Set<string>();
    set.add(c.workedDate.toISOString().slice(0, 10));
    convertedDaysByEmp.set(c.employeeId, set);
  }

  // Role of whoever approved each day (for "Approved (edited by HR Admin)").
  const approverIds = [...new Set(dailyOtRows.map((d) => d.otHrActionByUserId).filter((id): id is number => id != null))];
  const approvers = approverIds.length
    ? await prisma.user.findMany({ where: { id: { in: approverIds } }, select: { id: true, role: { select: { name: true } } } })
    : [];
  const roleNameByUser = new Map(approvers.map((u) => [u.id, u.role?.name ?? null]));

  const dailyOtByEmp = new Map<number, typeof dailyOtRows>();
  for (const d of dailyOtRows) {
    const list = dailyOtByEmp.get(d.employeeId) ?? [];
    list.push(d);
    dailyOtByEmp.set(d.employeeId, list);
  }

  // ── Fetch payroll run + lines (computed side) ──
  // OT is paid per month: no payroll amounts for a week or a day.
  const run = per.isRange ? null : await prisma.payrollRun.findFirst({
    where: { companyId: scope.companyId, year, month },
  });

  let payrollLineByEmp = new Map<number, { otAmount: number; otIncentiveAmount: number; lineStatus: string }>();
  if (run) {
    const lines = await prisma.payrollLine.findMany({
      where: { payrollRunId: run.id },
      select: { employeeId: true, otAmount: true, otIncentiveAmount: true, status: true },
    });
    payrollLineByEmp = new Map(lines.map((l) => [
      l.employeeId,
      { otAmount: Number(l.otAmount), otIncentiveAmount: Number(l.otIncentiveAmount), lineStatus: l.status },
    ]));
  }

  // ── Build per-employee rows ──
  const rows = employees.map((emp) => {
    const jobInfo = emp.jobInfos[0];
    const summary = summaryByEmp.get(emp.id);
    // OT is calculated only for OT-eligible employees. An ineligible one has no OT
    // days here — apart from days HR approved converting from comp-off to OT,
    // which is exactly what payroll pays (otCalculation.ts).
    const converted = convertedDaysByEmp.get(emp.id);
    const dailyRows = (dailyOtByEmp.get(emp.id) ?? []).filter(
      (d) => (jobInfo?.overtimeAllowed ?? false) ||
        (d.otApprovalStatus === 'approved' && d.otSettlementType === 'OT' && !!converted?.has(d.date.toISOString().slice(0, 10))),
    );
    const payrollLine = payrollLineByEmp.get(emp.id);

    const otMinutesTotal = per.isRange
      ? dailyRows.reduce((a, d) => a + Number(d.otMinutesCalculated ?? 0), 0)
      : Number(summary?.otMinutesTotal ?? 0);
    const otHoursSource = otMinutesTotal / 60;

    // Per-day detail — ALL OT rows (not just payable)
    let totalOtMinutesCalculated = 0;
    let totalOtMinutesApproved = 0;
    let totalPayableOtMinutes = 0;

    const dailyBreakdown = dailyRows.map((d) => {
      const isApprovedOt = d.otApprovalStatus === 'approved' && d.otSettlementType === 'OT';
      const isCompOff = d.otApprovalStatus === 'approved' && d.otSettlementType === 'COMP_OFF';
      const isPending = d.otApprovalStatus?.startsWith('pending') ?? false;
      const isRejected = d.otApprovalStatus === 'rejected';

      const rawOtMinutes = Number(d.otMinutesCalculated ?? 0);
      const approvedMin = d.otMinutesApproved ? Number(d.otMinutesApproved) : null;

      totalOtMinutesCalculated += rawOtMinutes;
      if (approvedMin) totalOtMinutesApproved += approvedMin;

      // Payable OT minutes (same logic as payroll)
      let payableOtMinutes = 0;
      let payableStatus = 'not_payable';
      if (isApprovedOt && approvedMin) {
        payableOtMinutes = approvedMin;
        payableStatus = 'payable_cash';
        totalPayableOtMinutes += approvedMin;
      } else if (d.otApprovalStatus === null && rawOtMinutes > 0) {
        // Never queued for approval — payroll pays nothing until it is queued and approved.
        payableStatus = 'not_queued';
      } else if (isCompOff) {
        payableStatus = 'comp_off';
      } else if (isPending) {
        payableStatus = 'pending';
      } else if (isRejected) {
        payableStatus = 'rejected';
      }

      // Edited at approval: HR confirmed a different figure than the day's computed OT Pay.
      const computedPay = otPlan
        ? otPayMinutes(
            rawOtMinutes,
            { applicableAfterMinutes: otPlan.applicableAfterMinutes, maxOtHoursPerDay: otPlan.maxOtHoursPerDay, roundingSlabMinutes: otPlan.roundingSlabMinutes },
            d.shiftMaster?.endTime,
          )
        : rawOtMinutes;
      const edited = isApprovedOt && approvedMin !== null && approvedMin !== computedPay;
      const approvedByRole = isApprovedOt && d.otHrActionByUserId != null ? roleNameByUser.get(d.otHrActionByUserId) ?? null : null;

      // Day type
      let dayType = 'weekday';
      if (d.isHolidayWorked) dayType = 'holiday';
      else if (d.isWeeklyOffWorked) dayType = 'weeklyOff';

      // Factor
      let factor = otPlan ? Number(otPlan.otRateMultiplier) : Number(jobInfo?.overtimeFactor ?? 1);
      if (d.isHolidayWorked && otPlan?.holidayFactor) {
        factor = factor * Number(otPlan.holidayFactor);
      } else if (d.isWeeklyOffWorked && otPlan?.weeklyOffFactor) {
        factor = factor * Number(otPlan.weeklyOffFactor);
      } else if (otPlan?.weekdayFactor) {
        factor = factor * Number(otPlan.weekdayFactor);
      }

      return {
        id: d.id,
        date: d.date.toISOString().slice(0, 10),
        dayOfWeek: d.date.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }),
        shiftCode: d.shiftMaster?.code ?? '—',
        shiftName: d.shiftMaster?.name ?? '—',
        status: d.status,
        inTime: d.inTime ? d.inTime.toISOString().slice(11, 19) : '—',
        outTime: d.outTime ? d.outTime.toISOString().slice(11, 19) : '—',
        otMinutesCalculated: rawOtMinutes,
        otMinutesApproved: approvedMin,
        otApprovalStatus: d.otApprovalStatus ?? '—',
        otSettlementType: d.otSettlementType ?? '—',
        dayType,
        factorApplied: factor,
        payableOtMinutes,
        payableStatus,
        edited,
        approvedByRole,
        otPayComputed: computedPay,
        otStart: d.shiftMaster?.endTime ?? null,
        rejectionReason: d.otApprovalStatus === 'rejected' ? d.otRejectionReason ?? null : null,
        isHolidayWorked: d.isHolidayWorked,
        isWeeklyOffWorked: d.isWeeklyOffWorked,
      };
    });

    // Match OT incentive slab
    // Slabs are on a month's OT hours — not matched for a week or a day.
    const matchedSlab = per.isRange ? null : otIncentiveSlabs.find(
      (s) => otHoursSource >= Number(s.minOtHours) && (s.maxOtHours === null || otHoursSource < Number(s.maxOtHours))
    ) ?? null;

    return {
      id: emp.id,
      employeeCode: emp.employeeCode,
      oldEmployeeCode: emp.oldEmployeeCode,
      employeeName: `${emp.firstName} ${emp.lastName ?? ''}`.trim(),
      department: jobInfo?.department?.name ?? '—',
      designation: jobInfo?.designation?.name ?? '—',
      overtimeAllowed: jobInfo?.overtimeAllowed ?? false,
      // Source: attendance summary
      otMinutesTotalSource: otMinutesTotal,
      otHoursSource: Number(otHoursSource.toFixed(2)),
      attendanceStatus: summary?.status ?? '—',
      payableDays: summary ? Number(summary.payableDays) : 0,
      lopDays: summary ? Number(summary.lopDays) : 0,
      // Source: per-day aggregation
      totalOtMinutesCalculated,
      totalOtMinutesApproved,
      totalPayableOtMinutes,
      totalPayableOtHours: Number((totalPayableOtMinutes / 60).toFixed(2)),
      totalOtDays: dailyRows.length,
      approvedCashDays: dailyRows.filter((d) => d.otApprovalStatus === 'approved' && d.otSettlementType === 'OT').length,
      compOffDays: dailyRows.filter((d) => d.otApprovalStatus === 'approved' && d.otSettlementType === 'COMP_OFF').length,
      pendingDays: dailyRows.filter((d) => d.otApprovalStatus?.startsWith('pending') ?? false).length,
      rejectedDays: dailyRows.filter((d) => d.otApprovalStatus === 'rejected').length,
      noWorkflowDays: dailyRows.filter((d) => d.otApprovalStatus === null && Number(d.otMinutesCalculated) > 0).length,
      // Computed: payroll
      otAmountComputed: payrollLine?.otAmount ?? 0,
      otIncentiveAmountComputed: payrollLine?.otIncentiveAmount ?? 0,
      lineStatus: payrollLine?.lineStatus ?? '—',
      // Config
      otPlanCode: otPlan?.code ?? '—',
      otBasis: otPlan?.otCalculationBasis ?? 'GROSS',
      otRateMultiplier: otPlan ? Number(otPlan.otRateMultiplier) : Number(jobInfo?.overtimeFactor ?? 1),
      applicableAfterMinutes: otPlan?.applicableAfterMinutes ?? 0,
      maxOtHoursPerDay: otPlan?.maxOtHoursPerDay ?? null,
      maxOtHoursPerWeek: otPlan?.maxOtHoursPerWeek ?? null,
      maxOtHoursPerMonth: otPlan?.maxOtHoursPerMonth ?? null,
      // Slab
      matchedSlabCode: matchedSlab?.code ?? null,
      matchedSlabType: matchedSlab?.flatBonusAmount != null ? 'FLAT_BONUS' : (matchedSlab ? 'MULTIPLIER' : null),
      matchedSlabFlatBonus: matchedSlab?.flatBonusAmount != null ? Number(matchedSlab.flatBonusAmount) : null,
      matchedSlabMultiplier: matchedSlab ? Number(matchedSlab.incentiveMultiplier) : null,
      // Per-day detail
      dailyBreakdown,
    };
  });

  // ── Totals ──
  const totals = rows.reduce(
    (acc, r) => {
      acc.otHoursSource += r.otHoursSource;
      acc.totalPayableOtHours += r.totalPayableOtHours;
      acc.otAmountComputed += r.otAmountComputed;
      acc.otIncentiveAmountComputed += r.otIncentiveAmountComputed;
      acc.employeesWithOt += r.totalOtDays > 0 ? 1 : 0;
      acc.approvedCashDays += r.approvedCashDays;
      acc.compOffDays += r.compOffDays;
      acc.pendingDays += r.pendingDays;
      acc.rejectedDays += r.rejectedDays;
      acc.noWorkflowDays += r.noWorkflowDays;
      return acc;
    },
    {
      otHoursSource: 0, totalPayableOtHours: 0, otAmountComputed: 0,
      otIncentiveAmountComputed: 0, employeesWithOt: 0,
      approvedCashDays: 0, compOffDays: 0, pendingDays: 0, rejectedDays: 0, noWorkflowDays: 0,
    }
  );

  // Not HR: the same per-day OT detail, without pay amounts, slab or plan config, and no CSV.
  if (!isHr) {
    if (format === 'csv') {
      return NextResponse.json({ error: 'Export is available to HR only' }, { status: 403 });
    }
    return NextResponse.json({
      run: null,
      otPlan: null,
      rows: rows.map((r) => ({
        ...r,
        otAmountComputed: 0,
        otIncentiveAmountComputed: 0,
        lineStatus: '—',
        matchedSlabCode: null,
        matchedSlabType: null,
        matchedSlabFlatBonus: null,
        matchedSlabMultiplier: null,
      })),
      totals: { ...totals, otAmountComputed: 0, otIncentiveAmountComputed: 0 },
      viewer,
      period: periodInfo,
    });
  }

  // ── CSV export ──
  if (format === 'csv') {
    if (detail) {
      const headers = [
        EMP_ID_LABEL, 'Employee Name', 'Department', 'Date', 'Day',
        'Shift Code', 'Attendance Status', 'In Time', 'Out Time',
        'OT Calc Min', 'OT Approved Min', 'Approval Status', 'Settlement Type',
        'Day Type', 'Factor', 'Payable OT Min', 'Payable Status',
      ];
      const csvRows: (string | number)[][] = [];
      for (const r of rows) {
        for (const d of r.dailyBreakdown) {
          csvRows.push([
            empId(r), r.employeeName, r.department, d.date, d.dayOfWeek,
            d.shiftCode, d.status, d.inTime, d.outTime,
            d.otMinutesCalculated, d.otMinutesApproved ?? '', d.otApprovalStatus, d.otSettlementType,
            d.dayType, d.factorApplied.toFixed(2), d.payableOtMinutes, d.payableStatus,
          ]);
        }
      }
      // Columns hidden on the summary table (Emp ID / Name / Dept…) drop here too (?cols=); unchanged without it.
      const out = arrangeTable(headers, csvRows, screenTablesFrom(searchParams), { aliases: SUMMARY_ALIASES });
      const csv = [out.headers.join(','), ...out.rows.map((r) => r.map((v) => `"${v}"`).join(','))].join('\n');
      return new NextResponse(csv, {
        headers: { 'Content-Type': 'text/csv', 'Content-Disposition': `attachment; filename="attendance_ot_detail_${fileTag}.csv"` },
      });
    }

    const headers = [
      EMP_ID_LABEL, 'Employee Name', 'Department', 'OT Allowed',
      'OT Hours (Summary)', 'Payable OT Hours (Per-Day)', 'OT Days',
      'Approved Cash', 'Comp-Off', 'Pending', 'Rejected', 'No Workflow',
      'OT Amount (Payroll)', 'OT Incentive (Payroll)',
      'OT Plan', 'OT Basis', 'Rate Multiplier',
      'Slab Code', 'Slab Type', 'Flat Bonus', 'Multiplier',
      'Attendance Status', 'Line Status',
    ];
    const csvRows = rows.map((r) => [
      empId(r), r.employeeName, r.department, r.overtimeAllowed ? 'Yes' : 'No',
      r.otHoursSource.toFixed(2), r.totalPayableOtHours.toFixed(2), r.totalOtDays,
      r.approvedCashDays, r.compOffDays, r.pendingDays, r.rejectedDays, r.noWorkflowDays,
      r.otAmountComputed.toFixed(2), r.otIncentiveAmountComputed.toFixed(2),
      r.otPlanCode, r.otBasis, r.otRateMultiplier.toFixed(2),
      r.matchedSlabCode ?? '—', r.matchedSlabType ?? '—', r.matchedSlabFlatBonus ?? '', r.matchedSlabMultiplier ?? '',
      r.attendanceStatus, r.lineStatus,
    ]);
    // Same column order / hidden columns as the table on screen (?cols=); unchanged without it.
    const out = arrangeTable(headers, csvRows, screenTablesFrom(searchParams), { aliases: SUMMARY_ALIASES });
    const csv = [out.headers.join(','), ...out.rows.map((r) => r.map((v) => `"${v}"`).join(','))].join('\n');
    return new NextResponse(csv, {
      headers: { 'Content-Type': 'text/csv', 'Content-Disposition': `attachment; filename="attendance_ot_summary_${fileTag}.csv"` },
    });
  }

  // ── JSON ──
  if (detail) {
    const flatDaily: Array<Record<string, unknown>> = [];
    for (const r of rows) {
      for (const d of r.dailyBreakdown) {
        flatDaily.push({
          employeeCode: r.employeeCode, oldEmployeeCode: r.oldEmployeeCode, employeeName: r.employeeName, department: r.department,
          ...d,
        });
      }
    }
    return NextResponse.json({
      run: run ? { id: run.id, status: run.status } : null,
      otPlan: otPlan ? {
        code: otPlan.code, name: otPlan.name, otBasis: otPlan.otCalculationBasis,
        rateMultiplier: Number(otPlan.otRateMultiplier),
        applicableAfterMinutes: otPlan.applicableAfterMinutes,
        maxOtHoursPerDay: otPlan.maxOtHoursPerDay,
        maxOtHoursPerWeek: otPlan.maxOtHoursPerWeek,
        maxOtHoursPerMonth: otPlan.maxOtHoursPerMonth,
      } : null,
      rows: flatDaily,
      totals,
      viewer,
      period: periodInfo,
    });
  }

  return NextResponse.json({
    run: run ? { id: run.id, status: run.status } : null,
    otPlan: otPlan ? {
      code: otPlan.code, name: otPlan.name, otBasis: otPlan.otCalculationBasis,
      rateMultiplier: Number(otPlan.otRateMultiplier),
      applicableAfterMinutes: otPlan.applicableAfterMinutes,
      maxOtHoursPerDay: otPlan.maxOtHoursPerDay,
      maxOtHoursPerWeek: otPlan.maxOtHoursPerWeek,
      maxOtHoursPerMonth: otPlan.maxOtHoursPerMonth,
    } : null,
    rows,
    totals,
    viewer,
    period: periodInfo,
  });
}
