/**
 * Candidate Joining API — create joining record + initialize checklist from
 * Checklist Master (BRD §5.16, §7.1).
 *
 * GET  /api/recruitment/candidate-joinings?candidateId=
 * POST /api/recruitment/candidate-joinings
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { candidateJoiningCreateSchema } from '@/lib/validations/recruitment';
import { setCandidateStatus } from '@/lib/recruitment/status-transitions';
import { documentGate, gateMessage } from '@/lib/recruitment/document-rules';
import { refreshJoiningStage } from '@/lib/recruitment/joining-rules';
import { getCompanyId } from '@/lib/companyScope';

const include = {
  candidate: { select: { id: true, applicationNo: true, firstName: true, lastName: true, convertedEmployeeId: true, department: { select: { name: true } }, designation: { select: { name: true } } } },
  offerLetter: { select: { id: true, offerNo: true } },
  approver: { select: { id: true, firstName: true, lastName: true } },
} as const;

export async function GET(request: NextRequest) {
  // Security audit 2026-11-07 (H6): company-scoped.
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { companyId } = scope;
  const { searchParams } = new URL(request.url);
  const candidateId = searchParams.get('candidateId');
  const where: Record<string, unknown> = { candidate: { deletedAt: null, OR: [{ companyId }, { companyId: null }] } };
  if (candidateId) where.candidateId = parseInt(candidateId);
  const records = await prisma.candidateJoining.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    include,
  });
  return NextResponse.json({ data: records });
}

export async function POST(request: NextRequest) {
  // Security audit 2026-11-07 (H6): company-scoped.
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { companyId } = scope;
  const body = await request.json();
  const parsed = candidateJoiningCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  const candidate = await prisma.candidate.findFirst({
    where: { id: parsed.data.candidateId, deletedAt: null, OR: [{ companyId }, { companyId: null }] },
  });
  if (!candidate) return NextResponse.json({ error: 'Candidate not found' }, { status: 404 });

  // One joining record per candidate (CandidateJoining.candidateId is unique).
  const already = await prisma.candidateJoining.findUnique({ where: { candidateId: candidate.id }, select: { id: true } });
  if (already) {
    return NextResponse.json({ error: 'Joining has already been initiated for this candidate.' }, { status: 409 });
  }

  // Joining follows an accepted offer; the joining record carries that offer so the
  // employee handoff (manager, location, employment type, CTC) can read it.
  const offers = await prisma.offerLetter.findMany({ where: { candidateId: candidate.id }, orderBy: { createdAt: 'desc' } });
  const isAccepted = (o: { status: string; acceptedAt: Date | null }) => o.status === 'Accepted' || (o.status === 'Closed' && o.acceptedAt != null);
  const offer = parsed.data.offerLetterId ? offers.find((o) => o.id === parsed.data.offerLetterId) : offers.find(isAccepted);
  if (parsed.data.offerLetterId && !offer) {
    return NextResponse.json({ error: 'That offer letter does not belong to this candidate.' }, { status: 409 });
  }
  if (!offer || !isAccepted(offer)) {
    return NextResponse.json(
      { error: offer ? `Offer ${offer.offerNo} is ${offer.status} — the candidate must accept the offer before joining is initiated.` : 'No accepted offer on file — joining can start only after the candidate accepts an offer.' },
      { status: 409 },
    );
  }

  // The joining letter (appointment order) is a required step: issued and accepted first.
  const appointments = await prisma.appointmentOrder.findMany({
    where: { candidateId: candidate.id, status: { in: ['Draft', 'Generated', 'Sent', 'Accepted'] } },
    select: { apptNo: true, status: true },
  });
  if (!appointments.some((a) => a.status === 'Accepted')) {
    return NextResponse.json({
      error: appointments.length > 0
        ? `Joining letter ${appointments[0].apptNo} is ${appointments[0].status} — it must be accepted before joining starts.`
        : 'Issue the joining letter and record its acceptance before joining starts.',
    }, { status: 409 });
  }

  const docProblem = gateMessage(await documentGate(candidate, offer.employmentType, 'BEFORE_JOINING'));
  if (docProblem) return NextResponse.json({ error: docProblem }, { status: 409 });

  // Get active checklist items from Checklist Master (BRD §7.1)
  const checklistMaster = await prisma.checklistMaster.findMany({
    where: { isActive: true, deletedAt: null },
    orderBy: { id: 'asc' },
  });
  const planned = parsed.data.joiningDate ?? offer.joiningDate ?? null;

  const record = await prisma.$transaction(async (tx) => {
    const joining = await tx.candidateJoining.create({
      data: {
        candidateId: parsed.data.candidateId,
        offerLetterId: offer.id,
        joiningDate: planned,
        actualJoiningDate: parsed.data.actualJoiningDate ?? null,
        joiningStatus: 'Joining Pending',
        remarks: parsed.data.remarks ?? null,
      },
      include,
    });

    // Initialize checklist items from master (BRD §7.1) — only the ones this candidate does not have yet.
    const have = new Set((await tx.candidateChecklistItem.findMany({ where: { candidateId: candidate.id }, select: { checklistMasterId: true } })).map((c) => c.checklistMasterId));
    const missing = checklistMaster.filter((cm) => !have.has(cm.id));
    if (missing.length > 0) {
      await tx.candidateChecklistItem.createMany({
        data: missing.map((cm) => ({
          candidateId: parsed.data.candidateId,
          checklistMasterId: cm.id,
          status: 'Not Received',
        })),
      });
    }

    // Candidate stage → JOINING_PENDING, logged from → to like every other transition.
    await setCandidateStatus(candidate.id, 'JOINING_PENDING', {
      action: `Joining initiated — planned ${planned ? new Date(planned).toLocaleDateString('en-IN') : 'TBD'}`,
      performedById: Number(request.headers.get('x-user-id')) || null,
    }, tx);

    return joining;
  });

  // With nothing mandatory on the checklist it goes straight to approval.
  await refreshJoiningStage(candidate.id);

  return NextResponse.json(record, { status: 201 });
}
