/**
 * GET /api/reports/finance/[type]?runId= | &format=csv
 *
 * Finance views over a payroll run — all derived from the run's lines and
 * line-components, no new calculation:
 *   cost-centre   — headcount / gross / net grouped by the cost centre the
 *                   employee was in at the end of the run's salary month.
 *   general-ledger— salary-component totals (the payroll journal extract:
 *                   earnings + deduction side per component).
 *   salary-overhead— department-wise cost: gross + employer statutory
 *                    (PF/ESI employer share, LWF) = true salary overhead.
 */

import { NextRequest, NextResponse } from 'next/server';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { prisma } from '@/lib/prisma';
import { EMP_ID_LABEL, empId } from '@/lib/employeeId';
import { costCentreOn } from '@/lib/masters/costStructure';
import { salaryCycle } from '@/lib/salaryCycle';
import { cycleRuleForCompany } from '@/lib/salaryCycleDb';
import { arrangeTable, screenTablesFrom, type ArrangeOptions, type ScreenTable } from '@/lib/reportExportOrder';

const TYPES = ['cost-centre', 'general-ledger', 'salary-overhead', 'salary-to-bank', 'unpaid-salary-ot'] as const;
type ReportType = (typeof TYPES)[number];
const PAYABLE = ['OK', 'PROCESSED', 'PAID'];

