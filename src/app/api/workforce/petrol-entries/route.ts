/**
 * GET /api/workforce/petrol-entries?status=PENDING&year=&month=
 *   HR-side list of all company petrol-expense entries, newest first, for the
 *   approval queue on the Workforce → Benefits page. Approved entries feed
 *   payroll via PetrolAllowanceEntry.approvedAmount (PETROL earning).
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { checkBenefitsAccess } from '@/lib/benefitRequests';

export async function GET(request: NextRequest) {
  const permErr = await checkBenefitsAccess(request, 'view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { searchParams } = new URL(request.url);
  const status = searchParams.get('status');
  const year = searchParams.get('year');
  const month = searchParams.get('month');

  const entries = await prisma.petrolAllowanceEntry.findMany({
    where: {
      employee: { companyId: scope.companyId },
      // Days that belong to a multi-day claim are decided on the claim
      // (/api/workforce/petrol-claims) — listing them here too would offer
      // the same day for approval in two places.
      claimId: null,
      ...(status && ['PENDING', 'APPROVED', 'REJECTED'].includes(status) ? { status } : {}),
      ...(year ? { year: Number(year) } : {}),
      ...(month ? { month: Number(month) } : {}),
    },
    orderBy: [{ travelDate: 'desc' }, { id: 'desc' }],
    take: 300,
    include: {
      employee: { select: { id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true } },
    },
  });

  return NextResponse.json({
    data: entries.map((e) => ({
      id: e.id,
      employeeId: e.employeeId,
      employeeCode: e.employee.employeeCode,
      oldEmployeeCode: e.employee.oldEmployeeCode,
      employeeName: `${e.employee.firstName} ${e.employee.lastName}`.trim(),
      travelDate: e.travelDate,
      month: e.month,
      year: e.year,
      vehicleType: e.vehicleType,
      km: Number(e.km),
      ratePerKm: Number(e.ratePerKm),
      eligibleAmount: Number(e.eligibleAmount),
      approvedAmount: Number(e.approvedAmount),
      status: e.status,
      rejectionReason: e.rejectionReason,
    })),
  });
}
