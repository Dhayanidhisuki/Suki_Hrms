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

function csvResponse(filename: string, head: string[], rows: (string | number | null)[][]) {
  const body = rows.map((r) => r.map((v) => (typeof v === 'string' && v.includes(',') ? `"${v}"` : (v ?? ''))).join(','));
  return new NextResponse([head.join(','), ...body].join('\n'), {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'X-Export-Count': String(rows.length),
    },
  });
}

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

  // Financial-year pivot — Reports > Finance > ESI & PF Comparison (FY) and
  // Quarterly TDS aggregate every run in Apr FY → Mar FY+1 per employee.
  const financialYear = Number(searchParams.get('financialYear'));
  if (financialYear && ['pf', 'esi', 'esi-pf', 'tds'].includes(type.toLowerCase())) {
    const fyMonths = [4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3].map((m) => ({ year: m >= 4 ? financialYear : financialYear + 1, month: m }));
    const fyRuns = await prisma.payrollRun.findMany({
      where: { companyId: scope.companyId, status: { in: ['CALCULATED', 'APPROVED', 'LOCKED'] }, OR: fyMonths },
    });
    const runIds = fyRuns.map((r) => r.id);
    const runMonth = new Map(fyRuns.map((r) => [r.id, r.month]));
    const fyLines = runIds.length
      ? await prisma.payrollLine.findMany({
          where: { payrollRunId: { in: runIds } },
          include: { employee: { select: { employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true } } },
        })
      : [];

    // employeeId → per-quarter sums (Apr-Jun=Q1 … Jan-Mar=Q4)
    const quarterOf = (m: number) => (m >= 4 && m <= 6 ? 0 : m <= 9 ? 1 : m <= 12 ? 2 : 3);
    const byEmp = new Map<number, {
      code: string; name: string; gross: number;
      pfE: number; pfEr: number; esiE: number; esiEr: number;
      tdsQ: number[];
    }>();
    for (const l of fyLines) {
      if (!PAYABLE.includes(l.status)) continue;
      const e = byEmp.get(l.employeeId) ?? {
        code: l.employee.oldEmployeeCode ?? l.employee.employeeCode,
        name: `${l.employee.firstName} ${l.employee.lastName}`.trim(),
        gross: 0, pfE: 0, pfEr: 0, esiE: 0, esiEr: 0, tdsQ: [0, 0, 0, 0],
      };
      e.gross += Number(l.grossEarnings);
      e.pfE += Number(l.pfEmployee); e.pfEr += Number(l.pfEmployer);
      e.esiE += Number(l.esiEmployee); e.esiEr += Number(l.esiEmployer);
      e.tdsQ[quarterOf(runMonth.get(l.payrollRunId)!)] += Number(l.tds);
      byEmp.set(l.employeeId, e);
    }
    const fyRows = [...byEmp.entries()].sort((a, b) => a[1].code.localeCompare(b[1].code)).map(([employeeId, e], i) => ({ id: employeeId ?? i, ...e }));

    if (format === 'csv') {
      const isTds = type.toLowerCase() === 'tds';
      const head = isTds
        ? ['Employee', 'Name', 'Q1 TDS', 'Q2 TDS', 'Q3 TDS', 'Q4 TDS', 'Total TDS']
        : ['Employee', 'Name', 'Gross', 'PF (Emp)', 'PF (Eor)', 'ESI (Emp)', 'ESI (Eor)', 'Total'];
      return csvResponse(`${type}-fy${financialYear}.csv`, head, fyRows.map((r) =>
        isTds
          ? [r.code, r.name, ...r.tdsQ.map((q) => q.toFixed(2)), r.tdsQ.reduce((a, b) => a + b, 0).toFixed(2)]
          : [r.code, r.name, r.gross.toFixed(2), r.pfE.toFixed(2), r.pfEr.toFixed(2), r.esiE.toFixed(2), r.esiEr.toFixed(2), (r.pfE + r.pfEr + r.esiE + r.esiEr).toFixed(2)]));
    }
    return NextResponse.json({ financialYear, runs: runIds.length, rows: fyRows });
  }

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
