/**
 * GET /api/workforce/petrol-claims?status=PENDING
 *   HR-side list of the company's multi-day petrol claims, newest first,
 *   each with its travel days, for the approval queue on Workforce →
 *   Benefits. Day decisions go through PUT /api/workforce/petrol-claims/[id].
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { checkBenefitsAccess } from '@/lib/benefitRequests';
import { PETROL_CLAIM_STATUSES, type PetrolClaimStatus } from '@/lib/petrolClaims';
import { serializeClaim, CLAIM_INCLUDE } from './serialize';

export async function GET(request: NextRequest) {
  const permErr = await checkBenefitsAccess(request, 'view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const status = new URL(request.url).searchParams.get('status');
  const claims = await prisma.petrolClaim.findMany({
    where: {
      companyId: scope.companyId,
      ...(status && PETROL_CLAIM_STATUSES.includes(status as PetrolClaimStatus) ? { status } : {}),
    },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: 300,
    include: CLAIM_INCLUDE,
  });

  return NextResponse.json({ data: claims.map(serializeClaim) });
}
