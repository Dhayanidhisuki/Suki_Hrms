/**
 * GET /api/reports/finance/project-cost?runId=&view=&format=csv
 *
 * KUN "Final Project Wise General Costing" report. Each employee's payable
 * gross for the run is split across projects by that month's
 * EmployeeProjectAllocation percentages; the unallocated remainder (if any)
 * falls into a synthetic "— Unallocated —" project so every row sums to 100%.
 *
 * Views:
 *   employee  — one row per employee × project × category (the sheet's
 *               "General" tab): share % and ₹ cost.
 *   headcount — department × project fractional headcount (Production / FAI).
 *   cost      — department × project ₹ cost (Production / FAI split).
 */

import { NextRequest, NextResponse } from 'next/server';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { prisma } from '@/lib/prisma';
import { arrangeTable, screenTablesFrom, type ArrangeOptions, type ScreenTable } from '@/lib/reportExportOrder';
import { EMP_ID_LABEL } from '@/lib/employeeId';

const PAYABLE = ['OK', 'PROCESSED', 'PAID'];
const VIEWS = ['employee', 'headcount', 'cost'] as const;
type View = (typeof VIEWS)[number];

const UNALLOCATED = '— Unallocated —';

/**
 * `screen` (from ?cols=) puts the file's columns in the order the user arranged
 * the table on screen, minus hidden ones; [] (no ?cols=) leaves the file as is.
 * The TOTAL row is reordered with the same column order as the data.
 */
