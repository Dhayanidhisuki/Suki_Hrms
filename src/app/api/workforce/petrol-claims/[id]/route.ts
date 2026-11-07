/**
 * PUT /api/workforce/petrol-claims/[id]
 *   Body: { action: 'APPROVED' | 'REJECTED', dayIds?: number[], rejectionReason? }
 *   HR decides the selected PENDING days of one claim in a single call —
 *   the multi-select on Workforce → Benefits. `dayIds` omitted or empty
 *   means every day still pending. Approving writes each day's computed
 *   eligibleAmount into approvedAmount (what payroll sums for the PETROL
 *   earning); rejecting needs a reason and zeroes it. The claim's status
 *   and approvedAmount are then re-derived from all of its days.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { checkBenefitsAccess } from '@/lib/benefitRequests';
import { refuseSelfApproval } from '@/lib/selfApproval';
import { deriveClaimStatus, sumApproved } from '@/lib/petrolClaims';
import { serializeClaim, CLAIM_INCLUDE } from '../serialize';

const actionSchema = z.object({
  action: z.enum(['APPROVED', 'REJECTED']),
  dayIds: z.array(z.coerce.number().int().positive()).max(31).optional(),
  rejectionReason: z.string().max(500).optional(),
});

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkBenefitsAccess(request, 'approve');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { id } = await params;

  const parsed = actionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }
  const { action, dayIds, rejectionReason } = parsed.data;
  if (action === 'REJECTED' && !rejectionReason?.trim()) {
    return NextResponse.json({ error: 'A rejection reason is required' }, { status: 400 });
  }

  const claim = await prisma.petrolClaim.findFirst({
    where: { id: parseInt(id), companyId: scope.companyId },
    include: { entries: { select: { id: true, status: true, eligibleAmount: true } } },
  });
  if (!claim) return NextResponse.json({ error: 'Claim not found' }, { status: 404 });
  const selfErr = await refuseSelfApproval(request, claim.employeeId);
  if (selfErr) return selfErr;

  const pending = claim.entries.filter((e) => e.status === 'PENDING');
  if (pending.length === 0) {
    return NextResponse.json({ error: `Every day of this claim is already decided (${claim.status.toLowerCase()})` }, { status: 409 });
  }
  const wanted = dayIds && dayIds.length > 0 ? new Set(dayIds) : null;
  const targets = wanted ? pending.filter((e) => wanted.has(e.id)) : pending;
  if (targets.length === 0) {
    return NextResponse.json({ error: 'None of the selected days is still pending' }, { status: 409 });
  }
  if (wanted && targets.length !== wanted.size) {
    return NextResponse.json({ error: 'Some selected days are not pending days of this claim' }, { status: 400 });
  }

  const actorId = Number(request.headers.get('x-user-id')) || null;
  const now = new Date();

  const updated = await prisma.$transaction(async (tx) => {
    for (const day of targets) {
      await tx.petrolAllowanceEntry.update({
        where: { id: day.id },
        data: {
          status: action,
          approvedAmount: action === 'APPROVED' ? day.eligibleAmount : 0,
          rejectionReason: action === 'REJECTED' ? rejectionReason!.trim() : null,
          managerActionByUserId: actorId,
          managerActionAt: now,
        },
      });
    }
    const days = await tx.petrolAllowanceEntry.findMany({
      where: { claimId: claim.id },
      select: { status: true, approvedAmount: true },
    });
    const status = deriveClaimStatus(days.map((d) => d.status));
    return tx.petrolClaim.update({
      where: { id: claim.id },
      data: {
        status,
        approvedAmount: sumApproved(days.map((d) => ({ status: d.status, approvedAmount: Number(d.approvedAmount) }))),
        // The claim is "decided" once no day is left pending.
        decidedByUserId: status === 'PENDING' ? claim.decidedByUserId : actorId,
        decidedAt: status === 'PENDING' ? claim.decidedAt : now,
      },
      include: CLAIM_INCLUDE,
    });
  });

  return NextResponse.json({ decided: targets.length, claim: serializeClaim(updated) });
}
