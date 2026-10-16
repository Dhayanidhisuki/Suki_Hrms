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
import { loadCompanyProfile } from '@/lib/company-profile';
import { generateBankLetterPdf } from '@/lib/payroll/bank-letter-pdf';

const PAYABLE = ['OK', 'PROCESSED', 'PAID'];
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const rupees = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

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

  const lines = await prisma.payrollLine.findMany({
    where: { payrollRunId: runId, status: { in: PAYABLE }, netSalary: { gt: 0 } },
    include: {
      employee: {
        select: {
          employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true,
          bankDetail: { select: { bankName: true, accountNumber: true, ifscCode: true, branchName: true } },
        },
      },
    },
    orderBy: { employeeId: 'asc' },
  });

  const branches = new Map<string, string>();
  const banks = new Map<string, { count: number; totalNet: number; employees: Array<{ code: string; name: string; account: string | null; ifsc: string | null; net: number }> }>();
  for (const l of lines) {
    const bank = l.employee.bankDetail?.bankName?.trim() || 'Missing bank details';
    const g = banks.get(bank) ?? { count: 0, totalNet: 0, employees: [] };
    g.count += 1;
    if (!branches.get(bank) && l.employee.bankDetail?.branchName) branches.set(bank, l.employee.bankDetail.branchName);
    g.totalNet += Number(l.netSalary);
    g.employees.push({
      code: l.employee.oldEmployeeCode ?? l.employee.employeeCode,
      name: `${l.employee.firstName} ${l.employee.lastName}`.trim(),
      account: l.employee.bankDetail?.accountNumber ?? null,
      ifsc: l.employee.bankDetail?.ifscCode ?? null,
      net: Number(l.netSalary),
    });
    banks.set(bank, g);
  }

  let rows = [...banks.entries()].sort((a, b) => b[1].totalNet - a[1].totalNet).map(([bank, g], i) => ({
    id: i,
    bank,
    count: g.count,
    totalNet: Math.round(g.totalNet * 100) / 100,
    employees: g.employees.sort((a, b) => a.code.localeCompare(b.code)),
  }));
  if (bankFilter) rows = rows.filter((r) => r.bank.toLowerCase().includes(bankFilter.toLowerCase()));

  const total = { banks: rows.length, count: rows.reduce((s, r) => s + r.count, 0), net: Math.round(rows.reduce((s, r) => s + r.totalNet, 0) * 100) / 100 };

  if (format === 'pdf') {
    const row = rows.find((r) => r.bank === bankFilter) ?? (rows.length === 1 ? rows[0] : null);
    if (!row) return NextResponse.json({ error: 'Pick one bank for the letter' }, { status: 400 });
    const profile = await loadCompanyProfile(scope.companyId);
    const pdf = await generateBankLetterPdf({
      companyId: scope.companyId,
      companyName: profile?.name ?? '',
      companyAddress: profile?.address ?? null,
      companyPhone: profile?.phone ?? null,
      companyEmail: profile?.email ?? null,
      bankName: row.bank,
      bankBranch: branches.get(row.bank) ?? null,
      date: new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric' }),
      month: `${MONTH_NAMES[run.month - 1]} ${run.year}`,
      totalAmount: `Rs. ${rupees(row.totalNet)}`,
      employees: row.employees.map((e) => ({ code: e.code, name: e.name, accountNo: e.account ?? '-', ifsc: e.ifsc, net: rupees(e.net) })),
    });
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
    const body = rows.map((r) => [r.bank, r.count, r.totalNet]);
    body.push(['TOTAL', total.count, total.net]);
    return new NextResponse([head.join(','), ...body.map((r) => r.join(','))].join('\n'), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="bank_statement_${run.year}_${run.month}.csv"`,
        'X-Export-Count': String(rows.length),
      },
    });
  }

  return NextResponse.json({ run: { id: run.id, year: run.year, month: run.month, status: run.status }, rows, total });
}
