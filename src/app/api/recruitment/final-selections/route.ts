/**
 * Final Selection API — propose salary/joining/employment type (BRD §4.13).
 * The proposal is a Draft OfferLetter. It can be raised only for a candidate
 * who has passed every mandatory interview level and whose mandatory documents
 * are verified, and it is approved through the Recruitment Approval Matrix
 * (process "Selection") — level by level, never auto-approved. When the last
 * level approves it becomes "Pending Offer" (decide route).
 *
 * GET  /api/recruitment/final-selections?candidateId=            — open proposals
 * GET  /api/recruitment/final-selections?check=1&candidateId=    — eligibility + the figures the form shows
 * POST /api/recruitment/final-selections                         — create proposal + approval chain
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { finalSelectionSchema } from '@/lib/validations/recruitment';
import { allocateOfferNo } from '@/lib/recruitment/offer-sequence';
import { setCandidateStatus } from '@/lib/recruitment/status-transitions';
import { startChain } from '@/lib/recruitment/approval-chain';
import { checkSelectionEligibility } from '@/lib/recruitment/selection-rules';

const include = {
  candidate: { select: { id: true, applicationNo: true, firstName: true, lastName: true, department: { select: { id: true, name: true } }, designation: { select: { id: true, name: true } } } },
  reportingManager: { select: { id: true, firstName: true, lastName: true } },
  offerTemplate: { select: { id: true, templateName: true } },
} as const;

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const candidateId = searchParams.get('candidateId');

  if (searchParams.get('check') === '1') {
    if (!candidateId) return NextResponse.json({ error: 'candidateId is required' }, { status: 400 });
    const candidate = await prisma.candidate.findFirst({
      where: { id: parseInt(candidateId), deletedAt: null },
      include: { currentStatus: { select: { statusCode: true } } },
    });
    if (!candidate) return NextResponse.json({ error: 'Candidate not found' }, { status: 404 });
    const check = await checkSelectionEligibility(candidate, searchParams.get('employmentType'));
    return NextResponse.json({
      ok: check.ok,
      problems: check.problems,
      interviewScore: check.interviewScore,
      documents: { ok: check.documents.ok, missing: check.documents.missing, notVerified: check.documents.notVerified, requiredCount: check.documents.required.length },
    });
  }

  const where: Record<string, unknown> = { status: 'Draft' };
  if (candidateId) where.candidateId = parseInt(candidateId);
  const records = await prisma.offerLetter.findMany({ where, orderBy: { createdAt: 'desc' }, include });
  return NextResponse.json({ data: records });
}

export async function POST(request: NextRequest) {
  const body = await request.json();
  const parsed = finalSelectionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  const candidate = await prisma.candidate.findFirst({
    where: { id: parsed.data.candidateId, deletedAt: null },
    include: { department: true, designation: true, currentStatus: { select: { statusCode: true } } },
  });
  if (!candidate) return NextResponse.json({ error: 'Candidate not found' }, { status: 404 });

  // One open proposal per candidate — a second "Propose" while one is still
  // Draft / Pending Offer would leave two live offers.
  const open = await prisma.offerLetter.findFirst({
    where: { candidateId: candidate.id, status: { in: ['Draft', 'Pending Offer', 'Generated', 'Sent'] } },
    orderBy: { createdAt: 'desc' },
  });
  if (open) {
    return NextResponse.json(
      { error: `${candidate.firstName} ${candidate.lastName} already has an open proposal/offer (${open.offerNo}, ${open.status}).` },
      { status: 409 },
    );
  }

  // Interviews passed + documents verified before anything is proposed.
  const check = await checkSelectionEligibility(candidate, parsed.data.employmentType);
  if (!check.ok) {
    return NextResponse.json({ error: check.problems.join(' '), problems: check.problems }, { status: 409 });
  }

  const userId = Number(request.headers.get('x-user-id')) || null;
  const offerNo = await allocateOfferNo();

  const { record, chain } = await prisma.$transaction(async (tx) => {
    const created = await tx.offerLetter.create({
      data: {
        candidateId: parsed.data.candidateId,
        offerNo,
        status: 'Draft', // awaiting approval
        proposedSalary: parsed.data.proposedSalary,
        joiningDate: parsed.data.joiningDate,
        employmentType: parsed.data.employmentType,
        reportingManagerId: parsed.data.reportingManagerId ?? null,
        locationId: parsed.data.locationId ?? null,
        remarks: parsed.data.remarks ?? null,
        createdById: userId,
      },
      include,
    });
    const steps = await startChain(tx, 'Selection', created.id, {
      departmentId: candidate.departmentId,
      designationId: candidate.designationId,
      employmentType: parsed.data.employmentType,
      amount: parsed.data.proposedSalary,
    });
    return { record: created, chain: steps };
  });

  await setCandidateStatus(candidate.id, 'FINAL_APPROVAL', {
    action: `Final selection proposed — ${parsed.data.employmentType}, ${parsed.data.proposedSalary} (${chain.steps} approval level${chain.steps === 1 ? '' : 's'}${chain.fallback ? ', no matrix rule — general approval' : ''})`,
    remarks: parsed.data.remarks ?? null,
    performedById: userId,
  });

  return NextResponse.json(
    { ...record, approval: { steps: chain.steps, usedFallback: chain.fallback } },
    { status: 201 },
  );
}
