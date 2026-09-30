/**
 * GET  /api/bonus/records?acYear=2026&unitId=&status=  — list this
 *      company's bonus records for the given accounting year.
 * POST /api/bonus/records   — batch-calculate. Body: { acYear }. Matches
 *      Payroll's POST /api/payroll/runs/[id]/calculate shape.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { calculateBonusSchema } from '@/lib/validations/bonus';
import { calculateBonusRecords } from '@/lib/bonusCalculation';

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'payroll.bonus.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { searchParams } = new URL(request.url);
  const acYear = searchParams.get('acYear') ? Number(searchParams.get('acYear')) : undefined;
  const status = searchParams.get('status');
  const unitId = searchParams.get('unitId') ? Number(searchParams.get('unitId')) : undefined;
  const format = searchParams.get('format');

  const data = await prisma.bonusRecord.findMany({
    where: {
      companyId: scope.companyId,
      ...(acYear ? { acYear } : {}),
      ...(status ? { status } : {}),
      ...(unitId ? { employee: { jobInfos: { some: { effectiveTo: null, unitId } } } } : {}),
    },
    include: {
      employee: {
        select: {
          id: true,
          oldEmployeeCode: true,
          employeeCode: true,
          firstName: true,
          lastName: true,
          isActive: true,
          bankDetail: { select: { bankName: true, accountNumber: true, ifscCode: true } },
          exitInterview: { select: { exitDate: true } },
          jobInfos: {
            where: { effectiveTo: null },
            take: 1,
            select: { department: { select: { name: true } }, designation: { select: { name: true } } },
          },
        },
      },
    },
    orderBy: [{ acYear: 'desc' }, { employee: { oldEmployeeCode: 'asc' } }],
  });

  // KUN "Earned Basic Salary Summary / Bonus to be Payable" sheet: one row
  // per employee, 12 columns of earned BASIC for the accounting year
  // (Apr acYear → Mar acYear+1), then Bonus Earned Total / % / Net Payable /
  // bank / remarks. Monthly basic comes from PayrollLineComponent rows whose
  // component is named/coded BASIC.
  if (format === 'csv' && acYear) {
    const empIds = data.map((r) => r.employeeId);
    const basicLines = await prisma.payrollLineComponent.findMany({
      where: {
        payrollLine: {
          employeeId: { in: empIds },
          payrollRun: {
            companyId: scope.companyId,
            OR: [
              { year: acYear, month: { gte: 4 } },
              { year: acYear + 1, month: { lte: 3 } },
            ],
          },
        },
        salaryComponent: { OR: [{ code: { in: ['BASIC', 'BASIC_SALARY'] } }, { name: 'Basic' }] },
      },
      include: { payrollLine: { select: { employeeId: true, payrollRun: { select: { year: true, month: true } } } } },
    });
    // month index 0=Apr … 11=Mar
    const mIdx = (y: number, m: number) => (m >= 4 ? m - 4 : m + 8);
    const basicByEmp = new Map<number, number[]>();
    for (const c of basicLines) {
      const l = c.payrollLine;
      const arr = basicByEmp.get(l.employeeId) ?? new Array(12).fill(0);
      arr[mIdx(l.payrollRun.year, l.payrollRun.month)] += Number(c.amount);
      basicByEmp.set(l.employeeId, arr);
    }

    const monthHeads = ['Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar'];
    const out: string[] = [
      `Earned Basic Salary Summary Report for the Financial Year ${acYear} - ${acYear + 1}`,
      `Bonus to be Payable - ${acYear}-${acYear + 1}`,
      ['Sl.No', 'STATUS', 'Employee Code', 'Name of the Employee', 'D.O.J', 'Department', 'Current Month Gross', 'Basic Salary', ...monthHeads, 'Bonus Earned Total Rs', 'Bonus Percentage', 'Net Bonus Payable', 'Account No', 'IFSC CODE', 'Bank Name', 'Remarks', 'D.O.L'].join(','),
    ];
    data.forEach((r, i) => {
      const job = r.employee.jobInfos[0];
      const monthly = basicByEmp.get(r.employeeId) ?? new Array(12).fill(0);
      out.push([
        i + 1,
        r.employee.isActive ? 'ACTIVE' : 'INACTIVE',
        `"${r.employee.oldEmployeeCode ?? r.employee.employeeCode}"`,
        `"${`${r.employee.firstName} ${r.employee.lastName}`.trim()}"`,
        r.doj ? r.doj.toISOString().slice(0, 10).split('-').reverse().join('/') : '',
        `"${job?.department?.name ?? ''}"`,
        Number(r.currentGross),
        Number(r.currentBasic),
        ...monthly.map((v) => Math.round(v * 100) / 100),
        Math.round(Number(r.annualBonusWage ?? monthly.reduce((s, v) => s + v, 0)) * 100) / 100,
        Number(r.bonusPercent ?? 0),
        Math.round(Number(r.bonusAmount ?? 0) * 100) / 100,
        `"${r.employee.bankDetail?.accountNumber ?? ''}"`,
        `"${r.employee.bankDetail?.ifscCode ?? ''}"`,
        `"${r.employee.bankDetail?.bankName ?? ''}"`,
        `"${r.status}"`,
        r.employee.exitInterview?.exitDate ? r.employee.exitInterview.exitDate.toISOString().slice(0, 10).split('-').reverse().join('/') : '',
      ].join(','));
    });
    return new NextResponse(out.join('\n'), {
      headers: { 'Content-Type': 'text/csv', 'Content-Disposition': `attachment; filename="bonus-${acYear}-${acYear + 1}.csv"` },
    });
  }

  return NextResponse.json({ data });
}

export async function POST(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'payroll.bonus.edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const parsed = calculateBonusSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  try {
    const result = await calculateBonusRecords(scope.companyId, parsed.data.acYear);
    return NextResponse.json({
      message: `Calculated ${result.calculated} eligible, ${result.notEligible} not eligible, ${result.skipped} already finalized (skipped)`,
      ...result,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (message.includes('No active BonusRate')) {
      return NextResponse.json({ error: message }, { status: 400 });
    }
    throw err;
  }
}
