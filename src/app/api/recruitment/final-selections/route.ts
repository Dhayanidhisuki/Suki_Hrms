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
import { isInternType, isOnInternTrack } from '@/lib/recruitment/internship-track';
import { prisma } from '@/lib/prisma';
import { finalSelectionSchema } from '@/lib/validations/recruitment';
import { allocateOfferNo } from '@/lib/recruitment/offer-sequence';
import { setCandidateStatus } from '@/lib/recruitment/status-transitions';
import { activeStep, canDecide, latestChain, startChain } from '@/lib/recruitment/approval-chain';
import { getActor } from '@/lib/recruitment/interview-rules';
import { loadFlowsForActor } from '@/lib/recruitment/flow-facts';
import { checkSelectionEligibility } from '@/lib/recruitment/selection-rules';
import { employeeTypeProblem } from '@/lib/recruitment/employee-types';
import { recruitmentRole } from '@/lib/recruitment/access';
import { CAN } from '@/lib/recruitment/access-rules';
import { getCompanyId } from '@/lib/companyScope';

const include = {
  candidate: { select: { id: true, applicationNo: true, firstName: true, lastName: true, department: { select: { id: true, name: true } }, designation: { select: { id: true, name: true } } } },
  reportingManager: { select: { id: true, firstName: true, lastName: true } },
  offerTemplate: { select: { id: true, templateName: true } },
} as const;

export async function GET(request: NextRequest) {
  // Security audit 2026-11-07 (H6): company-scoped.
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { companyId } = scope;
  const { searchParams } = new URL(request.url);
  const candidateId = searchParams.get('candidateId');

  if (searchParams.get('check') === '1') {
    if (!candidateId) return NextResponse.json({ error: 'candidateId is required' }, { status: 400 });
    const candidate = await prisma.candidate.findFirst({
      where: { id: parseInt(candidateId), deletedAt: null, OR: [{ companyId }, { companyId: null }] },
      include: { currentStatus: { select: { statusCode: true, statusName: true } } },
    });
    if (!candidate) return NextResponse.json({ error: 'Candidate not found' }, { status: 404 });
    const check = await checkSelectionEligibility(candidate, searchParams.get('employmentType'));
    // Where the candidate really stands, the same answer Overview gives, so the page offers the right next step.
    const flow = (await loadFlowsForActor(request, [candidate])).get(candidate.id) ?? null;

    // The latest proposal or offer: when it is waiting, the form has nothing to offer, so say who can act on it.
    const latest = await prisma.offerLetter.findFirst({
      where: { candidateId: candidate.id },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true, offerNo: true, status: true, proposedSalary: true, joiningDate: true, employmentType: true, remarks: true, createdById: true,
        unit: { select: { name: true } },
        reportingManager: { select: { firstName: true, lastName: true } },
        createdBy: { select: { email: true } },
      },
    });
    const offer = latest && {
      offerNo: latest.offerNo,
      status: latest.status,
      proposedSalary: latest.proposedSalary,
      joiningDate: latest.joiningDate,
      employmentType: latest.employmentType,
      unit: latest.unit?.name ?? null,
      reportingManager: latest.reportingManager ? `${latest.reportingManager.firstName} ${latest.reportingManager.lastName}`.trim() : null,
      remarks: latest.remarks,
      raisedBy: latest.createdBy?.email ?? null,
    };
    let proposal = null;
    if (latest?.status === 'Draft') {
      const step = activeStep(await latestChain('Selection', latest.id));
      proposal = {
        ...offer,
        approvalId: step?.id ?? null,
        canDecide: step ? canDecide(step, await getActor(request), latest.createdById) : false,
      };
    }

    return NextResponse.json({
      flow,
      offer,
      proposal,
      ok: check.ok,
      problems: check.problems,
      interviewScore: check.interviewScore,
      documents: { ok: check.documents.ok, missing: check.documents.missing, notVerified: check.documents.notVerified, requiredCount: check.documents.required.length },
    });
  }

  // Security audit 2026-11-07 (H6): company-scoped.
  const where: Record<string, unknown> = { status: 'Draft', candidate: { deletedAt: null, OR: [{ companyId }, { companyId: null }] } };
  if (candidateId) where.candidateId = parseInt(candidateId);
  const records = await prisma.offerLetter.findMany({ where, orderBy: { createdAt: 'desc' }, include });
  return NextResponse.json({ data: records });
}