/**
 * `screen` (from ?cols=) puts the file's columns in the order the user arranged
 * the table on screen, minus hidden ones; [] (no ?cols=) leaves the file as is.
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
  // Screen column layout for the CSV (not the bank file — its layout is fixed).
  const screen = screenTablesFrom(searchParams);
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
          jobInfos: { ...(rt === 'cost-centre' ? {} : { where: { effectiveTo: null }, take: 1 }), select: {
            department: { select: { name: true } },
            costCentreId: true, effectiveFrom: true, effectiveTo: true,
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
        employeeCode: empId(l.employee),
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
      employeeCode: empId(l.employee),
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
        rows.map((r) => [r.employeeCode, r.employeeName, r.department ?? '', r.status, r.holdReason ?? '', r.gross, r.otAmount, r.incentive, r.net]),
        screen, { aliases: { Name: 'Employee' } });
    }
    return NextResponse.json({ run: { id: run.id, year: run.year, month: run.month, status: run.status }, rows });
  }

  // The cost centre each employee was in that month, not today's: someone who
  // moved since must not take their old months' cost with them. JobInfo carries
  // costCentreId scalar only — resolve names in one pass.
  const ccOf = new Map<number, number | null>();
  if (rt === 'cost-centre') {
    const monthEnd = salaryCycle(run.year, run.month, await cycleRuleForCompany(scope.companyId)).end;
    for (const l of payable) ccOf.set(l.employeeId, costCentreOn(l.employee.jobInfos, monthEnd));
  }
  const ccIds = [...new Set([...ccOf.values()].filter((v): v is number => v != null))];
  const ccs = ccIds.length
    ? await prisma.costCentre.findMany({ where: { id: { in: ccIds } }, select: { id: true, code: true, name: true } })
    : [];
  const ccById = new Map(ccs.map((c) => [c.id, c]));

  if (rt === 'general-ledger') {
    // Payable lines only — the same population as the Salary JV and bank file.
    // HOLD lines (pay withheld, often stale components) made the GL disagree
    // with the JV (Nov 2026: ₹10,094 of HOLD lines in GL net only).
    const components = await prisma.payrollLineComponent.findMany({
      where: { payrollLine: { payrollRunId: run.id, status: { in: PAYABLE } } },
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
    // Several payroll amounts live only as PayrollLine fields and are never
    // written as PayrollLineComponent rows (PT, TDS, LOM, LIC, health
    // insurance, LWF, OT, flat Deduction Rates, night allowance, ...). Add
    // each known field as its own row when no component carries its code,
    // then put whatever is still unaccounted into an "Other — not itemised"
    // row per side, so the ledger totals tie to the payroll lines.
    const runLines = await prisma.payrollLine.findMany({ where: { payrollRunId: run.id, status: { in: PAYABLE } } });
    const addSynthetic = (code: string, name: string, type: string, pick: (l: (typeof runLines)[number]) => number) => {
      if (groups.has(code)) return;
      const g = { code, name, type, total: 0, employees: new Set<number>(), amount: 0 };
      for (const l of runLines) {
        const v = pick(l);
        if (v) { g.total += v; g.employees.add(l.id); }
      }
      if (g.total) groups.set(code, g);
    };
    addSynthetic('OT', 'Overtime', 'earning', (l) => Number(l.otAmount));
    addSynthetic('PT', 'Professional Tax', 'deduction', (l) => Number(l.professionalTax));
    addSynthetic('TDS', 'TDS', 'deduction', (l) => Number(l.tds));
    addSynthetic('LOM', 'LOM (Loss of Minutes)', 'deduction', (l) => Number(l.lomAmount));
    addSynthetic('LIC', 'LIC', 'deduction', (l) => Number(l.licAmount));
    addSynthetic('HEALTH_INS', 'Health Insurance', 'deduction', (l) => Number(l.healthInsurance));
    addSynthetic('LWF', 'LWF', 'deduction', (l) => Number(l.lwfAmount));
    const sideTotal = (side: 'earn' | 'ded') => [...groups.values()]
      .filter((g) => (side === 'earn') === g.type.toLowerCase().includes('earn'))
      .reduce((s, g) => s + g.total, 0);
    const lineEarnings = runLines.reduce((s, l) => s + Number(l.grossEarnings) + Number(l.otherEarningsTotal), 0);
    const lineDeductions = runLines.reduce((s, l) =>
      s + Number(l.pfEmployee) + Number(l.esiEmployee) + Number(l.professionalTax) + Number(l.tds) + Number(l.otherDeductionsTotal), 0);
    const earnGap = Math.round((lineEarnings - sideTotal('earn')) * 100) / 100;
    const dedGap = Math.round((lineDeductions - sideTotal('ded')) * 100) / 100;
    if (earnGap) groups.set('~OTHER_EARN', { code: 'OTHER_EARN', name: 'Other earnings — not itemised', type: 'earning', total: earnGap, employees: new Set(), amount: 0 });
    if (dedGap) groups.set('~OTHER_DED', { code: 'OTHER_DED', name: 'Other deductions — not itemised', type: 'deduction', total: dedGap, employees: new Set(), amount: 0 });

    const rows = [...groups.values()].sort((a, b) => a.code.localeCompare(b.code));
    const earnings = rows.filter((r) => r.type.toLowerCase().includes('earn')).reduce((s, r) => s + r.total, 0);
    const deductions = rows.filter((r) => !r.type.toLowerCase().includes('earn')).reduce((s, r) => s + r.total, 0);

    if (format === 'csv') {
      return csvResponse(`gl-${month}.csv`, ['Component', 'Name', 'Side', 'Total', 'Lines'],
        rows.map((r) => [r.code, r.name, r.type, r.total.toFixed(2), r.employees.size]), screen);
    }
    return NextResponse.json({
      run: { id: run.id, year: run.year, month: run.month, status: run.status },
      rows: rows.map((r, i) => ({ id: i, code: r.code, name: r.name, side: r.type, total: r.total, lineCount: r.employees.size })),
      summary: { earnings, deductions, net: earnings - deductions },
    });
  }

  // cost-centre | salary-overhead — group lines by a JobInfo dimension.
  const groups = new Map<string, {
    key: string; headcount: number; gross: number; otherEarnings: number; net: number;
    pfEmployer: number; esiEmployer: number; lwf: number; employees: Set<number>;
  }>();
  for (const l of payable) {
    const ji = l.employee.jobInfos[0];
    const ccId = ccOf.get(l.employeeId);
    const cc = ccId != null ? ccById.get(ccId) : undefined;
    const key = rt === 'cost-centre'
      ? (cc ? `${cc.name} (${cc.code})` : '— Unassigned —')
      : (ji?.department?.name ?? '— Unassigned —');
    const g = groups.get(key) ?? { key, headcount: 0, gross: 0, otherEarnings: 0, net: 0, pfEmployer: 0, esiEmployer: 0, lwf: 0, employees: new Set<number>() };
    g.gross += Number(l.grossEarnings);
    // Allowances, OT, incentives etc. paid on top of gross — part of the cost.
    g.otherEarnings += Number(l.otherEarningsTotal);
    g.net += Number(l.netSalary);
    // Employer PF = EPF (pfEmployer, 3.67%) + EPS pension (epsEmployer, 8.33%).
    g.pfEmployer += Number(l.pfEmployer) + Number(l.epsEmployer);
    g.esiEmployer += Number(l.esiEmployer);
    g.lwf += Number(l.lwfAmount);
    g.employees.add(l.employeeId);
    g.headcount = g.employees.size;
    groups.set(key, g);
  }
  const rows = [...groups.values()].sort((a, b) => a.key.localeCompare(b.key));
  // Employer cost = everything paid to the employee (gross + other earnings)
  // + employer PF (EPF + EPS) + employer ESI. lwfAmount on the line is the
  // employee's own LWF deduction (already inside gross), so it is not added.
  const totalCost = (r: { gross: number; otherEarnings: number; pfEmployer: number; esiEmployer: number }) =>
    r.gross + r.otherEarnings + r.pfEmployer + r.esiEmployer;

  if (format === 'csv') {
    const isCC = rt === 'cost-centre';
    const head = isCC ? ['Cost Centre', 'Headcount', 'Gross', 'Net']
      : ['Department', 'Headcount', 'Gross', 'Other Earnings', 'PF (Employer)', 'ESI (Employer)', 'LWF (Employee)', 'Total Cost'];
    return csvResponse(`${rt}-${month}.csv`, head, rows.map((r) =>
      isCC ? [r.key, r.headcount, r.gross.toFixed(2), r.net.toFixed(2)]
        : [r.key, r.headcount, r.gross.toFixed(2), r.otherEarnings.toFixed(2), r.pfEmployer.toFixed(2), r.esiEmployer.toFixed(2), r.lwf.toFixed(2), totalCost(r).toFixed(2)]), screen);
  }

  return NextResponse.json({
    run: { id: run.id, year: run.year, month: run.month, status: run.status },
    rows: rows.map((r, i) => ({
      id: i,
      group: r.key,
      headcount: r.headcount,
      gross: r.gross,
      otherEarnings: r.otherEarnings,
      net: r.net,
      pfEmployer: r.pfEmployer,
      esiEmployer: r.esiEmployer,
      lwf: r.lwf,
      totalCost: totalCost(r),
    })),
  });
}
