/**
 * Offer Letter [id] — GET, PATCH (status update), DELETE.
 * BRD §5.15. Status flow: Draft (proposal) → Pending Offer (selection
 * approved) → Generated → Sent → Accepted / Rejected / Expired.
 *
 * Candidate stage per transition:
 *   Draft → Pending Offer   stays FINAL_APPROVAL (logged as approval)
 *   Draft → Rejected        back to DOCUMENTS_VERIFIED (selection declined)
 *   → Sent                  OFFER_SENT
 *   → Accepted              OFFER_ACCEPTED
 *   → Rejected / Expired    OFFER_REJECTED (candidate declined / lapsed)
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { offerLetterStatusSchema } from '@/lib/validations/recruitment';
import { setCandidateStatus } from '@/lib/recruitment/status-transitions';
import { EVT, fmtDate, sendRecruitmentEmail, userEmail } from '@/lib/recruitment/mailer';
import { transitionError } from '@/lib/recruitment/status-flow';

/** Midnight UTC of today's local calendar date (dates are stored as UTC midnight). */
const dayStartUtc = () => {
  const n = new Date();
  return new Date(Date.UTC(n.getFullYear(), n.getMonth(), n.getDate()));
};

const include = {
  candidate: { select: { id: true, applicationNo: true, firstName: true, lastName: true, email: true, mobile: true, department: { select: { name: true } }, designation: { select: { name: true } } } },
  offerTemplate: { select: { id: true, templateName: true, templateCode: true } },
  reportingManager: { select: { id: true, firstName: true, lastName: true } },
} as const;

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const record = await prisma.offerLetter.findUnique({ where: { id: parseInt(id) }, include });
  if (!record) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json(record);
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await request.json();
  const parsed = offerLetterStatusSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  const existing = await prisma.offerLetter.findUnique({ where: { id: parseInt(id) }, include: { candidate: true } });
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  // A proposal is approved / rejected only through its approval chain, and an
  // offer is sent only through the send action (which emails the letter).
  if (existing.status === 'Draft' && (parsed.data.status === 'Pending Offer' || parsed.data.status === 'Rejected')) {
    return NextResponse.json({ error: 'A final selection proposal is approved or rejected from Approvals → Final Selection, level by level.' }, { status: 409 });
  }
  if (parsed.data.status === 'Sent') {
    return NextResponse.json({ error: 'Use "Send" on the offer — it emails the letter to the candidate.' }, { status: 409 });
  }
  const moveError = transitionError('offer', existing.status, parsed.data.status);
  if (moveError) return NextResponse.json({ error: moveError }, { status: 409 });
  // A lapsed offer cannot be accepted — it has to be revised and re-sent.
  if (parsed.data.status === 'Accepted' && existing.validUntil && existing.validUntil.getTime() < dayStartUtc().getTime()) {
    return NextResponse.json({ error: `Offer ${existing.offerNo} lapsed on ${fmtDate(existing.validUntil)} and can no longer be accepted — revise and re-send it.` }, { status: 409 });
  }

  if (parsed.data.status === 'Accepted' && existing.candidate?.jobPostingId) {
    const posting = await prisma.jobPosting.findUnique({ where: { id: existing.candidate.jobPostingId }, select: { vacancies: true, jobCode: true } });
    const taken = await prisma.candidate.count({
      where: {
        jobPostingId: existing.candidate.jobPostingId,
        id: { not: existing.candidate.id },
        deletedAt: null,
        OR: [{ convertedEmployeeId: { not: null } }, { offerLetters: { some: { status: { in: ['Accepted', 'Closed'] } } } }],
      },
    });
    if (posting && taken >= posting.vacancies) {
      return NextResponse.json(
        { error: `Opening ${posting.jobCode ?? ''} is for ${posting.vacancies} and ${taken} ${taken === 1 ? 'is' : 'are'} already selected. Raise the opening's count (or the sub-department headcount) first.` },
        { status: 409 }
      );
    }
  }

  const updateData: Record<string, unknown> = { status: parsed.data.status };
  if (parsed.data.status === 'Accepted') updateData.acceptedAt = new Date();
  if (parsed.data.status === 'Expired') updateData.expiredAt = new Date();
  if (parsed.data.remarks) updateData.remarks = parsed.data.remarks;

  const record = await prisma.offerLetter.update({
    where: { id: parseInt(id) },
    data: updateData,
    include,
  });

  // Candidate stage per transition
  if (existing.candidate) {
    const cid = existing.candidate.id;
    const next = parsed.data.status;
    const wasProposal = existing.status === 'Draft';
    if (wasProposal && next === 'Pending Offer') {
      await prisma.candidateActivityLog.create({
        data: { candidateId: cid, action: `Final selection approved — ${existing.offerNo}`, remarks: parsed.data.remarks ?? null },
      });
    } else if (wasProposal && next === 'Rejected') {
      await setCandidateStatus(cid, 'DOCUMENTS_VERIFIED', {
        action: `Final selection rejected — ${existing.offerNo}`,
        remarks: parsed.data.remarks ?? null,
      });
    } else {
      const statusMap: Record<string, string> = {
        'Sent': 'OFFER_SENT',
        'Accepted': 'OFFER_ACCEPTED',
        'Rejected': 'OFFER_REJECTED',
        'Expired': 'OFFER_REJECTED',
      };
      const code = statusMap[next];
      if (code) {
        await setCandidateStatus(cid, code, {
          action: `Offer ${next} — ${existing.offerNo}`,
          remarks: parsed.data.remarks ?? null,
        });
      }
    }
  }

  // Candidate accepted → tell whoever raised the proposal.
  if (parsed.data.status === 'Accepted' && existing.candidate) {
    const to = await userEmail(existing.createdById);
    if (to) {
      await sendRecruitmentEmail({
        candidateId: existing.candidate.id,
        event: EVT.OFFER_ACCEPTANCE,
        to,
        vars: { OfferNo: existing.offerNo, JoiningDate: fmtDate(existing.joiningDate) },
        triggeredBy: 'Auto',
      });
    }
  }

  return NextResponse.json(record);
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const offerId = parseInt(id);
  const offer = await prisma.offerLetter.findUnique({
    where: { id: offerId },
    include: { _count: { select: { appointmentOrders: true, candidateJoinings: true } } },
  });
  if (!offer) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  // Only a proposal that never became an offer can be deleted; anything issued stays on record.
  if (offer.status !== 'Draft') {
    return NextResponse.json({ error: `A ${offer.status} offer cannot be deleted — close it instead.` }, { status: 409 });
  }
  if (offer._count.appointmentOrders > 0 || offer._count.candidateJoinings > 0) {
    return NextResponse.json({ error: 'This offer is linked to an appointment order or joining record, so it cannot be deleted.' }, { status: 409 });
  }

  await prisma.$transaction([
    prisma.recruitmentApproval.deleteMany({ where: { entityType: 'Selection', entityId: offerId } }),
    prisma.offerLetter.delete({ where: { id: offerId } }),
  ]);
  // The withdrawn proposal sends the candidate back to where they could be proposed again.
  const candidate = await prisma.candidate.findUnique({ where: { id: offer.candidateId }, select: { currentStatus: { select: { statusCode: true } } } });
  if (candidate?.currentStatus?.statusCode === 'FINAL_APPROVAL') {
    await setCandidateStatus(offer.candidateId, 'DOCUMENTS_VERIFIED', { action: `Final selection withdrawn — ${offer.offerNo}` });
  }
  return NextResponse.json({ message: 'Deleted' }, { status: 200 });
}
