/**
 * GET /api/reports/finance/[type]?runId= | &format=csv
 *
 * Finance views over a payroll run — all derived from the run's lines and
 * line-components, no new calculation:
 *   cost-centre   — headcount / gross / net grouped by the employee's
 *                   current cost centre (JobInfo).
 *   general-ledger— salary-component totals (the payroll journal extract:
 *                   earnings + deduction side per component).
 *   salary-overhead— department-wise cost: gross + employer statutory
 *                    (PF/ESI employer share, LWF) = true salary overhead.
 */

import { NextRequest, NextResponse } from 'next/server';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { prisma } from '@/lib/prisma';
import { EMP_ID_LABEL } from '@/lib/employeeId';

const TYPES = ['cost-centre', 'general-ledger', 'salary-overhead', 'salary-to-bank', 'unpaid-salary-ot'] as const;
type ReportType = (typeof TYPES)[number];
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
  const rt = type.toLowerCase() as ReportType;
  if (!TYPES.includes(rt)) {
    return NextResponse.json({ error: `Unknown report type '${type}' — expected ${TYPES.join(' | ')}` }, { status: 400 });
  }

  const { searchParams } = new URL(request.url);
  const runId = Number(searchParams.get('runId'));
  const format = searchParams.get('format');
  if (!runId) return NextResponse.json({ error: 'runId is required' }, { status: 400 });

  const run = await prisma.payrollRun.findFirst({ where: { id: runId, companyId: scope.companyId } });
  if (!run) return NextResponse.json({ error: 'Payroll run not found' }, { status: 404 });

  const lines = await prisma.payrollLine.findMany({
    where: { payrollRunId: run.id },
    include: {
      employee: {
        select: {
          employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true,
          bankDetail: { select: { bankName: true, accountNumber: true, ifscCode: true } },
          jobInfos: { where: { effectiveTo: null }, take: 1, select: {
            department: { select: { name: true } },
            costCentreId: true,
          } },
        },
      },
    },
  });
  const payable = lines.filter((l) => PAYABLE.includes(l.status));
  const month = `${run.year}-${String(run.month).padStart(2, '0')}`;

  if (rt === 'salary-to-bank') {
    const rows = payable.map((l, i) => {
      const bank = l.employee.bankDetail;
      return {
        id: i,
        employeeCode: l.employee.oldEmployeeCode ?? l.employee.employeeCode,
        employeeName: `${l.employee.firstName} ${l.employee.lastName}`.trim(),
        bankName: bank?.bankName ?? null,
        accountNumber: bank?.accountNumber ?? null,
        ifscCode: bank?.ifscCode ?? null,
        net: Number(l.netSalary),
        missingBank: !bank?.accountNumber,
      };
    });
    if (format === 'csv') {
      return csvResponse(`salary-to-bank-${month}.csv`, [EMP_ID_LABEL, 'Name', 'Bank', 'Account', 'IFSC', 'Net'],
        rows.map((r) => [r.employeeCode, r.employeeName, r.bankName ?? 'MISSING', r.accountNumber ?? '', r.ifscCode ?? '', r.net.toFixed(2)]));
    }
    return NextResponse.json({ run: { id: run.id, year: run.year, month: run.month, status: run.status }, rows });
  }

  if (rt === 'unpaid-salary-ot') {
    const rows = lines.filter((l) => !PAYABLE.includes(l.status)).map((l, i) => ({
      id: i,
      employeeCode: l.employee.oldEmployeeCode ?? l.employee.employeeCode,
      employeeName: `${l.employee.firstName} ${l.employee.lastName}`.trim(),
      department: l.employee.jobInfos[0]?.department?.name ?? null,
      status: l.status,
      holdReason: l.holdReason,
      gross: Number(l.grossEarnings),
      net: Number(l.netSalary),
      otAmount: Number(l.otAmount),
      incentive: Number(l.otIncentiveAmount) + Number(l.performanceIncentive),
    }));
    if (format === 'csv') {
      return csvResponse(`unpaid-${month}.csv`, [EMP_ID_LABEL, 'Name', 'Department', 'Status', 'Hold Reason', 'Gross', 'OT', 'Incentive', 'Net'],
        rows.map((r) => [r.employeeCode, r.employeeName, r.department ?? '', r.status, r.holdReason ?? '', r.gross, r.otAmount, r.incentive, r.net]));
    }
    return NextResponse.json({ run: { id: run.id, year: run.year, month: run.month, status: run.status }, rows });
  }

  // JobInfo carries costCentreId scalar only — resolve names in one pass.
  const ccIds = [...new Set(payable.map((l) => l.employee.jobInfos[0]?.costCentreId).filter((v): v is number => v != null))];
  const ccs = rt === 'cost-centre' && ccIds.length
    ? await prisma.costCentre.findMany({ where: { id: { in: ccIds } }, select: { id: true, code: true, name: true } })
    : [];
  const ccById = new Map(ccs.map((c) => [c.id, c]));

  if (rt === 'general-ledger') {
    const components = await prisma.payrollLineComponent.findMany({
      where: { payrollLine: { payrollRunId: run.id } },
      include: { salaryComponent: { select: { code: true, name: true, type: true } } },
    });
    const groups = new Map<string, { code: string; name: string; type: string; total: number; employees: Set<number>; amount: number }>();
    for (const c of components) {
      const sc = c.salaryComponent;
      const key = sc.code;
      const g = groups.get(key) ?? { code: sc.code, name: sc.name, type: sc.type ?? '—', total: 0, employees: new Set<number>(), amount: 0 };
      g.total += Number(c.amount);
      g.employees.add(c.payrollLineId);
      groups.set(key, g);
    }
    const rows = [...groups.values()].sort((a, b) => a.code.localeCompare(b.code));
    const earnings = rows.filter((r) => r.type.toLowerCase().includes('earn')).reduce((s, r) => s + r.total, 0);
    const deductions = rows.filter((r) => !r.type.toLowerCase().includes('earn')).reduce((s, r) => s + r.total, 0);

    if (format === 'csv') {
      return csvResponse(`gl-${month}.csv`, ['Component', 'Name', 'Side', 'Total', 'Lines'],
        rows.map((r) => [r.code, r.name, r.type, r.total.toFixed(2), r.employees.size]));
    }
    return NextResponse.json({
      run: { id: run.id, year: run.year, month: run.month, status: run.status },
      rows: rows.map((r, i) => ({ id: i, code: r.code, name: r.name, side: r.type, total: r.total, lineCount: r.employees.size })),
      summary: { earnings, deductions, net: earnings - deductions },
    });
  }

  // cost-centre | salary-overhead — group lines by a JobInfo dimension.
  const groups = new Map<string, {
    key: string; headcount: number; gross: number; net: number;
    pfEmployer: number; esiEmployer: number; lwf: number; employees: Set<number>;
  }>();
  for (const l of payable) {
    const ji = l.employee.jobInfos[0];
    const cc = ji?.costCentreId != null ? ccById.get(ji.costCentreId) : undefined;
    const key = rt === 'cost-centre'
      ? (cc ? `${cc.name} (${cc.code})` : '— Unassigned —')
      : (ji?.department?.name ?? '— Unassigned —');
    const g = groups.get(key) ?? { key, headcount: 0, gross: 0, net: 0, pfEmployer: 0, esiEmployer: 0, lwf: 0, employees: new Set<number>() };
    g.gross += Number(l.grossEarnings);
    g.net += Number(l.netSalary);
    g.pfEmployer += Number(l.pfEmployer);
    g.esiEmployer += Number(l.esiEmployer);
    g.lwf += Number(l.lwfAmount);
    g.employees.add(l.employeeId);
    g.headcount = g.employees.size;
    groups.set(key, g);
  }
  const rows = [...groups.values()].sort((a, b) => a.key.localeCompare(b.key));

  if (format === 'csv') {
    const isCC = rt === 'cost-centre';
    const head = isCC ? ['Cost Centre', 'Headcount', 'Gross', 'Net']
      : ['Department', 'Headcount', 'Gross', 'PF (Employer)', 'ESI (Employer)', 'LWF', 'Total Cost'];
    return csvResponse(`${rt}-${month}.csv`, head, rows.map((r) =>
      isCC ? [r.key, r.headcount, r.gross.toFixed(2), r.net.toFixed(2)]
        : [r.key, r.headcount, r.gross.toFixed(2), r.pfEmployer.toFixed(2), r.esiEmployer.toFixed(2), r.lwf.toFixed(2), (r.gross + r.pfEmployer + r.esiEmployer + r.lwf).toFixed(2)]));
  }

  return NextResponse.json({
    run: { id: run.id, year: run.year, month: run.month, status: run.status },
    rows: rows.map((r, i) => ({
      id: i,
      group: r.key,
      headcount: r.headcount,
      gross: r.gross,
      net: r.net,
      pfEmployer: r.pfEmployer,
      esiEmployer: r.esiEmployer,
      lwf: r.lwf,
      totalCost: r.gross + r.pfEmployer + r.esiEmployer + r.lwf,
    })),
  });
}
