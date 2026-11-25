/**
 * GET /api/payroll/arrears — list this company's SalaryArrear rows.
 * GET /api/payroll/arrears?format=csv[&year=&month=]
 *   streams the KUN "Arrear Salary Sheet" — one row per employee per arrear
 *   month (Old Gross / Revised Gross / Arr Earning / Arr.PF / Arr.ESI /
 *   Arr Deduction / Arr Net / bank / remark) with a Grand Total row. The
 *   schema stores the arrear at gross/PF/ESI/net grain per month — the
 *   per-head Arr.* columns of the paper sheet have no stored detail, so
 *   the export carries the heads the model actually has.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { empId } from '@/lib/employeeId';

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'payroll.revision.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { searchParams } = new URL(request.url);
  const format = searchParams.get('format');
  const year = parseInt(searchParams.get('year') ?? '', 10);
  const month = parseInt(searchParams.get('month') ?? '', 10);
  const hasPeriod = Number.isInteger(year) && Number.isInteger(month) && month >= 1 && month <= 12;

  const data = await prisma.salaryArrear.findMany({
    where: {
      companyId: scope.companyId,
      // For the payment-month export, only arrears applied in that run's month.
      ...(hasPeriod ? { appliedPayrollRun: { year, month } } : {}),
    },
    include: {
      employee: {
        select: {
          id: true,
          oldEmployeeCode: true,
          employeeCode: true,
          firstName: true,
          lastName: true,
          bankDetail: { select: { bankName: true, accountNumber: true, ifscCode: true } },
          jobInfos: { where: { effectiveTo: null }, take: 1, select: { designation: { select: { name: true } } } },
        },
      },
      salaryRevisionRequest: { select: { id: true, revisionType: true, plannedArrearYear: true, plannedArrearMonth: true } },
      months: { orderBy: [{ year: 'asc' }, { month: 'asc' }] },
    },
    orderBy: { createdAt: 'desc' },
  });

  if (format === 'csv') {
    const lines: string[] = [
      hasPeriod
        ? `Arrear Salary Sheet Report for the month of ${MONTH_SHORT[month - 1]}/${year}`
        : 'Arrear Salary Sheet Report',
      'Sl. No,Emp ID,Employee Name,Designation,Arrear Month,Old Gross,Revised Gross,Arr Earning Total,Arr.PF,Arr.ESI,Arr Deduction Total,Arr Net Amount,Bank A/c No,Bank IFSC,Bank Name,Remark',
    ];
    let sl = 0;
    const tot = { gross: 0, pf: 0, esi: 0, ded: 0, net: 0 };
    for (const a of data) {
      for (const m of a.months) {
        sl += 1;
        const ded = Number(m.pfArrear) + Number(m.esiArrear);
        tot.gross += Number(m.grossDifference);
        tot.pf += Number(m.pfArrear);
        tot.esi += Number(m.esiArrear);
        tot.ded += ded;
        tot.net += Number(m.netArrear);
        lines.push([
          sl,
          `"${empId(a.employee)}"`,
          `"${`${a.employee.firstName} ${a.employee.lastName}`.trim()}"`,
          `"${a.employee.jobInfos[0]?.designation?.name ?? ''}"`,
          `"${MONTH_SHORT[m.month - 1]}/${m.year}"`,
          Number(m.oldGross), Number(m.revisedGross), Number(m.grossDifference),
          Number(m.pfArrear), Number(m.esiArrear), ded, Number(m.netArrear),
          `"${a.employee.bankDetail?.accountNumber ?? ''}"`,
          `"${a.employee.bankDetail?.ifscCode ?? ''}"`,
          `"${a.employee.bankDetail?.bankName ?? ''}"`,
          a.status,
        ].join(','));
      }
    }
    lines.push(['', 'Grand Total', '', '', '', '', '', tot.gross, tot.pf, tot.esi, tot.ded, tot.net, '', '', '', ''].join(','));
    return new NextResponse(lines.join('\n'), {
      headers: { 'Content-Type': 'text/csv', 'Content-Disposition': `attachment; filename="arrear-salary-sheet${hasPeriod ? `-${year}-${String(month).padStart(2, '0')}` : ''}.csv"` },
    });
  }

  return NextResponse.json({ data });
}
