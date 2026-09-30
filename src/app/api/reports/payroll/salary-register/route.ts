/**
 * GET /api/reports/payroll/salary-register
 *   ?year=&month=&department=&search=&format=csv
 *
 * Salary Register — the automated form of KUN's manually maintained
 * "Salary Register" workbook (checklist item 1). Column set, the fixed vs
 * earned split and the deduction remainder are documented and verified in
 * src/lib/payroll/salaryRegister.ts.
 *
 * When no payroll run exists for the period this returns 200 with
 * `run: null` and an empty result rather than 404, matching the OT
 * register's convention.
 */

import { NextRequest, NextResponse } from 'next/server';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { computeSalaryRegister } from '@/lib/payroll/salaryRegister';

function csvLine(values: unknown[]): string {
  return values
    .map((v) => {
      const s = typeof v === 'number' ? (Number.isInteger(v) ? String(v) : v.toFixed(2)) : String(v ?? '');
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    })
    .join(',');
}

const REGISTER_HEADERS = [
  'Sl No', 'Emp ID', 'Employee Name', 'Month/Year', 'Department', 'Designation',
  'Date of Joining', 'Gender', 'Sal Structure', 'Category',
  'Fixed Gross', 'BASIC', 'HRA', 'LTA', 'MEDI ALLOW', 'EDU ALLOW', 'ACTUAL GROSS',
  'Sal Cal Days', 'LOP Availed', 'Pay Days',
  'BASIC', 'HRA', 'LTA', 'MEDI ALLOW', 'EDU ALLOW', 'ADD HRA', 'Total Earning',
  'CANTEEN DE', 'LWF', 'MOBILE DED', 'OTHER DED', 'MEDICLAIM', 'SALARY ADV',
  'SNACKS DED', 'PF', 'ESI', 'PT', 'TDS', 'Other Deduction', 'Total Deduction',
  'Net Amount', 'Bank A/c No', 'Bank IFSC', 'Bank Name', 'Remark',
];

import type { SalaryRegisterRow } from '@/lib/payroll/salaryRegister';

function registerCells(r: SalaryRegisterRow): unknown[] {
  return [
    r.slNo, r.employeeCode, r.employeeName, r.monthYearLabel, r.department ?? '',
    r.designation ?? '', r.dateOfJoining ?? '', r.gender ?? '', r.salStructure ?? '',
    r.category ?? '',
    r.fixedGross.toFixed(2), r.fixedBasic.toFixed(2), r.fixedHra.toFixed(2), r.fixedLta.toFixed(2),
    r.fixedMediAllow.toFixed(2), r.fixedEduAllow.toFixed(2), r.actualGross.toFixed(2),
    r.salCalDays, r.lopAvailed, r.payDays.toFixed(2),
    r.earnedBasic.toFixed(2), r.earnedHra.toFixed(2), r.earnedLta.toFixed(2), r.earnedMediAllow.toFixed(2),
    r.earnedEduAllow.toFixed(2), r.earnedAddHra.toFixed(2), r.totalEarning.toFixed(2),
    r.canteenDed.toFixed(2), r.lwf.toFixed(2), r.mobileDed.toFixed(2), r.otherDed.toFixed(2),
    r.mediclaim.toFixed(2), r.salaryAdv.toFixed(2), r.snacksDed.toFixed(2),
    r.pf.toFixed(2), r.esi.toFixed(2), r.pt.toFixed(2), r.tds.toFixed(2),
    r.otherDeduction.toFixed(2), r.totalDeduction.toFixed(2),
    r.netAmount.toFixed(2), r.bankAccountNumber ?? '', r.bankIfsc ?? '', r.bankName ?? '', r.remark,
  ];
}

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'payroll.processing.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { searchParams } = new URL(request.url);
  const year = parseInt(searchParams.get('year') ?? '', 10);
  const month = parseInt(searchParams.get('month') ?? '', 10);
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    return NextResponse.json({ error: 'year and month are required' }, { status: 400 });
  }

  const format = searchParams.get('format');
  const department = searchParams.get('department')?.trim() || undefined;
  const search = searchParams.get('search')?.trim() || undefined;

  const result = await computeSalaryRegister(scope.companyId, year, month, { department, search });

  if (format === 'csv') {
    if (!result.run) {
      return NextResponse.json({ error: 'No payroll run for this period — run payroll first.' }, { status: 409 });
    }
    const body = result.rows.map((r) => csvLine(registerCells(r)));
    body.push(
      csvLine([
        'TOTAL', '', '', '', '', '', '', '', '', '',
        result.totals.fixedGross.toFixed(2), '', '', '', '', '', result.totals.actualGross.toFixed(2),
        '', '', '',
        '', '', '', '', '', '', result.totals.totalEarning.toFixed(2),
        '', '', '', '', '', '', '', '', '', '', '', result.totals.totalDeduction.toFixed(2),
        result.totals.netAmount.toFixed(2), '', '', '', '',
      ])
    );
    return new NextResponse([csvLine(REGISTER_HEADERS), ...body].join('\n'), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="salary_register_${year}_${String(month).padStart(2, '0')}.csv"`,
        'X-Export-Count': String(result.rows.length),
      },
    });
  }

  return NextResponse.json(result);
}
