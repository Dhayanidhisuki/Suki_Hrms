/**
 * GET /api/reports/payroll/reconciliation-movement?year=X&month=Y[&format=csv]
 *
 * Salary Reconciliation (KUN "Reconciliation Report" format): month-over-month
 * movement of every pay head. For each salary component the previous month's
 * total (A), then additions (employees who joined the current run), deletions
 * (employees only in the previous run) and changes (diff for employees in both)
 * that arrive at the current month's total (B).
 *
 * A + additions − deletions + changes = B holds per component by construction.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { arrangeSheet, screenTablesFrom } from '@/lib/reportExportOrder';

const PAYABLE = ['OK', 'PROCESSED', 'PAID'];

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

  const cur = await prisma.payrollRun.findFirst({ where: { companyId: scope.companyId, year, month } });
  if (!cur) return NextResponse.json({ error: 'No payroll run for this period' }, { status: 404 });
  const pm = prevMonth(year, month);
  const prev = await prisma.payrollRun.findFirst({ where: { companyId: scope.companyId, year: pm.year, month: pm.month } });

  // Per-employee per-component amounts for each run.
  async function componentMap(runId: number | null) {
    if (!runId) return new Map<number, Map<number, number>>();
    const rows = await prisma.payrollLine.findMany({
      where: { payrollRunId: runId, status: { in: PAYABLE } },
      select: { employeeId: true, components: { select: { salaryComponentId: true, amount: true } } },
    });
    const byEmp = new Map<number, Map<number, number>>();
    for (const line of rows) {
      const comps = new Map<number, number>();
      for (const c of line.components) comps.set(c.salaryComponentId, (comps.get(c.salaryComponentId) ?? 0) + Number(c.amount));
      byEmp.set(line.employeeId, comps);
    }
    return byEmp;
  }

  const [curMap, prevMap, components] = await Promise.all([
    componentMap(cur.id),
    componentMap(prev?.id ?? null),
    prisma.salaryComponent.findMany({ where: { deletedAt: null }, select: { id: true, code: true, name: true, type: true }, orderBy: { id: 'asc' } }),
  ]);

  const compById = new Map(components.map((c) => [c.id, c]));
  const curEmps = [...curMap.keys()];
  const prevEmps = [...prevMap.keys()];
  const joined = curEmps.filter((e) => !prevMap.has(e));
  const left = prevEmps.filter((e) => !curMap.has(e));
  const stayed = curEmps.filter((e) => prevMap.has(e));

  const allCompIds = new Set<number>();
  for (const m of [curMap, prevMap]) for (const comps of m.values()) for (const id of comps.keys()) allCompIds.add(id);

  const rows = [...allCompIds].sort((a, b) => a - b).map((compId) => {
    const comp = compById.get(compId);
    let prevTotal = 0, additions = 0, deletions = 0, changes = 0, curTotal = 0;
    // A — the full previous-month amount (stayed + leavers).
    for (const comps of prevMap.values()) prevTotal += comps.get(compId) ?? 0;
    // B — the full current-month amount (stayed + joiners).
    for (const comps of curMap.values()) curTotal += comps.get(compId) ?? 0;
    for (const e of joined) additions += curMap.get(e)!.get(compId) ?? 0;
    for (const e of left) deletions += prevMap.get(e)!.get(compId) ?? 0;
    for (const e of stayed) changes += (curMap.get(e)!.get(compId) ?? 0) - (prevMap.get(e)!.get(compId) ?? 0);
    return {
      id: compId,
      component: comp ? `${comp.name} (${comp.code})` : `Component #${compId}`,
      type: comp?.type ?? 'unknown',
      prevTotal: Math.round(prevTotal * 100) / 100,
      additions: Math.round(additions * 100) / 100,
      deletions: Math.round(deletions * 100) / 100,
      changes: Math.round(changes * 100) / 100,
      currentTotal: Math.round(curTotal * 100) / 100,
    };
  });

  const totals = rows.reduce(
    (t, r) => ({
      prevTotal: t.prevTotal + r.prevTotal, additions: t.additions + r.additions,
      deletions: t.deletions + r.deletions, changes: t.changes + r.changes, currentTotal: t.currentTotal + r.currentTotal,
    }),
    { prevTotal: 0, additions: 0, deletions: 0, changes: 0, currentTotal: 0 }
  );

  const result = {
    period: { year, month },
    previous: prev ? { year: pm.year, month: pm.month } : null,
    headcount: { previous: prevEmps.length, joined: joined.length, left: left.length, current: curEmps.length },
    rows,
    totals,
  };

  if (format === 'csv') {
    const prevHead = `As per ${pm.month}/${pm.year} (A)`;
    const curHead = `As per ${month}/${year} (B)`;
    const head = ['Pay Head', 'Type', prevHead, 'Additions (Joined)', 'Deletions (Left)', 'Increments/Changes', curHead];
    const body = rows.map((r) => [r.component, r.type, r.prevTotal, r.additions, r.deletions, r.changes, r.currentTotal]);
    const totalRow = ['TOTAL', '', totals.prevTotal, totals.additions, totals.deletions, totals.changes, totals.currentTotal];
    // Same column order / hidden columns as the table on screen (?cols=), TOTAL row
    // included; unchanged without it.
    const out = arrangeSheet({ header: head, rows: body, totalRow }, screenTablesFrom(searchParams), {
      aliases: { [prevHead]: 'Prev Month (A)', [curHead]: 'Current Month (B)' },
      table: 'Pay-head movement',
    });
    return new NextResponse([out.header.join(','), ...[...out.rows, out.totalRow ?? []].map((r) => r.join(','))].join('\n'), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="salary_reconciliation_${year}_${month}.csv"`,
        'X-Export-Count': String(rows.length),
      },
    });
  }

  return NextResponse.json(result);
}
