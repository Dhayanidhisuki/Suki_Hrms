/**
 * POST /api/recruitment/offer-letters/[id]/reoffer  { remarks? }
 * Renegotiation after release (docs/RECRUITMENT_AUTO_OPENINGS_PLAN_2026-11-13.md, Chart 2):
 * the applicant negotiated (offer Negotiating — or Rejected / Expired), HR changed
 * the applicant's draft salary, and now a new version of the offer goes out at
 * the draft's annual CTC.
 *
 *   Offer flow (RECRUIT_OFFER on Masters > Approval Chain) Connected → the new
 *   salary is approved again (the Final Selection chain) before it can be generated;
 *   Blocked → no approval, straight to Generate.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { allocateOfferNo } from '@/lib/recruitment/offer-sequence';
import { setCandidateStatus } from '@/lib/recruitment/status-transitions';
import { startChain } from '@/lib/recruitment/approval-chain';
import { requireRecruitment } from '@/lib/recruitment/access';

const bodySchema = z.object({ remarks: z.string().trim().max(500).nullish() });

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const denied = await requireRecruitment(request, 'work', 'Only HR can re-offer.');
  if (denied) return denied;
  const userId = Number(request.headers.get('x-user-id')) || null;
  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });

  const offer = await prisma.offerLetter.findFirst({
    where: { id: Number((await params).id), candidate: { deletedAt: null, OR: [{ companyId: scope.companyId }, { companyId: null }] } },
    include: { candidate: { select: { id: true, departmentId: true, designationId: true, salaryDraft: { select: { annualCtc: true, lockedAt: true } } } } },
  });
  if (!offer) return NextResponse.json({ error: 'Offer not found' }, { status: 404 });
  if (!['Negotiating', 'Rejected', 'Expired'].includes(offer.status)) {
    return NextResponse.json({ error: `Offer ${offer.offerNo} is ${offer.status} — only a Negotiating, Rejected or Expired offer can be re-offered.` }, { status: 409 });
  }
  const draft = offer.candidate.salaryDraft;
  if (!draft) return NextResponse.json({ error: 'This applicant has no draft salary yet — set it on the Salary panel first.' }, { status: 409 });
  if (draft.lockedAt) return NextResponse.json({ error: 'The draft salary is locked.' }, { status: 409 });

  const setting = await prisma.approvalFlowSetting.findUnique({
    where: { companyId_module: { companyId: scope.companyId, module: 'RECRUIT_OFFER' } },
    select: { status: true },
  });
  const needsApproval = setting?.status !== 'HOLD';
  const annualCtc = Number(draft.annualCtc);
  const offerNo = await allocateOfferNo();
  const version = offer.version + 1;

  const steps = await prisma.$transaction(async (tx) => {
    await tx.offerLetter.update({
      where: { id: offer.id },
      data: {
        offerNo,
        version,
        status: needsApproval ? 'Draft' : 'Pending Offer',
        proposedSalary: annualCtc,
        ctc: annualCtc,
        remarks: parsed.data.remarks ?? offer.remarks,
        validUntil: null,
        sentAt: null,
        acceptedAt: null,
        expiredAt: null,
      },
    });
    if (!needsApproval) return null;
    return startChain(tx, 'Selection', offer.id, {
      departmentId: offer.candidate.departmentId,
      designationId: offer.candidate.designationId,
      employmentType: offer.employmentType,
      amount: annualCtc,
    });
  });

  await setCandidateStatus(offer.candidate.id, 'FINAL_APPROVAL', {
    action: needsApproval
      ? `Re-offer v${version} (${offerNo}) at ₹${annualCtc.toLocaleString('en-IN')} a year — sent for approval`
      : `Re-offer v${version} (${offerNo}) at ₹${annualCtc.toLocaleString('en-IN')} a year — no approval needed, ready to generate`,
    remarks: parsed.data.remarks ?? null,
    performedById: userId,
  });

  return NextResponse.json({ id: offer.id, offerNo, version, status: needsApproval ? 'Draft' : 'Pending Offer', approvalSteps: steps?.steps ?? 0 });
}
