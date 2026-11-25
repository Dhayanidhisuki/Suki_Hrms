/**
 * GET /api/reports/headcount?asOfDate=YYYY-MM-DD
 * GET /api/reports/headcount?fy=2025
 *
 * Two modes:
 *  - default (asOfDate): employee headcount snapshot — by department,
 *    employee type, designation, gender, status.
 *  - fy (financial-year start year): the KUN MIS grid — salary-structure ×
 *    department rows with per-month Op. Bal. / Joined / Left / Cl. Bal.
 *    for Apr–Mar, structure subtotals and a grand total.
 *
 * Supports CSV export via ?format=csv in both modes.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { employeeOrgWhere, parseOrgFilter } from '@/lib/dashboardOrgFilter';
import { istWallClock } from '@/lib/attendancePunch';

/** Employee.status values that mean the person has left (schema: active | on-leave | terminated | resigned). */
const EXITED_EMPLOYEE_STATUSES = ['terminated', 'resigned'];
/** Same bucket name /api/dashboard/overview uses for employees with no current department. */
const NO_DEPARTMENT = 'Unassigned';

const MONTH_LABELS = ['Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar'];

type Cell = { op: number; joined: number; left: number; cl: number };

/**
 * The KUN sheet's "Sal Structure" axis has no named-structure master in this
 * schema — the closest stored concept is the PF restriction flag on the
 * dated job row, which is exactly what the KUN label encodes.
 */
function structureLabel(job: { pfApplicable: boolean; pfRestrictionAmount: unknown } | undefined): string {
  if (!job || !job.pfApplicable) return 'NON PF SAL STRUCTURE';
  return job.pfRestrictionAmount != null ? 'PF RESTRICT SAL STRUCTURE' : 'Sal Structure';
}

async function misGrid(companyId: number, fyStart: number) {
  const employees = await prisma.employee.findMany({
    where: { companyId, deletedAt: null },
    select: {
      id: true,
      exitInterview: { select: { exitDate: true } },
      jobInfos: {
        orderBy: { effectiveFrom: 'asc' },
        select: {
          joinDate: true,
          effectiveTo: true,
          pfApplicable: true,
          pfRestrictionAmount: true,
          department: { select: { name: true } },
        },
      },
    },
  });

  type EmpRow = { structure: string; department: string; joinDate: Date | null; exitDate: Date | null };
  const rows: EmpRow[] = employees.map((e) => {
    const current = e.jobInfos.find((j) => j.effectiveTo === null) ?? e.jobInfos[e.jobInfos.length - 1];
    const joinDate = e.jobInfos[0]?.joinDate ? istWallClock(e.jobInfos[0].joinDate) : null;
    const exitDate = e.exitInterview?.exitDate ? istWallClock(e.exitInterview.exitDate) : null;
    return {
      structure: structureLabel(current),
      department: current?.department?.name ?? NO_DEPARTMENT,
      // Indian calendar date (dates are stored at UTC or at Indian midnight).
      joinDate,
      // An exit dated before the join (bad data) counts as leaving in the join
      // month, so the person still drops out and Cl. Bal. = next Op. Bal.
      exitDate: exitDate && joinDate && exitDate < joinDate ? joinDate : exitDate,
    };
  });

  // FY months: Apr fyStart → Mar fyStart+1, each [start, endExclusive).
  const months = MONTH_LABELS.map((label, i) => {
    const y = i < 9 ? fyStart : fyStart + 1;
    const m = i < 9 ? i + 3 : i - 9; // Apr=3 … Dec=11, Jan=0 … Mar=2
    const start = new Date(Date.UTC(y, m, 1));
    const end = new Date(Date.UTC(y, m + 1, 1));
    return { label, start, end };
  });

  const cellsFor = (list: EmpRow[]): Cell[] =>
    months.map(({ start, end }) => {
      const op = list.filter((r) => (r.joinDate == null || r.joinDate < start) && (r.exitDate == null || r.exitDate >= start)).length;
      const joined = list.filter((r) => r.joinDate != null && r.joinDate >= start && r.joinDate < end).length;
      const left = list.filter((r) => r.exitDate != null && r.exitDate >= start && r.exitDate < end).length;
      return { op, joined, left, cl: op + joined - left };
    });

  const byStructure = new Map<string, EmpRow[]>();
  for (const r of rows) {
    const arr = byStructure.get(r.structure) ?? [];
    arr.push(r);
    byStructure.set(r.structure, arr);
  }

  const addCells = (a: Cell[], b: Cell[]): Cell[] => a.map((c, i) => ({ op: c.op + b[i].op, joined: c.joined + b[i].joined, left: c.left + b[i].left, cl: c.cl + b[i].cl }));
  const zero = (): Cell[] => months.map(() => ({ op: 0, joined: 0, left: 0, cl: 0 }));

  const groups = [...byStructure.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([structure, list]) => {
      const byDept = new Map<string, EmpRow[]>();
      for (const r of list) {
        const arr = byDept.get(r.department) ?? [];
        arr.push(r);
        byDept.set(r.department, arr);
      }
      const deptRows = [...byDept.entries()]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([department, dl]) => ({ department, cells: cellsFor(dl) }));
      const total = deptRows.reduce((acc, d) => addCells(acc, d.cells), zero());
      return { structure, itemCount: deptRows.length, rows: deptRows, total };
    });

  const grandTotal = groups.reduce((acc, g) => addCells(acc, g.total), zero());

  return { months: months.map((m) => m.label), groups, grandTotal };
}