export async function POST(request: NextRequest) {
  // Security audit 2026-11-07 (H6): company-scoped.
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { companyId } = scope;
  const body = await request.json();
  const parsed = finalSelectionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  const candidate = await prisma.candidate.findFirst({
    where: { id: parsed.data.candidateId, deletedAt: null, OR: [{ companyId }, { companyId: null }] },
    include: { department: true, designation: true, currentStatus: { select: { statusCode: true } } },
  });
  if (!candidate) return NextResponse.json({ error: 'Candidate not found' }, { status: 404 });

  const typeProblem = await employeeTypeProblem(parsed.data.employmentType);
  if (typeProblem) return NextResponse.json({ error: typeProblem }, { status: 400 });

  // An intern gets an internship, not an offer — until a completed internship is converted.
  if (isInternType(parsed.data.employmentType) || (await isOnInternTrack(candidate))) {
    return NextResponse.json(
      { error: `${candidate.firstName} ${candidate.lastName} is on the internship track. Create the internship under Recruitment → Internship; to hire them full-time, convert the completed internship first.` },
      { status: 409 },
    );
  }

  if (parsed.data.unitId) {
    const companyId = Number(request.headers.get('x-company-id')) || undefined;
    const unit = await prisma.unit.findFirst({
      where: { id: parsed.data.unitId, isActive: true, deletedAt: null, ...(companyId ? { companyId } : {}) },
      select: { id: true },
    });
    if (!unit) return NextResponse.json({ error: 'Choose an active Unit from the list.' }, { status: 400 });
  }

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
  // An Admin's selection needs no approval: it goes straight to Generate Offer.
  const skipApproval = CAN[await recruitmentRole(request)].skipApprovals;

  const { record, chain } = await prisma.$transaction(async (tx) => {
    const created = await tx.offerLetter.create({
      data: {
        candidateId: parsed.data.candidateId,
        offerNo,
        status: skipApproval ? 'Pending Offer' : 'Draft', // Draft = awaiting approval
        proposedSalary: parsed.data.proposedSalary,
        joiningDate: parsed.data.joiningDate,
        employmentType: parsed.data.employmentType,
        reportingManagerId: parsed.data.reportingManagerId ?? null,
        unitId: parsed.data.unitId ?? null,
        remarks: parsed.data.remarks ?? null,
        createdById: userId,
      },
      include,
    });
    if (skipApproval) return { record: created, chain: { round: 0, steps: 0, fallback: false } };
    const steps = await startChain(tx, 'Selection', created.id, {
      departmentId: candidate.departmentId,
      designationId: candidate.designationId,
      employmentType: parsed.data.employmentType,
      amount: parsed.data.proposedSalary,
    });
    return { record: created, chain: steps };
  });

  await setCandidateStatus(candidate.id, 'FINAL_APPROVAL', {
    action: skipApproval
      ? `Final selection by Admin, no approval needed — ${parsed.data.employmentType}, ${parsed.data.proposedSalary}`
      : `Final selection proposed — ${parsed.data.employmentType}, ${parsed.data.proposedSalary} (${chain.steps} approval level${chain.steps === 1 ? '' : 's'}${chain.fallback ? ', no matrix rule — general approval' : ''})`,
    remarks: parsed.data.remarks ?? null,
    performedById: userId,
  });

  return NextResponse.json(
    { ...record, approval: { steps: chain.steps, usedFallback: chain.fallback, skipped: skipApproval } },
    { status: 201 },
  );
}
