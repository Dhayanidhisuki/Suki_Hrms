/**
 * GET /api/reports/attendance/comp-off?year=X&month=Y&format=csv&detail=1
 *     or ?period=week|day&from=&to= — transactions, requests and OT matches in those days;
 *     balances are always as of today.
 *
 * Comp-Off Report — comp-off balances, transactions, and requests
 * matching with OT payroll (COMP_OFF settlements).
 *
 * For each employee:
 *   - Balance: current comp-off balance, earned, used, expired, encashed.
 *   - Transactions: per-transaction log (CREDIT from OT approval, DEBIT
 *     from leave, EXPIRE, ENCASH) with source type and date.
 *   - Requests: CompOffRequest rows (worked date, requested date, status).
 *   - OT matching: DailyAttendance rows settled as COMP_OFF — the OT
 *     that was converted to comp-off instead of cash payout.
 *   - Policy: CompOffPolicy config (min qualifying hours, expiry, encashment).
 *
 * `?detail=1` returns per-transaction rows for all employees (flat list).
 */

import { cycleRuleForCompany } from '@/lib/salaryCycleDb';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { empId, EMP_ID_LABEL } from '@/lib/employeeId';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { isPeriodError, parseReportPeriod } from '@/lib/reportPeriod';
import { generateReportTablePdf, type PdfColumn } from '@/lib/reportTablePdf';
import { arrangeList, arrangeTable, screenTablesFrom } from '@/lib/reportExportOrder';