function misCsv(fyStart: number, grid: Awaited<ReturnType<typeof misGrid>>): string {
  const { months, groups, grandTotal } = grid;
  // KUN layout: [Sal Structure, Department, FY Op.Bal, Apr: Joined/Left/Cl.Bal,
  // then Op.Bal/Joined/Left/Cl.Bal for each remaining month].
  const head1 = ['', 'Sal Structure', 'Department', `${fyStart} - ${String(fyStart + 1).slice(-2)} Op. Bal.`];
  for (const m of months) head1.push(m, '', '', ...(m === 'Apr' ? [] : ['']));
  const head2 = ['', '', '', ''];
  for (let i = 0; i < months.length; i++) head2.push(...(i === 0 ? ['Joined', 'Left', 'Cl. Bal.'] : ['Op. Bal.', 'Joined', 'Left', 'Cl. Bal.']));
  const cellVals = (cells: Cell[]) => [cells[0].op, cells[0].joined, cells[0].left, cells[0].cl, ...cells.slice(1).flatMap((c) => [c.op, c.joined, c.left, c.cl])];

  const out: string[] = ['MIS Report (Employee HeadCount Report)', '', head1.join(','), head2.join(',')];
  for (const g of groups) {
    out.push(`${g.structure} : ${g.itemCount} Item(s)`);
    for (const r of g.rows) out.push(['', `"${g.structure}"`, `"${r.department}"`, ...cellVals(r.cells)].join(','));
    out.push(['', '', 'Total', ...cellVals(g.total)].join(','));
  }
  out.push(['', '', 'Grand Total', ...cellVals(grandTotal)].join(','));
  return out.join('\n');
}

