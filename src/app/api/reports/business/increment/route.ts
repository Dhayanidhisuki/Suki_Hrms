/**
 * GET /api/reports/business/increment?fromMonth=YYYY-MM&toMonth=YYYY-MM[&format=csv]
 *
 * The KUN Increment Report / INC sheet: for every salary revision effective
 * inside the period, the employee's previous structure beside the new one —
 * Emp code, name, DOJ, dept, designation, per-component old/new amounts,
 * old/new gross, effective date. Sourced from EmployeeSalaryRevision rows
 * (the applied result), not the request register — the request-driven view
 * already exists on the page.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { EMP_ID_LABEL } from '@/lib/employeeId';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function parseYearMonth(v: string | null): { year: number; month: number } | null {
  if (!v) return null;
  const m = /^(\d{4})-(\d{2})$/.exec(v);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  return month >= 1 && month <= 12 ? { year, month } : null;
}

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'employee.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { searchParams } = new URL(request.url);
  const from = parseYearMonth(searchParams.get('fromMonth'));
  const to = parseYearMonth(searchParams.get('toMonth'));
  if (!from || !to) {
    return NextResponse.json({ error: 'fromMonth and toMonth are required (YYYY-MM)' }, { status: 400 });
  }
  const fromStart = new Date(from.year, from.month - 1, 1);
  const toEnd = new Date(to.year, to.month, 1);
  const format = searchParams.get('format');

  const revisions = await prisma.employeeSalaryRevision.findMany({
    where: {
      effectiveFrom: { gte: fromStart, lt: toEnd },
      employee: { companyId: scope.companyId, deletedAt: null },
    },
    include: {
      components: { include: { salaryComponent: { select: { name: true, type: true } } } },
      employee: {
        select: {
          id: true,
          oldEmployeeCode: true,
          employeeCode: true,
          firstName: true,
          lastName: true,
          jobInfos: {
            orderBy: { effectiveFrom: 'asc' },
            select: {
              joinDate: true,
              effectiveTo: true,
              department: { select: { name: true } },
              designation: { select: { name: true } },
            },
          },
          salaryRevisions: {
            orderBy: { effectiveFrom: 'asc' },
            select: {
              effectiveFrom: true,
              effectiveTo: true,
              grossSalary: true,
              components: { select: { amount: true, salaryComponent: { select: { name: true, type: true } } } },
            },
          },
        },
      },
    },
    orderBy: [{ effectiveFrom: 'asc' }, { employeeId: 'asc' }],
  });

  // Component heads = union over old+new structures, earnings first.
  // An employee's first salary revision is their starting salary on joining,
  // not an increment (there is nothing before it to compare with).
  const increments = revisions.filter((rev) => rev.employee.salaryRevisions.some((r) => r.effectiveFrom < rev.effectiveFrom));

  const headOrder: string[] = [];
  const earnHeads = new Set<string>();
  const dedHeads = new Set<string>();
  for (const rev of increments) {
    const prev = rev.employee.salaryRevisions.filter((r) => r.effectiveFrom < rev.effectiveFrom).at(-1);
    for (const c of [...(prev?.components ?? []), ...rev.components]) {
      if (!headOrder.includes(c.salaryComponent.name)) headOrder.push(c.salaryComponent.name);
      (c.salaryComponent.type === 'deduction' ? dedHeads : earnHeads).add(c.salaryComponent.name);
    }
  }
  headOrder.sort((a, b) => {
    const ea = earnHeads.has(a), eb = earnHeads.has(b);
    if (ea !== eb) return ea ? -1 : 1;
    return a.localeCompare(b);
  });

  const rows = increments.map((rev) => {
    const prev = rev.employee.salaryRevisions.filter((r) => r.effectiveFrom < rev.effectiveFrom).at(-1) ?? null;
    const prevByName = new Map((prev?.components ?? []).map((c) => [c.salaryComponent.name, Number(c.amount)]));
    const curByName = new Map(rev.components.map((c) => [c.salaryComponent.name, Number(c.amount)]));
    const job = rev.employee.jobInfos.find((j) => j.effectiveTo === null) ?? rev.employee.jobInfos.at(-1);
    return {
      employeeId: rev.employeeId,
      employeeCode: rev.employee.oldEmployeeCode ?? rev.employee.employeeCode,
      employeeName: `${rev.employee.firstName} ${rev.employee.lastName}`.trim(),
      doj: rev.employee.jobInfos[0]?.joinDate?.toISOString().slice(0, 10) ?? null,
      department: job?.department?.name ?? null,
      designation: job?.designation?.name ?? null,
      effectiveFrom: rev.effectiveFrom.toISOString().slice(0, 10),
      effectiveMonth: `${MONTH_SHORT[rev.effectiveFrom.getUTCMonth()]}/${rev.effectiveFrom.getUTCFullYear()}`,
      oldComponents: headOrder.map((h) => prevByName.get(h) ?? 0),
      newComponents: headOrder.map((h) => curByName.get(h) ?? 0),
      oldGross: prev ? Number(prev.grossSalary) : 0,
      newGross: Number(rev.grossSalary),
      difference: Number(rev.grossSalary) - (prev ? Number(prev.grossSalary) : 0),
    };
  });

  const period = `${MONTH_SHORT[from.month - 1]}/${from.year} and ${MONTH_SHORT[to.month - 1]}/${to.year}`;

  if (format === 'csv') {
    const out: string[] = [
      `Increment Report for the period of ${period}`,
      ['Sl no', EMP_ID_LABEL, 'Name', 'DOJ', 'Department', 'Designation',
        ...headOrder.map((h) => `Old ${h}`), 'Old Gross', 'Effective from',
        ...headOrder.map((h) => `New ${h}`), 'New Gross', 'Difference'].join(','),
    ];
    rows.forEach((r, i) => {
      out.push([
        i + 1, `"${r.employeeCode}"`, `"${r.employeeName}"`, r.doj ?? '',
        `"${r.department ?? ''}"`, `"${r.designation ?? ''}"`,
        ...r.oldComponents, r.oldGross, r.effectiveFrom,
        ...r.newComponents, r.newGross, r.difference,
      ].join(','));
    });
    out.push(['', '', 'Grand Total', '', '', '', ...headOrder.map((_, i) => rows.reduce((s, r) => s + r.oldComponents[i], 0)), rows.reduce((s, r) => s + r.oldGross, 0), '', ...headOrder.map((_, i) => rows.reduce((s, r) => s + r.newComponents[i], 0)), rows.reduce((s, r) => s + r.newGross, 0), rows.reduce((s, r) => s + r.difference, 0)].join(','));
    return new NextResponse(out.join('\n'), {
      headers: { 'Content-Type': 'text/csv', 'Content-Disposition': `attachment; filename="increment-report-${from.year}${String(from.month).padStart(2, '0')}-${to.year}${String(to.month).padStart(2, '0')}.csv"` },
    });
  }

  return NextResponse.json({ period, heads: headOrder, headTypes: headOrder.map((h) => (dedHeads.has(h) ? 'deduction' : 'earning')), rows });
}