function csvResponse(filename: string, head0: string[], rows0: (string | number | null)[][], screen: ScreenTable[] = [], opts?: ArrangeOptions) {
  const { headers: head, rows } = arrangeTable(head0, rows0, screen, opts);
  const body = rows.map((r) => r.map((v) => (typeof v === 'string' && v.includes(',') ? `"${v}"` : (v ?? ''))).join(','));
  return new NextResponse([head.join(','), ...body].join('\n'), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'X-Export-Count': String(rows.length),
    },
  });
}

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'payroll.processing.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { searchParams } = new URL(request.url);
  const runId = Number(searchParams.get('runId'));
  const format = searchParams.get('format');
  const view = (searchParams.get('view') ?? 'cost') as View;
  // Screen column layout for the CSV (?cols=); [] leaves the file as is.
  const screen = screenTablesFrom(searchParams);
  if (!runId) return NextResponse.json({ error: 'runId is required' }, { status: 400 });
  if (!VIEWS.includes(view)) return NextResponse.json({ error: `view must be ${VIEWS.join(' | ')}` }, { status: 400 });

  const run = await prisma.payrollRun.findFirst({ where: { id: runId, companyId: scope.companyId } });
  if (!run) return NextResponse.json({ error: 'Payroll run not found' }, { status: 404 });
  const month = `${run.year}-${String(run.month).padStart(2, '0')}`;

  const lines = await prisma.payrollLine.findMany({
    where: { payrollRunId: run.id, status: { in: PAYABLE } },
    select: {
      employeeId: true,
      grossEarnings: true,
      employee: {
        select: {
          employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true,
          jobInfos: { where: { effectiveTo: null }, take: 1, select: { department: { select: { name: true } } } },
          projectAllocations: {
            where: { year: run.year, month: run.month },
            select: { percentage: true, category: true, project: { select: { id: true, code: true, name: true } } },
          },
        },
      },
    },
  });

  // Flatten to per-(employee, project, category) shares.
  interface Share {
    employeeId: number; code: string; name: string; dept: string;
    gross: number; projectName: string; category: string; pct: number; cost: number;
  }
  const shares: Share[] = [];
  for (const l of lines) {
    const e = l.employee;
    const gross = Number(l.grossEarnings);
    const dept = e.jobInfos[0]?.department?.name ?? '— Unassigned —';
    const base = {
      employeeId: l.employeeId,
      code: e.oldEmployeeCode ?? e.employeeCode,
      name: `${e.firstName} ${e.lastName}`.trim(),
      dept, gross,
    };
    let used = 0;
    for (const a of e.projectAllocations) {
      const pct = Number(a.percentage);
      used += pct;
      shares.push({ ...base, projectName: a.project.name, category: a.category, pct, cost: (gross * pct) / 100 });
    }
    if (used < 100 - 0.005) {
      const pct = 100 - used;
      shares.push({ ...base, projectName: UNALLOCATED, category: 'PRODUCTION', pct, cost: (gross * pct) / 100 });
    }
  }

  if (view === 'employee') {
    const rows = shares
      .sort((a, b) => a.code.localeCompare(b.code) || a.projectName.localeCompare(b.projectName))
      .map((s, i) => ({
        id: i, employeeCode: s.code, employeeName: s.name, department: s.dept,
        project: s.projectName, category: s.category, percentage: s.pct,
        gross: s.gross, cost: Math.round(s.cost * 100) / 100,
      }));
    if (format === 'csv') {
      return csvResponse(`project-cost-employee-${month}.csv`,
        [EMP_ID_LABEL, 'Name', 'Department', 'Project', 'Category', 'Share %', 'Gross', 'Cost'],
        rows.map((r) => [r.employeeCode, r.employeeName, r.department, r.project, r.category, r.percentage, r.gross.toFixed(2), r.cost.toFixed(2)]),
        screen, { aliases: { Name: 'Employee' } });
    }
    return NextResponse.json({ run: { id: run.id, year: run.year, month: run.month, status: run.status }, view, rows });
  }

  // Aggregate dept × project for headcount / cost views.
  interface Cell { dept: string; project: string; prodPct: number; faiPct: number; prodCost: number; faiCost: number }
  const cells = new Map<string, Cell>();
  for (const s of shares) {
    const key = `${s.dept}||${s.projectName}`;
    const c = cells.get(key) ?? { dept: s.dept, project: s.projectName, prodPct: 0, faiPct: 0, prodCost: 0, faiCost: 0 };
    if (s.category === 'FAI') {
      c.faiPct += s.pct;
      c.faiCost += s.cost;
    } else {
      c.prodPct += s.pct;
      c.prodCost += s.cost;
    }
    cells.set(key, c);
  }
  const sorted = [...cells.values()].sort((a, b) => a.dept.localeCompare(b.dept) || a.project.localeCompare(b.project));

  if (view === 'headcount') {
    const rows = sorted.map((c, i) => ({
      id: i, department: c.dept, project: c.project,
      prodHeadcount: Math.round(c.prodPct) / 100, faiHeadcount: Math.round(c.faiPct) / 100,
      totalHeadcount: Math.round((c.prodPct + c.faiPct)) / 100,
    }));
    if (format === 'csv') {
      return csvResponse(`project-headcount-${month}.csv`,
        ['Department', 'Project', 'Production HC', 'FAI HC', 'Total HC'],
        rows.map((r) => [r.department, r.project, r.prodHeadcount, r.faiHeadcount, r.totalHeadcount]), screen);
    }
    return NextResponse.json({ run: { id: run.id, year: run.year, month: run.month, status: run.status }, view, rows });
  }

  // cost view
  const rows = sorted.map((c, i) => ({
    id: i, department: c.dept, project: c.project,
    prodCost: Math.round(c.prodCost * 100) / 100, faiCost: Math.round(c.faiCost * 100) / 100,
    totalCost: Math.round((c.prodCost + c.faiCost) * 100) / 100,
  }));
  const grand = rows.reduce(
    (t, r) => ({ prodCost: t.prodCost + r.prodCost, faiCost: t.faiCost + r.faiCost, totalCost: t.totalCost + r.totalCost }),
    { prodCost: 0, faiCost: 0, totalCost: 0 },
  );
  if (format === 'csv') {
    const body = rows.map((r) => [r.department, r.project, r.prodCost.toFixed(2), r.faiCost.toFixed(2), r.totalCost.toFixed(2)] as (string | number)[]);
    body.push(['TOTAL', '', grand.prodCost.toFixed(2), grand.faiCost.toFixed(2), grand.totalCost.toFixed(2)]);
    return csvResponse(`project-cost-${month}.csv`, ['Department', 'Project', 'Production Cost', 'FAI Cost', 'Total Cost'], body, screen);
  }
  return NextResponse.json({ run: { id: run.id, year: run.year, month: run.month, status: run.status }, view, rows, grand });
}
