/**
 * GET /api/reports/payroll/salary-bands?runId=X[&format=csv]
 *
 * Department-wise Value-wise salary break-up (KUN
 * "11_DEPARTMENTWISE-VALUEWISE" format): employee count per department per
 * gross-salary band (0–20k, 20–40k, 40–60k, 60–80k, 80–100k, 100–150k, 150k+).
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { arrangeTable, screenTablesFrom } from '@/lib/reportExportOrder';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';

const PAYABLE = ['OK', 'PROCESSED', 'PAID'];
const BANDS: Array<{ label: string; min: number; max: number }> = [
  { label: '0-20', min: 0, max: 20000 },
  { label: '20-40', min: 20000, max: 40000 },
  { label: '40-60', min: 40000, max: 60000 },
  { label: '60-80', min: 60000, max: 80000 },
  { label: '80-100', min: 80000, max: 100000 },
  { label: '100-150', min: 100000, max: 150000 },
  { label: 'above 150', min: 150000, max: Infinity },
];

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'payroll.processing.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { searchParams } = new URL(request.url);
  const runId = parseInt(searchParams.get('runId') ?? '0');
  const format = searchParams.get('format');
  if (!runId) return NextResponse.json({ error: 'runId is required' }, { status: 400 });

  const run = await prisma.payrollRun.findFirst({ where: { id: runId, companyId: scope.companyId } });
  if (!run) return NextResponse.json({ error: 'Payroll run not found' }, { status: 404 });

  const lines = await prisma.payrollLine.findMany({
    where: { payrollRunId: runId, status: { in: PAYABLE } },
    include: {
      employee: { select: { jobInfos: { where: { effectiveTo: null }, take: 1, select: { department: { select: { name: true } } } } } },
    },
  });

  const byDept = new Map<string, number[]>();
  for (const l of lines) {
    const dept = l.employee.jobInfos[0]?.department?.name ?? 'Unassigned';
    const counts = byDept.get(dept) ?? BANDS.map(() => 0);
    const gross = Number(l.grossEarnings);
    const band = BANDS.findIndex((b) => gross >= b.min && gross < b.max);
    counts[band === -1 ? BANDS.length - 1 : band] += 1;
    byDept.set(dept, counts);
  }

  const rows = [...byDept.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([dept, counts], i) => ({
    id: i,
    department: dept,
    bands: counts,
    total: counts.reduce((s, c) => s + c, 0),
  }));
  const totals = BANDS.map((_, bi) => rows.reduce((s, r) => s + r.bands[bi], 0));

  if (format === 'csv') {
    const head = ['Sl.No', 'Department Wise', ...BANDS.map((b) => b.label), 'Total'];
    const body = rows.map((r, i) => [i + 1, r.department, ...r.bands, r.total]);
    body.push(['', 'TOTAL', ...totals, totals.reduce((s, c) => s + c, 0)]);
    // Same column order / hidden columns as the table on screen (?cols=); unchanged
    // without it. The screen labels bands "0-20k" … "100-150k", "above 150".
    const out = arrangeTable(head, body, screenTablesFrom(searchParams), {
      aliases: Object.fromEntries(BANDS.slice(0, -1).map((b) => [b.label, `${b.label}k`])),
    });
    return new NextResponse([out.headers.join(','), ...out.rows.map((r) => r.join(','))].join('\n'), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="salary_bands_${run.year}_${run.month}.csv"`,
        'X-Export-Count': String(rows.length),
      },
    });
  }

  return NextResponse.json({ run: { id: run.id, year: run.year, month: run.month }, bands: BANDS.map((b) => b.label), rows, totals });
}
