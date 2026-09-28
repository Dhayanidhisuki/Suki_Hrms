/**
 * GET /api/reports/statutory/[type]?runId= | ?year=&month= | &format=csv
 *
 * One statutory register for PF / ESI / LWF / TDS — the amounts already live
 * on PayrollLine (pfEmployee/pfEmployer, esiEmployee/esiEmployer, lwfAmount,
 * tds), so this aggregates a payroll run's lines per employee rather than
 * recomputing. Read-only; powers both Payroll > Statutory and the matching
 * Reports > Statutory leaves. Lines still on HOLD are listed (greyed in the
 * UI) but excluded from the totals so the register reconciles to the run.
 */

import { NextRequest, NextResponse } from 'next/server';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { prisma } from '@/lib/prisma';

const TYPE_FIELDS: Record<string, { label: string; employee: string; employer: string | null }> = {
  pf:  { label: 'PF',  employee: 'pfEmployee',  employer: 'pfEmployer' },
  esi: { label: 'ESI', employee: 'esiEmployee', employer: 'esiEmployer' },
  lwf: { label: 'LWF', employee: 'lwfAmount',   employer: null },
  tds: { label: 'TDS', employee: 'tds',         employer: null },
};

const PAYABLE = ['OK', 'PROCESSED', 'PAID'];

export async function GET(request: NextRequest, { params }: { params: Promise<{ type: string }> }) {
  const permErr = await checkSpecificPermission(request, 'payroll.processing.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { type } = await params;
  const cfg = TYPE_FIELDS[type.toLowerCase()];
  if (!cfg) return NextResponse.json({ error: `Unknown statutory type '${type}' — expected pf | esi | lwf | tds` }, { status: 400 });

  const { searchParams } = new URL(request.url);
  const runIdParam = searchParams.get('runId');
  const year = Number(searchParams.get('year'));
  const month = Number(searchParams.get('month'));
  const format = searchParams.get('format');

  const run = runIdParam
    ? await prisma.payrollRun.findFirst({ where: { id: Number(runIdParam), companyId: scope.companyId } })
    : year && month
      ? await prisma.payrollRun.findFirst({ where: { companyId: scope.companyId, year, month } })
      : null;
  if (!run) return NextResponse.json({ error: 'Pass runId or year+month of a payroll run' }, { status: 400 });

  const lines = await prisma.payrollLine.findMany({
    where: { payrollRunId: run.id },
    include: {
      employee: {
        select: {
          employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true,
          jobInfos: { where: { effectiveTo: null }, take: 1, select: { department: { select: { name: true } }, unit: { select: { name: true } } } },
        },
      },
    },
    orderBy: { employee: { employeeCode: 'asc' } },
  });

  const empField = cfg.employee as 'pfEmployee';
  const erField = cfg.employer as 'pfEmployer' | null;

  const rows = lines.map((l) => {
    const payable = PAYABLE.includes(l.status);
    const employeeAmt = payable ? Number(l[empField]) : 0;
    const employerAmt = erField && payable ? Number(l[erField]) : 0;
    return {
      id: l.employeeId,
      employeeId: l.employeeId,
      employeeCode: l.employee.employeeCode,
      oldEmployeeCode: l.employee.oldEmployeeCode,
      employeeName: `${l.employee.firstName} ${l.employee.lastName}`.trim(),
      department: l.employee.jobInfos[0]?.department?.name ?? null,
      unit: l.employee.jobInfos[0]?.unit?.name ?? null,
      status: l.status,
      holdReason: l.holdReason,
      gross: Number(l.grossEarnings),
      employeeShare: employeeAmt,
      employerShare: cfg.employer ? employerAmt : null,
      total: employeeAmt + employerAmt,
    };
  });

  const totals = rows.reduce(
    (t, r) => ({
      gross: t.gross + r.gross,
      employeeShare: t.employeeShare + r.employeeShare,
      employerShare: t.employerShare + (r.employerShare ?? 0),
      total: t.total + r.total,
      count: t.count + (PAYABLE.includes(r.status) ? 1 : 0),
    }),
    { gross: 0, employeeShare: 0, employerShare: 0, total: 0, count: 0 }
  );

  if (format === 'csv') {
    const head = ['Employee Code', 'Employee Name', 'Department', 'Unit', 'Gross', `${cfg.label} (Employee)`, ...(cfg.employer ? [`${cfg.label} (Employer)`] : []), 'Total'];
    const body = rows.filter((r) => PAYABLE.includes(r.status)).map((r) =>
      [r.employeeCode, `"${r.employeeName}"`, r.department ?? '', r.unit ?? '', r.gross, r.employeeShare, ...(cfg.employer ? [r.employerShare] : []), r.total].join(',')
    );
    body.push(['TOTALS', `"${totals.count} employees"`, '', '', totals.gross, totals.employeeShare, ...(cfg.employer ? [totals.employerShare] : []), totals.total].join(','));
    const csv = [head.join(','), ...body].join('\n');
    return new NextResponse(csv, {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${type}-register-${run.year}-${String(run.month).padStart(2, '0')}.csv"`,
        'X-Export-Count': String(rows.length),
      },
    });
  }

  return NextResponse.json({
    type: type.toLowerCase(),
    run: { id: run.id, year: run.year, month: run.month, status: run.status },
    rows,
    totals,
  });
}
