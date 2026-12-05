/**
 * GET  /api/payroll/runs           — list this company's payroll runs
 * POST /api/payroll/runs           — create a run for a year+month (DRAFT)
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { createPayrollRunSchema } from '@/lib/validations/payroll';
import { employeeOrgWhere, hasOrgFilter, parseOrgFilter } from '@/lib/dashboardOrgFilter';
import { cycleRuleForCompany } from '@/lib/salaryCycleDb';

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'payroll.processing.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  // Optional ?limit=N (newest first). Absent/invalid → every run, as before.
  const sp = new URL(request.url).searchParams;
  const limitRaw = Number(sp.get('limit'));
  const take = Number.isInteger(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, 500) : undefined;
  // Optional dashboard filter (?unitId=&departmentId=&shiftId=&employeeId=):
  // every run is still listed, but the line and hold counts cover only the
  // matching employees. Absent, the counts are exactly as before.
  const org = parseOrgFilter(sp);
  const lineOrg = hasOrgFilter(org) ? { employee: employeeOrgWhere(org) } : {};
  // Optional ?year=&month= (2026-12-05): just that month's run, so a page that
  // opens one month need not list every run first. Absent → every run, as before.
  const yearQ = Number(sp.get('year'));
  const monthQ = Number(sp.get('month'));
  const periodWhere =
    Number.isInteger(yearQ) && yearQ > 2000 && Number.isInteger(monthQ) && monthQ >= 1 && monthQ <= 12
      ? { year: yearQ, month: monthQ }
      : {};

  const runs = await prisma.payrollRun.findMany({
    where: { companyId: scope.companyId, ...periodWhere },
    orderBy: [{ year: 'desc' }, { month: 'desc' }],
    ...(take ? { take } : {}),
    include: { _count: { select: { lines: hasOrgFilter(org) ? { where: lineOrg } : true } } },
  });

  // Additive: number of HOLD lines per run, so list views can show "On Hold"
  // for every run without opening each one.
  const [holdGroups, cycleRule] = await Promise.all([
    runs.length
      ? prisma.payrollLine.groupBy({
          by: ['payrollRunId'],
          where: { payrollRunId: { in: runs.map((r) => r.id) }, status: 'HOLD', ...lineOrg },
          _count: { _all: true },
        })
      : Promise.resolve([]),
    cycleRuleForCompany(scope.companyId),
  ]);
  const holdByRun = new Map(holdGroups.map((g) => [g.payrollRunId, g._count._all]));

  return NextResponse.json({
    data: runs.map((r) => ({ ...r, holdCount: holdByRun.get(r.id) ?? 0 })),
    // Which dates a run's month covers (null = calendar months).
    cycleRule,
  });
}

export async function POST(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'payroll.processing.edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const parsed = createPayrollRunSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Validation failed', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const existing = await prisma.payrollRun.findUnique({
    where: { companyId_year_month: { companyId: scope.companyId, year: parsed.data.year, month: parsed.data.month } },
  });
  if (existing) {
    return NextResponse.json({ error: 'A payroll run already exists for this period', run: existing }, { status: 409 });
  }

  const run = await prisma.payrollRun.create({
    data: { companyId: scope.companyId, year: parsed.data.year, month: parsed.data.month },
  });

  return NextResponse.json(run, { status: 201 });
}
