/**
 * GET /api/reports/payroll/salary-comparison?year=X&month=Y[&format=csv]
 *
 * Per-employee two-month salary comparison (KUN "Salary-comparision"
 * format): current month's gross + incentive vs the previous month's, with
 * the difference and revised %. Covers every employee in either run — new
 * joiners show as additions, leavers as deletions.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { arrangeTable, screenTablesFrom } from '@/lib/reportExportOrder';
import { EMP_ID_LABEL } from '@/lib/employeeId';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';

const PAYABLE = ['OK', 'PROCESSED', 'PAID'];
const inc = (l: { otAmount: unknown; otIncentiveAmount: unknown; performanceIncentive: unknown }) =>
  Number(l.otAmount) + Number(l.otIncentiveAmount) + Number(l.performanceIncentive);

function prevMonth(year: number, month: number) {
  return month === 1 ? { year: year - 1, month: 12 } : { year, month: month - 1 };
}

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'payroll.processing.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { searchParams } = new URL(request.url);
  const year = parseInt(searchParams.get('year') ?? '0');
  const month = parseInt(searchParams.get('month') ?? '0');
  const format = searchParams.get('format');
  if (!year || !month) return NextResponse.json({ error: 'year and month are required' }, { status: 400 });

  // Finalised runs only (APPROVED / LOCKED / POSTED), the same rule as the
  // Comparison Statement and FY reports — a CALCULATED run is still a draft
  // and must not be compared as if it had been paid.
  const FINAL = ['APPROVED', 'LOCKED', 'POSTED'];
  const cur = await prisma.payrollRun.findFirst({ where: { companyId: scope.companyId, year, month } });
  if (!cur) return NextResponse.json({ error: 'No payroll run for this period' }, { status: 404 });
  if (!FINAL.includes(cur.status)) {
    return NextResponse.json({ error: `The ${month}/${year} payroll run is ${cur.status} — only approved, locked or posted months can be compared.` }, { status: 409 });
  }
  const pm = prevMonth(year, month);
  const prev = await prisma.payrollRun.findFirst({ where: { companyId: scope.companyId, year: pm.year, month: pm.month, status: { in: FINAL } } });

  const EMP = {
    select: {
      employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true,
      jobInfos: { where: { effectiveTo: null }, take: 1, select: { department: { select: { name: true } }, designation: { select: { name: true } } } },
    },
  };

  async function lines(runId: number | null) {
    if (!runId) return [];
    return prisma.payrollLine.findMany({
      where: { payrollRunId: runId, status: { in: PAYABLE } },
      include: { employee: EMP },
    });
  }

  const [curLines, prevLines] = await Promise.all([lines(cur.id), lines(prev?.id ?? null)]);
  const prevByEmp = new Map(prevLines.map((l) => [l.employeeId, l]));

  const rows = curLines.map((l, i) => {
    const p = prevByEmp.get(l.employeeId);
    const prevGross = p ? Number(p.grossEarnings) : 0;
    const prevInc = p ? inc(p) : 0;
    const curGross = Number(l.grossEarnings);
    const curInc = inc(l);
    const grossDiff = curGross - prevGross;
    const incDiff = curInc - prevInc;
    return {
      id: l.employeeId ?? i,
      employeeCode: l.employee.oldEmployeeCode ?? l.employee.employeeCode,
      employeeName: `${l.employee.firstName} ${l.employee.lastName}`.trim(),
      department: l.employee.jobInfos[0]?.department?.name ?? null,
      designation: l.employee.jobInfos[0]?.designation?.name ?? null,
      joinedThisMonth: !p,
      leftThisMonth: false,
      prevGross, curGross, grossDiff,
      prevIncentive: prevInc, curIncentive: curInc, incDiff,
      revisedPct: prevGross > 0 ? Number(((grossDiff / prevGross) * 100).toFixed(2)) : null,
    };
  }).sort((a, b) => a.employeeCode.localeCompare(b.employeeCode));

  // Employees only in the previous month — the deletions.
  const curIds = new Set(curLines.map((l) => l.employeeId));
  const leftRows = prevLines
    .filter((l) => !curIds.has(l.employeeId))
    .map((l, i) => ({
      id: l.employeeId ?? i,
      employeeCode: l.employee.oldEmployeeCode ?? l.employee.employeeCode,
      employeeName: `${l.employee.firstName} ${l.employee.lastName}`.trim(),
      department: l.employee.jobInfos[0]?.department?.name ?? null,
      designation: l.employee.jobInfos[0]?.designation?.name ?? null,
      joinedThisMonth: false,
      leftThisMonth: true,
      prevGross: Number(l.grossEarnings), curGross: 0, grossDiff: -Number(l.grossEarnings),
      prevIncentive: inc(l), curIncentive: 0, incDiff: -inc(l),
      revisedPct: null,
    }));

  const all = [...rows, ...leftRows];
  const totals = all.reduce(
    (t, r) => ({ prevGross: t.prevGross + r.prevGross, curGross: t.curGross + r.curGross, prevIncentive: t.prevIncentive + r.prevIncentive, curIncentive: t.curIncentive + r.curIncentive }),
    { prevGross: 0, curGross: 0, prevIncentive: 0, curIncentive: 0 }
  );

  if (format === 'csv') {
    const head = [EMP_ID_LABEL, 'Emp. Name', 'Department', 'Designation', `Gross ${pm.month}/${pm.year}`, `Incentive ${pm.month}/${pm.year}`, `Gross ${month}/${year}`, `Incentive ${month}/${year}`, 'Gross Diff.', 'Inc. Diff.', 'Revised %', 'Remark'];
    const body = all.map((r) => [
      r.employeeCode, r.employeeName, r.department ?? '', r.designation ?? '',
      r.prevGross, r.prevIncentive, r.curGross, r.curIncentive,
      r.grossDiff.toFixed(2), r.incDiff.toFixed(2), r.revisedPct ?? '',
      r.joinedThisMonth ? 'Joined' : r.leftThisMonth ? 'Left' : '',
    ]);
    // Quote every cell: a comma in a name/department/designation shifted columns.
    const cell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    // Same column order / hidden columns as the table on screen (?cols=); unchanged without it.
    const out = arrangeTable(head, body, screenTablesFrom(searchParams), {
      aliases: {
        'Emp. Name': 'Employee',
        [`Gross ${pm.month}/${pm.year}`]: 'Gross (Prev)',
        [`Incentive ${pm.month}/${pm.year}`]: 'Inc. (Prev)',
        [`Gross ${month}/${year}`]: 'Gross (Cur)',
        [`Incentive ${month}/${year}`]: 'Inc. (Cur)',
      },
    });
    return new NextResponse([out.headers.map(cell).join(','), ...out.rows.map((r) => r.map(cell).join(','))].join('\n'), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="salary_comparison_${year}_${month}.csv"`,
        'X-Export-Count': String(all.length),
      },
    });
  }

  return NextResponse.json({ period: { year, month }, previous: prev ? { year: pm.year, month: pm.month } : null, rows: all, totals });
}
