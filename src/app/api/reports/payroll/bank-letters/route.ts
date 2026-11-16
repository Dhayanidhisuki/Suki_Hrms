/**
 * GET /api/reports/payroll/bank-letters?runId=X[&bank=&format=csv]
 *     &format=pdf&bank=<exact bank name> — that bank's salary credit request
 *     letter (the company's uploaded template when there is one).
 *
 * Bank Statement (KUN "Bank Statement Report" format): salary credit grouped
 * by bank — per bank the employee count, total net payable and the employee
 * list (code, name, account, net) — the data behind each bank's salary
 * credit letter. Employees without bank details are grouped separately.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { buildBankLetter, loadRunBankRows } from '@/lib/payroll/bank-mail-data';
import { arrangeTable, screenTablesFrom } from '@/lib/reportExportOrder';

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'payroll.processing.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { searchParams } = new URL(request.url);
  const runId = parseInt(searchParams.get('runId') ?? '0');
  const bankFilter = searchParams.get('bank');
  const format = searchParams.get('format');
  if (!runId) return NextResponse.json({ error: 'runId is required' }, { status: 400 });

  const run = await prisma.payrollRun.findFirst({ where: { id: runId, companyId: scope.companyId } });
  if (!run) return NextResponse.json({ error: 'Payroll run not found' }, { status: 404 });

  const { rows: allRows, branches } = await loadRunBankRows(runId);
  let rows = allRows;
  if (bankFilter) rows = rows.filter((r) => r.bank.toLowerCase().includes(bankFilter.toLowerCase()));

  const total = { banks: rows.length, count: rows.reduce((s, r) => s + r.count, 0), net: Math.round(rows.reduce((s, r) => s + r.totalNet, 0) * 100) / 100 };

  if (format === 'pdf') {
    const row = rows.find((r) => r.bank === bankFilter) ?? (rows.length === 1 ? rows[0] : null);
    if (!row) return NextResponse.json({ error: 'Pick one bank for the letter' }, { status: 400 });
    const pdf = await buildBankLetter(scope.companyId, run, row, branches.get(row.bank) ?? null);
    const safe = row.bank.replace(/[^\w-]+/g, '_');
    return new NextResponse(Buffer.from(pdf), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="salary_credit_${safe}_${run.year}_${String(run.month).padStart(2, '0')}.pdf"`,
        'Cache-Control': 'no-store',
      },
    });
  }

  if (format === 'csv') {
    const head = ['Bank', 'Employees', 'Total Net Payable'];
    const body: (string | number)[][] = rows.map((r) => [r.bank, r.count, r.totalNet]);
    body.push(['TOTAL', total.count, total.net]);
    const arranged = arrangeTable(head, body, screenTablesFrom(searchParams));
    return new NextResponse([arranged.headers.join(','), ...arranged.rows.map((r) => r.join(','))].join('\n'), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="bank_statement_${run.year}_${run.month}.csv"`,
        'X-Export-Count': String(rows.length),
      },
    });
  }

  return NextResponse.json({ run: { id: run.id, year: run.year, month: run.month, status: run.status }, rows, total });
}
