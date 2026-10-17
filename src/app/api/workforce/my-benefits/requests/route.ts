/**
 * GET  /api/workforce/my-benefits/requests
 *   The logged-in employee's benefit requests plus the components they may
 *   still ask for: active components of their company set for their current
 *   employee type (JobInfo), minus the ones they are already enrolled in.
 *   A component with a PENDING request is returned with `pending: true` so
 *   the picker can disable it.
 * POST /api/workforce/my-benefits/requests
 *   Body: { benefitRateId, reason }
 *   Raises a PENDING BenefitRequest for HR (Approvals → Benefit Requests).
 *   Refused when already enrolled, when a request for the same component is
 *   still pending, when the component is not for the employee's type, or
 *   while the BENEFIT_REQUEST flow is on Hold.
 *   Self-service: employeeId is resolved from the session, never the client.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { resolveOwnEmployeeId } from '@/lib/reportingManager';
import { flowOnHoldResponse } from '@/lib/approvalFlowAccess';

const bodySchema = z.object({
  benefitRateId: z.number().int().positive(),
  reason: z.string().trim().min(3, 'Reason is too short').max(500, 'Reason is too long'),
});

const requestSelect = {
  id: true,
  reason: true,
  status: true,
  requestedAt: true,
  decidedAt: true,
  decisionRemarks: true,
  benefitRate: {
    select: {
      id: true,
      code: true,
      name: true,
      amount: true,
      calcMode: true,
      costPerUnit: true,
      unitLabel: true,
      employeeType: { select: { name: true } },
    },
  },
} as const;

type RequestRow = {
  id: number;
  reason: string;
  status: string;
  requestedAt: Date;
  decidedAt: Date | null;
  decisionRemarks: string | null;
  benefitRate: {
    id: number;
    code: string;
    name: string;
    amount: unknown;
    calcMode: string;
    costPerUnit: unknown;
    unitLabel: string | null;
    employeeType: { name: string } | null;
  };
};

const shapeRequest = (r: RequestRow) => ({
  id: r.id,
  benefitRateId: r.benefitRate.id,
  code: r.benefitRate.code,
  name: r.benefitRate.name,
  amount: Number(r.benefitRate.amount),
  calcMode: r.benefitRate.calcMode,
  costPerUnit: r.benefitRate.costPerUnit === null ? null : Number(r.benefitRate.costPerUnit),
  unitLabel: r.benefitRate.unitLabel,
  employeeType: r.benefitRate.employeeType?.name ?? null,
  reason: r.reason,
  status: r.status,
  requestedAt: r.requestedAt,
  decidedAt: r.decidedAt,
  decisionRemarks: r.decisionRemarks,
});

async function currentEmployeeTypeId(employeeId: number): Promise<number | null> {
  const job = await prisma.jobInfo.findFirst({
    where: { employeeId, effectiveTo: null },
    orderBy: { id: 'desc' },
    select: { employeeTypeId: true },
  });
  return job?.employeeTypeId ?? null;
}

function resolveCaller(request: NextRequest) {
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) {
    return { error: NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 }) };
  }
  const scope = getCompanyId(request);
  if ('error' in scope) return { error: scope.error };
  return { userId, companyId: scope.companyId };
}

export async function GET(request: NextRequest) {
  const caller = resolveCaller(request);
  if ('error' in caller) return caller.error;

  const ownEmployeeId = await resolveOwnEmployeeId(caller.userId);
  if (!ownEmployeeId) {
    return NextResponse.json({ error: 'This login has no linked employee record' }, { status: 403 });
  }

  const employeeTypeId = await currentEmployeeTypeId(ownEmployeeId);

  const [components, enrolled, requests] = await Promise.all([
    employeeTypeId
      ? prisma.benefitRateByEmployeeType.findMany({
          // Components for the employee's own type, plus those open to every type.
          where: { companyId: caller.companyId, isActive: true, OR: [{ employeeTypeId }, { employeeTypeId: null }] },
          select: {
            id: true,
            code: true,
            name: true,
            amount: true,
            calcMode: true,
            costPerUnit: true,
            unitLabel: true,
            employeeType: { select: { name: true } },
          },
          orderBy: { name: 'asc' },
        })
      : Promise.resolve([]),
    prisma.employeeBenefit.findMany({
      where: { employeeId: ownEmployeeId, isActive: true },
      select: { benefitRateId: true },
    }),
    prisma.benefitRequest.findMany({
      where: { employeeId: ownEmployeeId, companyId: caller.companyId },
      select: requestSelect,
      orderBy: { requestedAt: 'desc' },
    }),
  ]);

  const enrolledIds = new Set(enrolled.map((e) => e.benefitRateId));
  const pendingIds = new Set(requests.filter((r) => r.status === 'PENDING').map((r) => r.benefitRate.id));

  return NextResponse.json({
    hasEmployeeType: employeeTypeId !== null,
    components: components
      .filter((c) => !enrolledIds.has(c.id))
      .map((c) => ({
        id: c.id,
        code: c.code,
        name: c.name,
        amount: Number(c.amount),
        calcMode: c.calcMode,
        costPerUnit: c.costPerUnit === null ? null : Number(c.costPerUnit),
        unitLabel: c.unitLabel,
        employeeType: c.employeeType?.name ?? null,
        pending: pendingIds.has(c.id),
      })),
    requests: requests.map(shapeRequest),
  });
}

export async function POST(request: NextRequest) {
  const caller = resolveCaller(request);
  if ('error' in caller) return caller.error;

  // Masters > Approval Chain: no new requests while this flow is on Hold.
  const flowHold = await flowOnHoldResponse(caller.companyId, 'BENEFIT_REQUEST');
  if (flowHold) return flowHold;

  const ownEmployeeId = await resolveOwnEmployeeId(caller.userId);
  if (!ownEmployeeId) {
    return NextResponse.json({ error: 'This login has no linked employee record' }, { status: 403 });
  }

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }
  const { benefitRateId, reason } = parsed.data;

  const [component, employeeTypeId] = await Promise.all([
    prisma.benefitRateByEmployeeType.findFirst({
      where: { id: benefitRateId, companyId: caller.companyId, isActive: true },
      select: { id: true, name: true, employeeTypeId: true },
    }),
    currentEmployeeTypeId(ownEmployeeId),
  ]);
  if (!component) {
    return NextResponse.json({ error: 'Benefit component not found' }, { status: 404 });
  }
  if (!employeeTypeId) {
    return NextResponse.json({ error: 'Your employee type is not on record — contact HR' }, { status: 422 });
  }
  if (component.employeeTypeId !== null && component.employeeTypeId !== employeeTypeId) {
    return NextResponse.json({ error: `${component.name} is not available for your employee type` }, { status: 422 });
  }

  const [enrolment, pending] = await Promise.all([
    prisma.employeeBenefit.findUnique({
      where: { employeeId_benefitRateId: { employeeId: ownEmployeeId, benefitRateId } },
      select: { isActive: true },
    }),
    prisma.benefitRequest.findFirst({
      where: { employeeId: ownEmployeeId, benefitRateId, status: 'PENDING' },
      select: { id: true },
    }),
  ]);
  if (enrolment?.isActive) {
    return NextResponse.json({ error: `You are already enrolled in ${component.name}` }, { status: 409 });
  }
  if (pending) {
    return NextResponse.json({ error: `Your request for ${component.name} is still pending with HR` }, { status: 409 });
  }

  const created = await prisma.benefitRequest.create({
    data: {
      companyId: caller.companyId,
      employeeId: ownEmployeeId,
      benefitRateId,
      reason,
      status: 'PENDING',
    },
    select: requestSelect,
  });

  return NextResponse.json({ data: shapeRequest(created) }, { status: 201 });
}