export async function GET(request: NextRequest) {
  // 'employee.view' — singular. The permission table has no 'employees.view',
  // so the plural spelling 403'd this report for every role.
  const permErr = await checkSpecificPermission(request, 'employee.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { searchParams } = new URL(request.url);
  const asOfDate = searchParams.get('asOfDate');
  const format = searchParams.get('format');
  const fyParam = searchParams.get('fy');

  if (fyParam) {
    const fyStart = parseInt(fyParam, 10);
    if (!Number.isInteger(fyStart) || fyStart < 2000 || fyStart > 2100) {
      return NextResponse.json({ error: 'fy must be the financial-year start year (e.g. 2025 for FY 2025-26)' }, { status: 400 });
    }
    const grid = await misGrid(scope.companyId, fyStart);
    if (format === 'csv') {
      return new NextResponse(misCsv(fyStart, grid), {
        headers: { 'Content-Type': 'text/csv', 'Content-Disposition': `attachment; filename="headcount-mis-${fyStart}.csv"` },
      });
    }
    return NextResponse.json({ mode: 'mis', fy: `${fyStart}-${String(fyStart + 1).slice(-2)}`, ...grid });
  }

  // Active employee — same definition as /api/dashboard/overview's headcount.
  // Optional dashboard filter (?unitId=&departmentId=&shiftId=&employeeId=)
  // narrows the snapshot; absent, nothing changes.
  const where: Record<string, unknown> = {
    companyId: scope.companyId,
    deletedAt: null,
    isActive: true,
    status: { notIn: EXITED_EMPLOYEE_STATUSES },
    ...employeeOrgWhere(parseOrgFilter(searchParams)),
  };
  if (asOfDate) {
    // Employee has no exitDate column — the exit date lives on ExitInterview.
    // Keep people with no exit record or an exit after the as-of date.
    const d = new Date(asOfDate);
    if (Number.isNaN(d.getTime())) {
      return NextResponse.json({ error: 'asOfDate must be a valid date (YYYY-MM-DD)' }, { status: 400 });
    }
    where.OR = [
      { exitInterview: { is: null } },
      { exitInterview: { is: { exitDate: { gt: d } } } },
    ];
    // Nor anyone who joined after the as-of date.
    where.AND = [{ jobInfos: { some: { joinDate: { lte: d } } } }];
  }

  const employees = await prisma.employee.findMany({
    where,
    select: {
      id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true,
      personalDetails: { select: { gender: true } },
      jobInfos: {
        where: { effectiveTo: null },
        take: 1,
        select: {
          designation: { select: { name: true } },
          department: { select: { name: true } },
          employeeType: { select: { name: true } },
        },
      },
    },
  });

  // Aggregate by department.
  const byDept = new Map<string, number>();
  const byType = new Map<string, number>();
  const byDesignation = new Map<string, number>();
  const byGender = new Map<string, number>();

  for (const e of employees) {
    const job = e.jobInfos[0];
    const dept = job?.department?.name ?? NO_DEPARTMENT;
    const type = job?.employeeType?.name ?? 'Unknown';
    const desig = job?.designation?.name ?? 'Unknown';
    const gender = e.personalDetails?.gender ?? 'Unknown';

    byDept.set(dept, (byDept.get(dept) ?? 0) + 1);
    byType.set(type, (byType.get(type) ?? 0) + 1);
    byDesignation.set(desig, (byDesignation.get(desig) ?? 0) + 1);
    byGender.set(gender, (byGender.get(gender) ?? 0) + 1);
  }

  const report = {
    asOfDate: asOfDate ?? new Date().toISOString().split('T')[0],
    totalHeadcount: employees.length,
    byDepartment: Array.from(byDept.entries()).map(([dept, count]) => ({ department: dept, count })),
    byEmployeeType: Array.from(byType.entries()).map(([type, count]) => ({ employeeType: type, count })),
    byDesignation: Array.from(byDesignation.entries()).map(([desig, count]) => ({ designation: desig, count })),
    byGender: Array.from(byGender.entries()).map(([gender, count]) => ({ gender, count })),
  };

  if (format === 'csv') {
    const lines = [
      `Total Headcount,${employees.length}`,
      '',
      'By Department',
      ...Array.from(byDept.entries()).map(([dept, count]) => `"${dept}",${count}`),
      '',
      'By Employee Type',
      ...Array.from(byType.entries()).map(([type, count]) => `"${type}",${count}`),
      '',
      'By Gender',
      ...Array.from(byGender.entries()).map(([gender, count]) => `${gender},${count}`),
    ];
    return new NextResponse(lines.join('\n'), {
      headers: { 'Content-Type': 'text/csv', 'Content-Disposition': 'attachment; filename="headcount.csv"' },
    });
  }

  return NextResponse.json(report);
}
