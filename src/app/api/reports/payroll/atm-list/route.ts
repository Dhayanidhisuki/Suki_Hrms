/**
 * GET /api/reports/payroll/atm-list?runId=X[&format=csv]
 *
 * ATM List (KUN "06_ATM-List" format): the incentive payout statement for a
 * payroll run — employee code, bank account, name, incentive amount and
 * IFSC — for every employee with a non-zero incentive (OT + OT incentive +
 * PMS incentive). Employees without bank details are flagged.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { EMP_ID_LABEL } from '@/lib/employeeId';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { arrangeTable, screenTablesFrom } from '@/lib/reportExportOrder';

const PAYABLE = ['OK', 'PROCESSED', 'PAID'];

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'payroll.processing.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { searchParams } = new URL(request.url);
  const runId = parseInt(searchParams.get('runId') ?? '0');
  const format = searchParams.get('format');
  if (!runId) return NextResponse.json({ error: 'runId is required' }, { status: 400 });

  const run = await prisma.payrollRun.findFirst({ where: { id: runId, companyId: scope.companyId } });
  if (!run) return NextResponse.json({ error: 'Payroll run not found' }, { status: 404 });

  const lines = await prisma.payrollLine.findMany({
    where: { payrollRunId: runId, status: { in: PAYABLE } },
    include: {
      employee: {
        select: {
          employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true,
          bankDetail: { select: { bankName: true, accountNumber: true, ifscCode: true } },
        },
      },
    },
    orderBy: { employeeId: 'asc' },
  });

  const rows = lines
    .map((l, i) => {
      const amount = Number(l.otAmount) + Number(l.otIncentiveAmount) + Number(l.performanceIncentive);
      const bank = l.employee.bankDetail;
      return {
        id: l.employeeId ?? i,
        employeeCode: l.employee.oldEmployeeCode ?? l.employee.employeeCode,
        employeeName: `${l.employee.firstName} ${l.employee.lastName}`.trim(),
        accountNumber: bank?.accountNumber ?? null,
        ifscCode: bank?.ifscCode ?? null,
        bankName: bank?.bankName ?? null,
        amount: Math.round(amount * 100) / 100,
        missingBank: amount > 0 && !bank?.accountNumber,
      };
    })
    .filter((r) => r.amount > 0)
    .sort((a, b) => a.employeeCode.localeCompare(b.employeeCode));

  const total = rows.reduce((s, r) => s + r.amount, 0);

  if (format === 'csv') {
    const head = ['S.No', EMP_ID_LABEL, 'Account No.', 'Employee Name', 'Amount', 'IFSC CODE'];
    const body: (string | number)[][] = rows.map((r, i) => [i + 1, r.employeeCode, r.accountNumber ?? 'MISSING', r.employeeName, r.amount.toFixed(2), r.ifscCode ?? '']);
    body.push(['', '', '', 'TOTAL', total.toFixed(2), '']);
    const arranged = arrangeTable(head, body, screenTablesFrom(searchParams), { aliases: { 'IFSC CODE': 'IFSC' } });
    return new NextResponse([arranged.headers.join(','), ...arranged.rows.map((r) => r.join(','))].join('\n'), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="atm_list_${run.year}_${run.month}.csv"`,
        'X-Export-Count': String(rows.length),
      },
    });
  }

  return NextResponse.json({ run: { id: run.id, year: run.year, month: run.month, status: run.status }, rows, total, missingBankCount: rows.filter((r) => r.missingBank).length });
}
