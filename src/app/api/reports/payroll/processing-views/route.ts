/**
 * GET /api/reports/payroll/processing-views?year=&month=
 *
 * One payroll run, one row per employee, with every figure the Payroll
 * reports are cut from (Reports > Payroll: Overall Salary Processing, Salary,
 * Benefits, Deduction, LOM, LOP — src/components/reports/PayrollProcessingReport.tsx).
 * The page picks the columns for its view; this route does no view logic, so
 * the seven reports can never disagree on a figure.
 *
 * Each row carries the line's own status (OK = pending, HOLD, PROCESSED) and
 * its pay components split three ways:
 *   salary     earning heads that count toward Gross (Basic, HRA, …)
 *   benefits   the heads set up in Masters > Benefit Rates (canteen, petrol,
 *              …), earning heads paid outside Gross (incentives, …) and
 *              one-off (ad-hoc) earnings
 *   deductions deduction heads other than the statutory columns
 *
 * No run for the period → 200 with `run: null` and no rows, as the Salary
 * Register does. Read-only.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { empId } from '@/lib/employeeId';
import { payStage, summariseBatch } from '@/lib/payroll/payStage';

const num = (v: unknown) => Number(v ?? 0);

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'payroll.processing.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { searchParams } = new URL(request.url);
  const year = parseInt(searchParams.get('year') ?? '', 10);
  const month = parseInt(searchParams.get('month') ?? '', 10);
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    return NextResponse.json({ error: 'year and month are required' }, { status: 400 });
  }

  // Same run the Salary Register reads: the latest calculated one for the month.
  const run =
    (await prisma.payrollRun.findFirst({ where: { companyId: scope.companyId, year, month, status: { not: 'DRAFT' } }, orderBy: { id: 'desc' } })) ??
    (await prisma.payrollRun.findFirst({ where: { companyId: scope.companyId, year, month } }));
  if (!run) return NextResponse.json({ run: null, rows: [], batches: [], heads: { salary: [], benefits: [], deductions: [] } });

  // Pay heads the company set up as benefits (Masters > Benefit Rates). They
  // are benefits on these reports whether payroll paid them inside Gross or
  // as a one-off line.
  const benefitRates = await prisma.benefitRateByEmployeeType.findMany({
    where: { companyId: scope.companyId, salaryComponentId: { not: null } },
    select: { salaryComponentId: true },
  });
  const benefitComponentIds = new Set(benefitRates.map((b) => b.salaryComponentId));

  const lines = await prisma.payrollLine.findMany({
    where: { payrollRunId: run.id },
    include: {
      batch: { select: { batchNo: true } },
      employee: {
        select: {
          id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, middleName: true, lastName: true,
          jobInfos: {
            where: { effectiveTo: null },
            take: 1,
            select: { department: { select: { name: true } }, designation: { select: { name: true } }, category: { select: { name: true } } },
          },
        },
      },
      components: { include: { salaryComponent: { select: { name: true, type: true, includeInGross: true } } } },
    },
  });

  // Column heads in a stable order: by how many employees carry them, then name.
  const seen = { salary: new Map<string, number>(), benefits: new Map<string, number>(), deductions: new Map<string, number>() };
  const bump = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);

  const rows = lines.map((l) => {
    const salary: Record<string, number> = {};
    const benefits: Record<string, number> = {};
    const deductions: Record<string, number> = {};
    for (const c of l.components) {
      const amount = num(c.amount);
      if (!amount) continue;
      const name = c.salaryComponent.name;
      const type = c.salaryComponent.type;
      const bucket = type === 'deduction' ? deductions
        : type === 'earning'
          ? (c.isAdhoc || !c.salaryComponent.includeInGross || benefitComponentIds.has(c.salaryComponentId) ? benefits : salary)
        : null; // employer contributions are the statutory columns below
      if (!bucket) continue;
      bucket[name] = (bucket[name] ?? 0) + amount;
    }
    Object.keys(salary).forEach((k) => bump(seen.salary, k));
    Object.keys(benefits).forEach((k) => bump(seen.benefits, k));
    Object.keys(deductions).forEach((k) => bump(seen.deductions, k));

    const job = l.employee.jobInfos[0];
    return {
      lineId: l.id,
      employeeId: l.employee.id,
      employeeCode: empId(l.employee),
      employeeName: [l.employee.firstName, l.employee.middleName, l.employee.lastName].map((p) => p?.trim()).filter(Boolean).join(' '),
      department: job?.department?.name ?? null,
      designation: job?.designation?.name ?? null,
      category: job?.category?.name ?? null,
      status: l.status,
      holdReason: l.holdReason,
      // Payment side (2026-11-18): batch, credit status, circulation.
      stage: payStage(l),
      batchNo: l.batch?.batchNo ?? null,
      payHoldReason: l.payHoldReason,
      creditedAt: l.creditedAt,
      paymentRef: l.paymentRef,
      circulatedAt: l.circulatedAt,
      totalWorkingDays: l.totalWorkingDays,
      payableDays: num(l.payableDays),
      lopDays: l.lopDays,
      grossEarnings: num(l.grossEarnings),
      fixedGross: num(l.fixedGross),
      additionalGross: num(l.additionalGross),
      performanceIncentive: num(l.performanceIncentive),
      otAmount: num(l.otAmount),
      otIncentiveAmount: num(l.otIncentiveAmount),
      otherEarningsTotal: num(l.otherEarningsTotal),
      pfEmployee: num(l.pfEmployee),
      pfEmployer: num(l.pfEmployer),
      epsEmployer: num(l.epsEmployer),
      esiEmployee: num(l.esiEmployee),
      esiEmployer: num(l.esiEmployer),
      professionalTax: num(l.professionalTax),
      tds: num(l.tds),
      otherDeductionsTotal: num(l.otherDeductionsTotal),
      lomAmount: num(l.lomAmount),
      lwfAmount: num(l.lwfAmount),
      healthInsurance: num(l.healthInsurance),
      licAmount: num(l.licAmount),
      netSalary: num(l.netSalary),
      salary,
      benefits,
      deductions,
    };
  });

  rows.sort((a, b) => a.employeeCode.localeCompare(b.employeeCode, undefined, { numeric: true }));
  const order = (m: Map<string, number>) => [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([k]) => k);

  const batches = await prisma.payrollBatch.findMany({
    where: { payrollRunId: run.id },
    orderBy: { batchNo: 'asc' },
    include: { lines: { select: { status: true, payStatus: true, netSalary: true, circulatedAt: true } } },
  });

  return NextResponse.json({
    run: { id: run.id, year: run.year, month: run.month, status: run.status },
    batches: batches.map(summariseBatch),
    rows,
    heads: { salary: order(seen.salary), benefits: order(seen.benefits), deductions: order(seen.deductions) },
  });
}
