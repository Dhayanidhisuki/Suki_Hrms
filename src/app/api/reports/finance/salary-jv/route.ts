/**
 * GET /api/reports/finance/salary-jv?runId=&format=csv
 *
 * KUN "07_COPY-TABLE" — the monthly salary journal voucher handed to
 * Finance: GL CODE NO | GL NAME | Dr | Cr.
 *
 *   Dr — earning-component totals grouped by the component's glCode
 *        (unmapped earnings roll into SALARY_EXPENSE), plus employer
 *        statutory expense (EMPLOYER_PF / EMPLOYER_ESI).
 *   Cr — employee deduction liabilities (PF/ESI/PT/TDS payables, deduction
 *        components by their glCode, OTHER_DEDUCTIONS for unmapped ones) and
 *        the net-salary accrual (NET_SALARY).
 *   ROUND_OFF posts the balancing residual when rounding leaves a few paise.
 *
 * Payable-side GL accounts come from CompanyPayableGl (configured on the
 * Salary JV page); keys left unmapped are emitted as "(unmapped)" rows so
 * the export stays complete rather than silently dropping a bucket.
 */

import { NextRequest, NextResponse } from 'next/server';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { arrangeTable, screenTablesFrom } from '@/lib/reportExportOrder';
import { prisma } from '@/lib/prisma';