const MONTH_NAMES = ['', 'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/**
 * Summary export header → on-screen column ("Per-Employee Comp-Off" table),
 * where the names differ — so the summary CSV/PDF can follow the screen.
 * The transaction-detail CSV drops the same hidden identity columns; the detail PDF stays as it is.
 */
const SUMMARY_SCREEN = {
  aliases: {
    'Employee Name': 'Name',
    Department: 'Dept',
    'Current Balance': 'Current Bal',
    Balance: 'Current Bal',
    Earned: 'Total Earned',
    Used: 'Total Used',
    'Credits (This Month)': 'Credits (Month)',
    'Cr (Mth)': 'Credits (Month)',
    'Debits (This Month)': 'Debits (Month)',
    'Dr (Mth)': 'Debits (Month)',
    Reqs: 'Requests',
    Pend: 'Pending',
    'OT C-Off Days': 'OT Comp-Off Days',
  },
};

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'workforce.attendance.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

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

  // ── Fetch comp-off policy ──
  const policy = await prisma.compOffPolicy.findUnique({
    where: { companyId: scope.companyId },
  });

  // ── Fetch employees ──
  const employees = await prisma.employee.findMany({
    where: { companyId: scope.companyId, deletedAt: null, isActive: true },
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
    orderBy: { employeeCode: 'asc' },
  });

  // ── Fetch comp-off balances ──
  const balances = await prisma.compOffBalance.findMany({
    where: { employeeId: { in: employees.map((e) => e.id) } },
  });
  const balanceByEmp = new Map(balances.map((b) => [b.employeeId, b]));

  // ── Fetch comp-off transactions for the month ──
  const transactions = await prisma.compOffTransaction.findMany({
    where: {
      employeeId: { in: employees.map((e) => e.id) },
      date: { gte: monthStart, lt: monthEnd },
    },
    orderBy: { date: 'asc' },
  });
  const txnByEmp = new Map<number, typeof transactions>();
  for (const t of transactions) {
    const list = txnByEmp.get(t.employeeId) ?? [];
    list.push(t);
    txnByEmp.set(t.employeeId, list);
  }

  // ── Fetch comp-off requests for the month ──
  const requests = await prisma.compOffRequest.findMany({
    where: {
      employeeId: { in: employees.map((e) => e.id) },
      workedDate: { gte: monthStart, lt: monthEnd },
    },
    orderBy: { workedDate: 'asc' },
  });
  const reqByEmp = new Map<number, typeof requests>();
  for (const r of requests) {
    const list = reqByEmp.get(r.employeeId) ?? [];
    list.push(r);
    reqByEmp.set(r.employeeId, list);
  }

  // ── Fetch DailyAttendance rows settled as COMP_OFF (OT matching) ──
  const compOffOtRows = await prisma.dailyAttendance.findMany({
    where: {
      employeeId: { in: employees.map((e) => e.id) },
      date: { gte: monthStart, lt: monthEnd },
      otApprovalStatus: 'approved',
      otSettlementType: 'COMP_OFF',
    },
    include: {
      shiftMaster: { select: { code: true, name: true } },
    },
    orderBy: { date: 'asc' },
  });
  const compOffOtByEmp = new Map<number, typeof compOffOtRows>();
  for (const d of compOffOtRows) {
    const list = compOffOtByEmp.get(d.employeeId) ?? [];
    list.push(d);
    compOffOtByEmp.set(d.employeeId, list);
  }

  // ── Build per-employee rows ──
  const rows = employees.map((emp) => {
    const jobInfo = emp.jobInfos[0];
    const balance = balanceByEmp.get(emp.id);
    const txns = txnByEmp.get(emp.id) ?? [];
    const reqs = reqByEmp.get(emp.id) ?? [];
    const otCompOffs = compOffOtByEmp.get(emp.id) ?? [];

    // Transaction breakdown
    const txnBreakdown = txns.map((t) => ({
      id: t.id,
      date: t.date.toISOString().slice(0, 10),
      type: t.type, // CREDIT | DEBIT | EXPIRE | ENCASH
      days: Number(t.days),
      balanceAfter: Number(t.balanceAfter),
      reason: t.reason,
      sourceType: t.sourceType, // OT_APPROVAL | LEAVE | MANUAL | EXPIRY
      sourceId: t.sourceId,
    }));

    // Request breakdown
    const reqBreakdown = reqs.map((r) => ({
      id: r.id,
      workedDate: r.workedDate.toISOString().slice(0, 10),
      requestedDate: r.requestedDate.toISOString().slice(0, 10),
      status: r.status,
      reason: r.reason,
      approvedAt: r.approvedAt ? r.approvedAt.toISOString().slice(0, 10) : null,
      rejectionReason: r.rejectionReason,
    }));

    // OT COMP_OFF matching breakdown
    const otCompOffBreakdown = otCompOffs.map((d) => ({
      id: d.id,
      date: d.date.toISOString().slice(0, 10),
      dayOfWeek: d.date.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' }),
      shiftCode: d.shiftMaster?.code ?? '—',
      shiftName: d.shiftMaster?.name ?? '—',
      status: d.status,
      otMinutesCalculated: Number(d.otMinutesCalculated ?? 0),
      otMinutesApproved: d.otMinutesApproved ? Number(d.otMinutesApproved) : null,
      isHolidayWorked: d.isHolidayWorked,
      isWeeklyOffWorked: d.isWeeklyOffWorked,
      otManagerActionAt: d.otManagerActionAt ? d.otManagerActionAt.toISOString().slice(0, 10) : null,
      otHrActionAt: d.otHrActionAt ? d.otHrActionAt.toISOString().slice(0, 10) : null,
    }));

    // Transaction totals
    const credits = txns.filter((t) => t.type === 'CREDIT').reduce((s, t) => s + Number(t.days), 0);
    const debits = txns.filter((t) => t.type === 'DEBIT').reduce((s, t) => s + Math.abs(Number(t.days)), 0);
    const expired = txns.filter((t) => t.type === 'EXPIRE').reduce((s, t) => s + Math.abs(Number(t.days)), 0);
    const encashed = txns.filter((t) => t.type === 'ENCASH').reduce((s, t) => s + Math.abs(Number(t.days)), 0);

    return {
      id: emp.id,
      employeeCode: emp.employeeCode,
      oldEmployeeCode: emp.oldEmployeeCode,
      employeeName: `${emp.firstName} ${emp.lastName ?? ''}`.trim(),
      department: jobInfo?.department?.name ?? '—',
      // Balance
      currentBalance: balance ? Number(balance.balance) : 0,
      totalEarned: balance ? Number(balance.earned) : 0,
      totalUsed: balance ? Number(balance.used) : 0,
      totalExpired: balance ? Number(balance.expired) : 0,
      totalEncashed: balance ? Number(balance.encashed) : 0,
      // This month's transactions
      txnCount: txns.length,
      creditsThisMonth: credits,
      debitsThisMonth: debits,
      expiredThisMonth: expired,
      encashedThisMonth: encashed,
      // Requests
      requestCount: reqs.length,
      approvedRequests: reqs.filter((r) => r.status === 'approved').length,
      pendingRequests: reqs.filter((r) => r.status === 'pending').length,
      rejectedRequests: reqs.filter((r) => r.status === 'rejected').length,
      // OT COMP_OFF matching
      otCompOffCount: otCompOffs.length,
      otCompOffMinutes: otCompOffs.reduce((s, d) => s + Number(d.otMinutesCalculated ?? 0), 0),
      // Detail
      txnBreakdown,
      reqBreakdown,
      otCompOffBreakdown,
    };
  });

  // Filter to employees with any comp-off activity
  const rowsWithData = rows.filter((r) =>
    r.currentBalance > 0 || r.txnCount > 0 || r.requestCount > 0 || r.otCompOffCount > 0
  );

  // ── Totals ──
  const totals = rowsWithData.reduce(
    (acc, r) => {
      acc.currentBalance += r.currentBalance;
      acc.totalEarned += r.totalEarned;
      acc.totalUsed += r.totalUsed;
      acc.creditsThisMonth += r.creditsThisMonth;
      acc.debitsThisMonth += r.debitsThisMonth;
      acc.expiredThisMonth += r.expiredThisMonth;
      acc.encashedThisMonth += r.encashedThisMonth;
      acc.otCompOffCount += r.otCompOffCount;
      acc.otCompOffMinutes += r.otCompOffMinutes;
      acc.pendingRequests += r.pendingRequests;
      return acc;
    },
    {
      currentBalance: 0, totalEarned: 0, totalUsed: 0,
      creditsThisMonth: 0, debitsThisMonth: 0, expiredThisMonth: 0, encashedThisMonth: 0,
      otCompOffCount: 0, otCompOffMinutes: 0, pendingRequests: 0,
    }
  );

  // ── CSV export ──
  if (format === 'pdf') {
    const company = await prisma.company.findUnique({ where: { id: scope.companyId }, select: { name: true } });
    const period = per.isRange ? `For ${per.label}` : `For the month of ${MONTH_NAMES[month]} ${year}`;

    if (detail) {
      // Same flattening the detail CSV/JSON use — one row per transaction,
      // carrying its employee down from the grouped structure.
      const txnRows = rowsWithData.flatMap((r) =>
        r.txnBreakdown.map((t) => ({ ...t, employeeCode: r.employeeCode, oldEmployeeCode: r.oldEmployeeCode, employeeName: r.employeeName, department: r.department }))
      );
      const pdfBytes = await generateReportTablePdf({
        title: `${company?.name ?? 'Company'} — Comp-Off Report (Transaction Detail)`,
        subtitle: period,
        columns: [
          { label: 'Sl No', width: 32, value: (_r, i) => String(i + 1) },
          { label: EMP_ID_LABEL, width: 60, value: (r) => empId(r) },
          { label: 'Employee Name', width: 125, value: (r) => r.employeeName },
          { label: 'Department', width: 100, value: (r) => r.department },
          { label: 'Date', width: 62, value: (r) => r.date },
          { label: 'Type', width: 52, value: (r) => r.type },
          { label: 'Days', width: 42, align: 'right', value: (r) => r.days.toFixed(2) },
          { label: 'Balance After', width: 60, align: 'right', value: (r) => r.balanceAfter.toFixed(2) },
          { label: 'Source', width: 78, value: (r) => r.sourceType ?? '' },
          { label: 'Reason', width: 120, value: (r) => r.reason ?? '' },
        ],
        rows: txnRows,
        footer: [{ label: 'Transactions', value: String(txnRows.length) }],
        emptyMessage: 'No comp-off transactions for this period.',
      });
      return new NextResponse(Buffer.from(pdfBytes), {
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': `attachment; filename="comp_off_detail_${fileTag}.pdf"`,
        },
      });
    }

    const pdfBytes = await generateReportTablePdf({
      title: `${company?.name ?? 'Company'} — Comp-Off Report (Summary)`,
      subtitle: period,
      // Same column order / hidden columns as the table on screen (?cols=); unchanged without it.
      columns: arrangeList([
        { label: 'Sl No', width: 30, value: (_r, i) => String(i + 1) },
        { label: EMP_ID_LABEL, width: 58, value: (r) => empId(r) },
        { label: 'Employee Name', width: 118, value: (r) => r.employeeName },
        { label: 'Department', width: 92, value: (r) => r.department },
        { label: 'Balance', width: 48, align: 'right', value: (r) => r.currentBalance.toFixed(2) },
        { label: 'Earned', width: 45, align: 'right', value: (r) => r.totalEarned.toFixed(2) },
        { label: 'Used', width: 45, align: 'right', value: (r) => r.totalUsed.toFixed(2) },
        { label: 'Expired', width: 45, align: 'right', value: (r) => r.totalExpired.toFixed(2) },
        { label: 'Encashed', width: 50, align: 'right', value: (r) => r.totalEncashed.toFixed(2) },
        { label: 'Cr (Mth)', width: 46, align: 'right', value: (r) => r.creditsThisMonth.toFixed(2) },
        { label: 'Dr (Mth)', width: 46, align: 'right', value: (r) => r.debitsThisMonth.toFixed(2) },
        { label: 'Reqs', width: 36, align: 'right', value: (r) => String(r.requestCount) },
        { label: 'Apprvd', width: 42, align: 'right', value: (r) => String(r.approvedRequests) },
        { label: 'Pend', width: 36, align: 'right', value: (r) => String(r.pendingRequests) },
        { label: 'Rejtd', width: 36, align: 'right', value: (r) => String(r.rejectedRequests) },
        { label: 'OT C-Off Days', width: 62, align: 'right', value: (r) => String(r.otCompOffCount) },
        { label: 'OT C-Off Mins', width: 62, align: 'right', value: (r) => String(r.otCompOffMinutes) },
      ] satisfies PdfColumn<(typeof rowsWithData)[number]>[], (c) => c.label, screenTablesFrom(searchParams), SUMMARY_SCREEN),
      rows: rowsWithData,
      footer: [
        { label: 'Employees', value: String(rowsWithData.length) },
        { label: 'Total Balance', value: rowsWithData.reduce((s, r) => s + r.currentBalance, 0).toFixed(2) },
      ],
      emptyMessage: 'No comp-off records for this period.',
    });
    return new NextResponse(Buffer.from(pdfBytes), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="comp_off_summary_${fileTag}.pdf"`,
      },
    });
  }

  if (format === 'csv') {
    if (detail) {
      // Per-transaction CSV
      const headers = [
        EMP_ID_LABEL, 'Employee Name', 'Department', 'Date',
        'Type', 'Days', 'Balance After', 'Source Type', 'Reason',
      ];
      const csvRows: string[][] = [];
      for (const r of rowsWithData) {
        for (const t of r.txnBreakdown) {
          csvRows.push([
            empId(r), r.employeeName, r.department, t.date,
            t.type, t.days.toFixed(2), t.balanceAfter.toFixed(2),
            t.sourceType ?? '', t.reason ?? '',
          ]);
        }
      }
      // Columns hidden on the summary table (Emp ID / Name / Dept) drop here too (?cols=); unchanged without it.
      const out = arrangeTable(headers, csvRows, screenTablesFrom(searchParams), SUMMARY_SCREEN);
      const csv = [out.headers.join(','), ...out.rows.map((r) => r.map((v) => `"${v}"`).join(','))].join('\n');
      return new NextResponse(csv, {
        headers: { 'Content-Type': 'text/csv', 'Content-Disposition': `attachment; filename="comp_off_detail_${fileTag}.csv"` },
      });
    }

    // Summary CSV
    const headers = [
      EMP_ID_LABEL, 'Employee Name', 'Department',
      'Current Balance', 'Total Earned', 'Total Used', 'Total Expired', 'Total Encashed',
      'Credits (This Month)', 'Debits (This Month)', 'Expired (This Month)', 'Encashed (This Month)',
      'Requests', 'Approved', 'Pending', 'Rejected',
      'OT Comp-Off Days', 'OT Comp-Off Minutes',
    ];
    const csvRows = rowsWithData.map((r) => [
      empId(r), r.employeeName, r.department,
      r.currentBalance.toFixed(2), r.totalEarned.toFixed(2), r.totalUsed.toFixed(2),
      r.totalExpired.toFixed(2), r.totalEncashed.toFixed(2),
      r.creditsThisMonth.toFixed(2), r.debitsThisMonth.toFixed(2),
      r.expiredThisMonth.toFixed(2), r.encashedThisMonth.toFixed(2),
      r.requestCount, r.approvedRequests, r.pendingRequests, r.rejectedRequests,
      r.otCompOffCount, r.otCompOffMinutes,
    ]);
    // Same column order / hidden columns as the table on screen (?cols=); unchanged without it.
    const out = arrangeTable(headers, csvRows, screenTablesFrom(searchParams), SUMMARY_SCREEN);
    const csv = [out.headers.join(','), ...out.rows.map((r) => r.map((v) => `"${v}"`).join(','))].join('\n');
    return new NextResponse(csv, {
      headers: { 'Content-Type': 'text/csv', 'Content-Disposition': `attachment; filename="comp_off_summary_${fileTag}.csv"` },
    });
  }

  // ── JSON ──
  if (detail) {
    const flatTxns: Array<Record<string, unknown>> = [];
    for (const r of rowsWithData) {
      for (const t of r.txnBreakdown) {
        flatTxns.push({
          employeeCode: r.employeeCode, oldEmployeeCode: r.oldEmployeeCode, employeeName: r.employeeName, department: r.department,
          ...t,
        });
      }
    }
    return NextResponse.json({
      policy: policy ? {
        minQualifyingHours: policy.minQualifyingHours,
        qualifyingDayTypes: policy.qualifyingDayTypes,
        expiryMonths: policy.expiryMonths,
        allowEncashment: policy.allowEncashment,
        encashmentRatePerDay: policy.encashmentRatePerDay ? Number(policy.encashmentRatePerDay) : null,
        autoCreditOnApproval: policy.autoCreditOnApproval,
      } : null,
      period: { year, month, mode: per.mode, from: per.from, to: per.to, label: per.label },
      rows: flatTxns,
      totals,
    });
  }

  return NextResponse.json({
    policy: policy ? {
      minQualifyingHours: policy.minQualifyingHours,
      qualifyingDayTypes: policy.qualifyingDayTypes,
      expiryMonths: policy.expiryMonths,
      allowEncashment: policy.allowEncashment,
      encashmentRatePerDay: policy.encashmentRatePerDay ? Number(policy.encashmentRatePerDay) : null,
      autoCreditOnApproval: policy.autoCreditOnApproval,
    } : null,
    period: { year, month, mode: per.mode, from: per.from, to: per.to, label: per.label },
    rows: rowsWithData,
    totals,
  });
}
