/**
 * GET  /api/workforce/my-benefits/petrol
 *   The logged-in employee's petrol-allowance setup + their own expense
 *   entries. `eligible` is true when the employee is enrolled in a PETROL_KM
 *   benefit for their company — that enrolment is what "maps" the petrol
 *   expense into ESS.
 * POST /api/workforce/my-benefits/petrol
 *   Body: { travelDate, vehicleType: 'BIKE'|'CAR', km }
 *   Creates a PENDING PetrolAllowanceEntry. The rate is taken from the
 *   enrolled benefit's configured per-vehicle rate — the client only sends
 *   the vehicle type and kilometres; eligibleAmount = rate × km is computed
 *   server-side so a forged request can't inflate the payout.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { resolveOwnEmployeeId } from '@/lib/reportingManager';
import { petrolExpenseSubmitSchema } from '@/lib/validations/master';
import { serializeClaim, CLAIM_INCLUDE } from '@/app/api/workforce/petrol-claims/serialize';

async function findPetrolBenefit(employeeId: number, companyId: number) {
  const enrolment = await prisma.employeeBenefit.findFirst({
    where: {
      employeeId,
      isActive: true,
      benefitRate: { companyId, isActive: true, calcMode: 'PETROL_KM' },
    },
    select: {
      benefitRate: {
        select: { id: true, code: true, name: true, bikeRatePerKm: true, carRatePerKm: true },
      },
    },
  });
  return enrolment?.benefitRate ?? null;
}

export async function GET(request: NextRequest) {
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const ownEmployeeId = await resolveOwnEmployeeId(userId);
  if (!ownEmployeeId) {
    return NextResponse.json({ error: 'This login has no linked employee record' }, { status: 403 });
  }

  const [benefit, entries, claims, flow] = await Promise.all([
    findPetrolBenefit(ownEmployeeId, scope.companyId),
    // Older one-day-at-a-time submissions (no claim) — kept visible as history.
    prisma.petrolAllowanceEntry.findMany({
      where: { employeeId: ownEmployeeId, claimId: null },
      orderBy: [{ travelDate: 'desc' }, { id: 'desc' }],
      take: 60,
    }),
    prisma.petrolClaim.findMany({
      where: { employeeId: ownEmployeeId },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 60,
      include: CLAIM_INCLUDE,
    }),
    prisma.approvalFlowSetting.findUnique({
      where: { companyId_module: { companyId: scope.companyId, module: 'PETROL_ALLOWANCE' } },
      select: { status: true },
    }),
  ]);

  return NextResponse.json({
    eligible: benefit !== null,
    // Masters > Approval Chain can put the flow on Hold — the form then says
    // so instead of letting the employee fill it in and fail on submit.
    onHold: flow?.status === 'HOLD',
    claims: claims.map(serializeClaim),
    benefit: benefit
      ? {
          code: benefit.code,
          name: benefit.name,
          bikeRatePerKm: benefit.bikeRatePerKm === null ? null : Number(benefit.bikeRatePerKm),
          carRatePerKm: benefit.carRatePerKm === null ? null : Number(benefit.carRatePerKm),
        }
      : null,
    entries: entries.map((e) => ({
      id: e.id,
      travelDate: e.travelDate,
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

export async function POST(request: NextRequest) {
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const ownEmployeeId = await resolveOwnEmployeeId(userId);
  if (!ownEmployeeId) {
    return NextResponse.json({ error: 'This login has no linked employee record' }, { status: 403 });
  }

  const parsed = petrolExpenseSubmitSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  const benefit = await findPetrolBenefit(ownEmployeeId, scope.companyId);
  if (!benefit) {
    return NextResponse.json(
      { error: 'You are not enrolled in a petrol allowance benefit — contact HR to enrol you before submitting expenses' },
      { status: 403 }
    );
  }

  const { travelDate, vehicleType, km } = parsed.data;
  const rate = vehicleType === 'CAR' ? benefit.carRatePerKm : benefit.bikeRatePerKm;
  if (rate === null) {
    return NextResponse.json(
      { error: `No ${vehicleType === 'CAR' ? 'car' : 'bike'} rate is configured on the ${benefit.name} benefit — contact HR` },
      { status: 422 }
    );
  }

  const rateNum = Number(rate);
  const eligibleAmount = Number((rateNum * km).toFixed(2));
  const travel = new Date(travelDate);

  const entry = await prisma.petrolAllowanceEntry.create({
    data: {
      employeeId: ownEmployeeId,
      month: travel.getUTCMonth() + 1,
      year: travel.getUTCFullYear(),
      travelDate: travel,
      vehicleType,
      km,
      ratePerKm: rateNum,
      eligibleAmount,
      // approvedAmount stays 0 until HR approves — payroll only reads APPROVED
      // rows and sums approvedAmount, so a PENDING entry can never pay out.
      approvedAmount: 0,
      status: 'PENDING',
    },
  });

  return NextResponse.json(
    {
      id: entry.id,
      travelDate: entry.travelDate,
      vehicleType: entry.vehicleType,
      km: Number(entry.km),
      ratePerKm: Number(entry.ratePerKm),
      eligibleAmount: Number(entry.eligibleAmount),
      approvedAmount: Number(entry.approvedAmount),
      status: entry.status,
    },
    { status: 201 }
  );
}