const PAYABLE = ['OK', 'PROCESSED', 'PAID'];
const MONTHS = ['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

interface JvLine { glCode: string; glName: string; dr: number; cr: number }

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

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'payroll.processing.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { searchParams } = new URL(request.url);
  const runId = Number(searchParams.get('runId'));
  const format = searchParams.get('format');
  if (!runId) return NextResponse.json({ error: 'runId is required' }, { status: 400 });

  const run = await prisma.payrollRun.findFirst({ where: { id: runId, companyId: scope.companyId } });
  if (!run) return NextResponse.json({ error: 'Payroll run not found' }, { status: 404 });
  const month = `${run.year}-${String(run.month).padStart(2, '0')}`;
  const voucher = `Salary ${MONTHS[run.month]}-${run.year}`;

  const [lines, components, gls] = await Promise.all([
    prisma.payrollLine.findMany({ where: { payrollRunId: run.id, status: { in: PAYABLE } } }),
    prisma.payrollLineComponent.findMany({
      where: { payrollLine: { payrollRunId: run.id, status: { in: PAYABLE } } },
      include: { salaryComponent: { select: { code: true, name: true, type: true, glCode: true, glName: true } } },
    }),
    prisma.companyPayableGl.findMany({ where: { companyId: scope.companyId } }),
  ]);
  const glByKey = new Map(gls.map((g) => [g.key, g]));
  const gl = (key: string, fallbackName: string): { code: string; name: string } => {
    const g = glByKey.get(key);
    return g ? { code: g.glCode, name: g.glName } : { code: '(unmapped)', name: fallbackName };
  };

  const totals = lines.reduce(
    (t, l) => ({
      pfEmployee: t.pfEmployee + Number(l.pfEmployee),
      pfEmployer: t.pfEmployer + Number(l.pfEmployer),
      epsEmployer: t.epsEmployer + Number(l.epsEmployer),
      esiEmployee: t.esiEmployee + Number(l.esiEmployee),
      esiEmployer: t.esiEmployer + Number(l.esiEmployer),
      pt: t.pt + Number(l.professionalTax),
      tds: t.tds + Number(l.tds),
      // The authoritative non-statutory deduction bucket — already contains
      // canteen/loan/LOM/LIC/HI/LWF and any adhoc/auto deductions, and is
      // exactly what netSalary was reduced by.
      otherDeductions: t.otherDeductions + Number(l.otherDeductionsTotal),
      net: t.net + Number(l.netSalary),
      gross: t.gross + Number(l.grossEarnings),
      otherEarnings: t.otherEarnings + Number(l.otherEarningsTotal),
    }),
    { pfEmployee: 0, pfEmployer: 0, epsEmployer: 0, esiEmployee: 0, esiEmployer: 0, pt: 0, tds: 0, otherDeductions: 0, net: 0, gross: 0, otherEarnings: 0 },
  );

  const jv: JvLine[] = [];
  const dr = (code: string, name: string, amount: number) => { if (amount > 0.004) jv.push({ glCode: code, glName: name, dr: Math.round(amount * 100) / 100, cr: 0 }); };
  const cr = (code: string, name: string, amount: number) => { if (amount > 0.004) jv.push({ glCode: code, glName: name, dr: 0, cr: Math.round(amount * 100) / 100 }); };

  // ── Dr: earning components grouped by their GL ──
  // Statutory deduction components (PF/ESI/PT/TDS rows that payroll writes as
  // informational PayrollLineComponents) are NOT inside otherDeductionsTotal
  // and must not enter the OTHER_DEDUCTIONS bucket — their money posts via
  // the dedicated payable GLs from the line fields.
  const STATUTORY_DED_CODES = new Set(['PF', 'ESI', 'PT', 'TDS', 'PROFESSIONAL_TAX']);
  const earnByGl = new Map<string, { name: string; total: number }>();
  const dedByGl = new Map<string, { name: string; total: number }>();
  let earnTotal = 0;
  let glDedTotal = 0;
  for (const c of components) {
    const sc = c.salaryComponent;
    const amount = Number(c.amount);
    if (sc.type === 'earning') {
      earnTotal += amount;
      const key = sc.glCode ?? 'SALARY_EXPENSE';
      const g = earnByGl.get(key) ?? { name: sc.glName ?? sc.name, total: 0 };
      g.total += amount;
      earnByGl.set(key, g);
    } else if (sc.type === 'deduction' && !STATUTORY_DED_CODES.has(sc.code)) {
      if (sc.glCode) {
        glDedTotal += amount;
        const g = dedByGl.get(sc.glCode) ?? { name: sc.glName ?? sc.name, total: 0 };
        g.total += amount;
        dedByGl.set(sc.glCode, g);
      }
    }
  }
  const salaryExpense = gl('SALARY_EXPENSE', 'SALARY EXPENSE');
  for (const [code, g] of [...earnByGl.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    dr(code === 'SALARY_EXPENSE' ? salaryExpense.code : code, code === 'SALARY_EXPENSE' ? salaryExpense.name : g.name, g.total);
  }
  // Earnings inside netSalary with no component row (applied bonus / manual
  // arrear / adhoc posted straight onto the line) still need a Dr line.
  const earnResidual = totals.gross + totals.otherEarnings - earnTotal;
  dr(salaryExpense.code, 'OTHER EARNINGS', earnResidual);
  const erPf = gl('EMPLOYER_PF', 'EMPLOYER PROVIDENT FUND EXPENSE');
  const erEsi = gl('EMPLOYER_ESI', 'EMPLOYER ESI EXPENSE');
  dr(erPf.code, erPf.name, totals.pfEmployer + totals.epsEmployer);
  dr(erEsi.code, erEsi.name, totals.esiEmployer);

  // ── Cr: statutory payables + deduction payables + net salary accrual ──
  const pfPay = gl('PF_PAYABLE', 'PROVIDENT FUND PAYABLE');
  const esiPay = gl('ESI_PAYABLE', 'ESI PAYABLE');
  const ptPay = gl('PT_PAYABLE', 'PROFESSIONAL TAX PAYABLE');
  const tdsPay = gl('TDS_PAYABLE', 'TDS ON SALARY PAYABLE');
  const othDed = gl('OTHER_DEDUCTIONS', 'OTHER DEDUCTIONS PAYABLE');
  const netPay = gl('NET_SALARY', 'SALARIES & WAGES PAYABLE');
  cr(pfPay.code, pfPay.name, totals.pfEmployee + totals.pfEmployer + totals.epsEmployer);
  cr(esiPay.code, esiPay.name, totals.esiEmployee + totals.esiEmployer);
  cr(ptPay.code, ptPay.name, totals.pt);
  cr(tdsPay.code, tdsPay.name, totals.tds);
  for (const [code, g] of [...dedByGl.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    cr(code, g.name, g.total);
  }
  cr(othDed.code, othDed.name, totals.otherDeductions - glDedTotal);
  cr(netPay.code, netPay.name, totals.net);

  // Balancing residual → ROUND_OFF on whichever side is short.
  const totalDr = jv.reduce((s, r) => s + r.dr, 0);
  const totalCr = jv.reduce((s, r) => s + r.cr, 0);
  const diff = Math.round((totalDr - totalCr) * 100) / 100;
  if (diff !== 0) {
    const ro = gl('ROUND_OFF', 'ROUND OFF');
    if (diff > 0) jv.push({ glCode: ro.code, glName: ro.name, dr: 0, cr: diff });
    else jv.push({ glCode: ro.code, glName: ro.name, dr: -diff, cr: 0 });
  }

  const finalDr = jv.reduce((s, r) => s + r.dr, 0);
  const finalCr = jv.reduce((s, r) => s + r.cr, 0);

  if (format === 'csv') {
    const body: (string | number | null)[][] = jv.map((r) => [
      r.glCode, r.glName, r.dr ? r.dr.toFixed(2) : '', r.cr ? r.cr.toFixed(2) : '',
    ]);
    body.push(['', 'TOTAL', finalDr.toFixed(2), finalCr.toFixed(2)]);
    const arranged = arrangeTable(['GL CODE NO', 'GL NAME', 'Dr', 'Cr'], body, screenTablesFrom(searchParams));
    return csvResponse(`salary-jv-${month}.csv`, arranged.headers, arranged.rows);
  }

  return NextResponse.json({
    run: { id: run.id, year: run.year, month: run.month, status: run.status },
    voucher,
    rows: jv.map((r, i) => ({ id: i, ...r })),
    totals: { dr: Math.round(finalDr * 100) / 100, cr: Math.round(finalCr * 100) / 100 },
  });
}
