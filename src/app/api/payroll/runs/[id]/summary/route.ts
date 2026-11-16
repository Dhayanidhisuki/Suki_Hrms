/**
 * GET /api/payroll/runs/[id]/summary
 *
 * Returns a payroll summary for the run — totals by component type,
 * headcount, gross/net totals, statutory breakdown, and per-employee-type
 * breakdown. Used by the Payroll Summary page and export.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const permErr = await checkSpecificPermission(request, 'payroll.processing.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { id } = await params;
  const runId = parseInt(id);

  const run = await prisma.payrollRun.findFirst({
    where: { id: runId, companyId: scope.companyId },
  });
  if (!run) return NextResponse.json({ error: 'Payroll run not found' }, { status: 404 });

  const lines = await prisma.payrollLine.findMany({
    where: { payrollRunId: runId },
    include: {
      employee: {
        select: {
          id: true,
          employeeCode: true,
          oldEmployeeCode: true,
          firstName: true,
          lastName: true,
          jobInfos: { where: { effectiveTo: null }, take: 1, select: { employeeTypeId: true } },
        },
      },
    },
    orderBy: { employeeId: 'asc' },
  });

  // Payable lines: calculated (OK) plus those already marked Processed / Paid —
  // the same set the payroll reports total. Counting OK only made every total
  // read 0 once the lines were marked Processed.
  const PAYABLE = new Set(['OK', 'PROCESSED', 'PAID']);
  const okLines = lines.filter((l) => PAYABLE.has(l.status));
  const holdLines = lines.filter((l) => l.status === 'HOLD');

  // Totals.
  const totals = okLines.reduce(
    (acc, l) => {
      acc.grossEarnings += Number(l.grossEarnings);
      acc.otAmount += Number(l.otAmount);
      acc.otherEarnings += Number(l.otherEarningsTotal);
      acc.pfEmployee += Number(l.pfEmployee);
      acc.pfEmployer += Number(l.pfEmployer);
      acc.epsEmployer += Number(l.epsEmployer);
      acc.esiEmployee += Number(l.esiEmployee);
      acc.esiEmployer += Number(l.esiEmployer);
      acc.professionalTax += Number(l.professionalTax);
      acc.tds += Number(l.tds);
      acc.otherDeductions += Number(l.otherDeductionsTotal);
      acc.lomAmount += Number(l.lomAmount);
      acc.lwfAmount += Number(l.lwfAmount);
      acc.healthInsurance += Number(l.healthInsurance);
      acc.licAmount += Number(l.licAmount);
      acc.netSalary += Number(l.netSalary);
      return acc;
    },
    {
      grossEarnings: 0, otAmount: 0, otherEarnings: 0,
      pfEmployee: 0, pfEmployer: 0, epsEmployer: 0,
      esiEmployee: 0, esiEmployer: 0,
      professionalTax: 0, tds: 0, otherDeductions: 0,
      lomAmount: 0, lwfAmount: 0, healthInsurance: 0, licAmount: 0,
      netSalary: 0,
    }
  );

  // Shared KPI definitions (payable lines — OK / PROCESSED / PAID):
  //   Total Earnings      = grossEarnings + otherEarnings (OT is inside otherEarnings)
  //   Employee Deductions = PF ee + ESI ee + PT + TDS + otherDeductions
  //                         (LOM/LWF/health/LIC already inside otherDeductions)
  //   Net                 = Σ netSalary ≈ Earnings − Deductions
  //   Employer contrib.   = PF er + EPS er + ESI er
  const totalEarnings = totals.grossEarnings + totals.otherEarnings;
  const employeeDeductions = totals.pfEmployee + totals.esiEmployee + totals.professionalTax + totals.tds + totals.otherDeductions;
  const employerContributions = totals.pfEmployer + totals.epsEmployer + totals.esiEmployer;

  // Per-activity breakdown. Every one of these already sits inside
  // otherEarnings / otherDeductions above — this only itemises them so the
  // summary shows where "Other" comes from. Read-only, payable lines only.
  const BREAKDOWN_CODES = [
    'ARREAR_GROSS', 'MANUAL_ARREAR_EARN', 'BONUS',
    'ARREAR_PF', 'ARREAR_ESI', 'MANUAL_ARREAR_DED', 'LOAN', 'SALARY_ADVANCE',
  ];
  const comps = okLines.length > 0
    ? await prisma.payrollLineComponent.findMany({
        where: {
          payrollLineId: { in: okLines.map((l) => l.id) },
          salaryComponent: { code: { in: BREAKDOWN_CODES } },
        },
        select: { amount: true, salaryComponent: { select: { code: true } } },
      })
    : [];
  const byCode = new Map<string, number>();
  for (const c of comps) byCode.set(c.salaryComponent.code, (byCode.get(c.salaryComponent.code) ?? 0) + Number(c.amount));
  const code = (k: string) => byCode.get(k) ?? 0;
  const r2 = (n: number) => Math.round(n * 100) / 100;

  const otIncentive = okLines.reduce((s, l) => s + Number(l.otIncentiveAmount), 0);
  const performanceIncentive = okLines.reduce((s, l) => s + Number(l.performanceIncentive), 0);
  const arrears = code('ARREAR_GROSS') + code('MANUAL_ARREAR_EARN');
  const bonus = code('BONUS');
  const otherAdditions = totals.otherEarnings - totals.otAmount - otIncentive - performanceIncentive - arrears - bonus;

  const arrearDeductions = code('ARREAR_PF') + code('ARREAR_ESI') + code('MANUAL_ARREAR_DED');
  const loanRecovery = code('LOAN');
  const salaryAdvance = code('SALARY_ADVANCE');
  const otherDeductionsRest = totals.otherDeductions - totals.lomAmount - totals.lwfAmount
    - totals.healthInsurance - totals.licAmount - loanRecovery - salaryAdvance - arrearDeductions;

  const breakdown = {
    otIncentive: r2(otIncentive),
    performanceIncentive: r2(performanceIncentive),
    arrears: r2(arrears),
    bonus: r2(bonus),
    otherAdditions: r2(otherAdditions),
    arrearDeductions: r2(arrearDeductions),
    loanRecovery: r2(loanRecovery),
    salaryAdvance: r2(salaryAdvance),
    otherDeductionsRest: r2(otherDeductionsRest),
  };

  const days = okLines.reduce(
    (acc, l) => {
      acc.payableDays += Number(l.payableDays);
      acc.lopDays += l.lopDays;
      return acc;
    },
    { payableDays: 0, lopDays: 0 },
  );

  // Per-employee-type breakdown.
  const byType = new Map<string, { count: number; gross: number; earnings: number; net: number }>();
  for (const l of okLines) {
    const typeId = l.employee.jobInfos[0]?.employeeTypeId ?? 0;
    const key = String(typeId);
    const entry = byType.get(key) ?? { count: 0, gross: 0, earnings: 0, net: 0 };
    entry.count++;
    entry.gross += Number(l.grossEarnings);
    entry.earnings += Number(l.grossEarnings) + Number(l.otherEarningsTotal);
    entry.net += Number(l.netSalary);
    byType.set(key, entry);
  }

  // Load employee type names.
  const typeIds = Array.from(byType.keys()).map(Number).filter((n) => n > 0);
  const types = typeIds.length > 0
    ? await prisma.employeeType.findMany({ where: { id: { in: typeIds } }, select: { id: true, name: true } })
    : [];
  const typeName = new Map(types.map((t) => [String(t.id), t.name]));

  return NextResponse.json({
    run: {
      id: run.id, year: run.year, month: run.month, status: run.status,
      calculatedAt: run.calculatedAt, validatedAt: run.validatedAt, submittedAt: run.submittedAt,
      approvedAt: run.approvedAt, lockedAt: run.lockedAt, postedAt: run.postedAt,
    },
    breakdown,
    days: { payableDays: r2(days.payableDays), lopDays: days.lopDays },
    pendingLines: lines
      .filter((l) => !PAYABLE.has(l.status) && l.status !== 'HOLD')
      .map((l) => ({
        employeeCode: l.employee.oldEmployeeCode?.trim() || l.employee.employeeCode || '',
        name: `${l.employee.firstName} ${l.employee.lastName}`.trim(),
        status: l.status,
      })),
    headcount: {
      total: lines.length,
      ok: okLines.length,
      hold: holdLines.length,
      other: lines.length - okLines.length - holdLines.length,
    },
    // Phase 16 — BRD §23 COMPLETED/PENDING/HOLD classification.
    classification: {
      COMPLETED: okLines.length,
      PENDING: lines.length - okLines.length - holdLines.length,
      HOLD: holdLines.length,
    },
    totals: { ...totals, totalEarnings, employeeDeductions, employerContributions },
    byEmployeeType: Array.from(byType.entries()).map(([typeId, data]) => ({
      employeeTypeId: Number(typeId),
      employeeTypeName: typeName.get(typeId) ?? 'Unknown',
      ...data,
    })),
    holdReasons: holdLines.map((l) => ({
      employeeCode: l.employee.oldEmployeeCode?.trim() || l.employee.employeeCode || '',
      name: `${l.employee.firstName} ${l.employee.lastName}`.trim(),
      holdReason: l.holdReason,
    })),
  });
}
