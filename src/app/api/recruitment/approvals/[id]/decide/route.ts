/**
 * POST /api/recruitment/approvals/:id/decide  { decision: 'Approved' | 'Rejected', remarks }
 *
 * Decides one step of a recruitment approval chain and, when the chain
 * finishes, applies the outcome:
 *   Requisition        Approved → status Approved (HR can create the Job Opening)
 *                      Rejected → status Rejected + reason (requester can modify and resubmit)
 *   InterviewOverride  Approved → the interviewer's recommendation takes effect
 *                      Rejected → the calculated result stands
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { approvalDecisionSchema } from '@/lib/validations/recruitment';
import { ApprovalError, activeStep, decideStep, latestChain } from '@/lib/recruitment/approval-chain';
import { getActor } from '@/lib/recruitment/interview-rules';
import { setCandidateStatus } from '@/lib/recruitment/status-transitions';
import { EVT, sendRecruitmentEmail, userEmail } from '@/lib/recruitment/mailer';
import { notifyRequisitionAwaiting, notifyRequisitionDecided } from '@/lib/recruitment/approval-notify';
import { applyOutcome, computePassTarget, notifyOutcome, resultForRecommendation, type FinalResult } from '@/lib/recruitment/evaluation-outcome';
import { recruitmentRole } from '@/lib/recruitment/access';
import { CAN } from '@/lib/recruitment/access-rules';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const approvalId = parseInt(id);
  const parsed = approvalDecisionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }
  const { decision, remarks } = parsed.data;
  const actor = await getActor(request);

  const step = await prisma.recruitmentApproval.findUnique({ where: { id: approvalId } });
  if (!step) return NextResponse.json({ error: 'Approval step not found' }, { status: 404 });

  // A view-only role decides only a step that names them personally, not one open to the general pool.
  const named = step.approverType === 'Employee' && step.approverId !== null && step.approverId === actor.employeeId;
  if (!named && !CAN[await recruitmentRole(request)].work) {
    return NextResponse.json({ error: 'Your role can view Recruitment but not approve this step.' }, { status: 403 });
  }

  // Who asked? (they may not approve their own request)
  let requesterUserId: number | null = null;
  let override: Awaited<ReturnType<typeof loadOverride>> = null;
  if (step.entityType === 'Requisition') {
    const r = await prisma.manpowerRequisition.findUnique({ where: { id: step.entityId }, select: { raisedByUserId: true, status: true } });
    if (!r) return NextResponse.json({ error: 'Requisition not found' }, { status: 404 });
    if (r.status !== 'Pending Approval') return NextResponse.json({ error: `The requisition is ${r.status.toLowerCase()}, not awaiting approval.` }, { status: 409 });
    requesterUserId = r.raisedByUserId;
  } else if (step.entityType === 'Selection') {
    const o = await prisma.offerLetter.findUnique({ where: { id: step.entityId }, select: { createdById: true, status: true } });
    if (!o) return NextResponse.json({ error: 'Selection proposal not found' }, { status: 404 });
    if (o.status !== 'Draft') return NextResponse.json({ error: `The proposal is ${o.status.toLowerCase()}, not awaiting approval.` }, { status: 409 });
    requesterUserId = o.createdById;
  } else if (step.entityType === 'InterviewOverride') {
    override = await loadOverride(step.entityId);
    if (!override) return NextResponse.json({ error: 'Interview result not found' }, { status: 404 });
    if (override.overrideStatus !== 'Pending') return NextResponse.json({ error: 'This override has already been decided.' }, { status: 409 });
    requesterUserId = override.overrideRequestedByUserId;
  }

  // For an approved override, work out where the candidate goes before the transaction.
  const recommendation = override?.recommendation ?? '';
  const approvedResult: FinalResult | null = override ? resultForRecommendation(recommendation) : null;
  const computedResult = (override?.computedResult as 'Pass' | 'Fail' | null) ?? 'Fail';
  const effective: FinalResult = override ? (decision === 'Approved' ? approvedResult! : computedResult) : 'Pass';
  const passTarget = override && effective === 'Pass'
    ? await computePassTarget(override.schedule.candidate, override.schedule.interviewLevelId, decision === 'Approved' ? recommendation : 'Select')
    : 'DOCUMENT_VERIFICATION';

  const sel: { value: { candidateId: number; approved: boolean } | null } = { value: null };
  try {
    const outcome = await prisma.$transaction(async (tx) => {
      const res = await decideStep(tx, approvalId, decision, actor, remarks ?? null, requesterUserId);

      if (res.state !== 'InProgress') {
        if (step.entityType === 'Requisition') {
          await tx.manpowerRequisition.update({
            where: { id: step.entityId },
            data: res.state === 'Approved'
              ? { status: 'Approved', decidedAt: new Date(), rejectionReason: null }
              : { status: 'Rejected', decidedAt: new Date(), rejectionReason: remarks?.trim() ?? null },
          });
        } else if (step.entityType === 'Selection') {
          const offer = await tx.offerLetter.update({
            where: { id: step.entityId },
            data: res.state === 'Approved'
              ? { status: 'Pending Offer' }
              : { status: 'Rejected', remarks: remarks?.trim() ?? null },
            select: { candidateId: true, offerNo: true },
          });
          if (res.state === 'Approved') {
            await tx.candidateActivityLog.create({
              data: { candidateId: offer.candidateId, action: `Final selection approved — ${offer.offerNo}`, remarks: null, performedById: actor.userId },
            });
          } else {
            // Rejected: back to Documents Verified so a revised proposal can be raised.
            await setCandidateStatus(offer.candidateId, 'DOCUMENTS_VERIFIED', {
              action: `Final selection rejected — ${offer.offerNo}`,
              remarks: remarks?.trim() ?? null,
              performedById: actor.userId,
            }, tx);
          }
          sel.value = { candidateId: offer.candidateId, approved: res.state === 'Approved' };
        } else if (override) {
          const approved = res.state === 'Approved';
          await tx.interviewEvaluationSummary.update({
            where: { id: override.id },
            data: { overrideStatus: approved ? 'Approved' : 'Rejected', result: effective },
          });
          const levelName = override.schedule.interviewLevel.levelName;
          await applyOutcome(tx, {
            candidateId: override.schedule.candidateId,
            result: effective,
            passTarget,
            levelName,
            scoreNote: `Score ${Number(override.weightedScore).toFixed(1)}% · override ${approved ? 'approved' : 'rejected'}${approved ? ` (${recommendation})` : ' — calculated result stands'}`,
            actorUserId: actor.userId,
          });
        }
      }
      return res;
    });

    // Requisition: hand over to the next level's approver, or tell the requester how it ended.
    if (step.entityType === 'Requisition') {
      if (outcome.state === 'InProgress') {
        const chain = await latestChain('Requisition', step.entityId);
        const next = activeStep(chain);
        if (next) await notifyRequisitionAwaiting(step.entityId, next, chain.length);
      } else {
        await notifyRequisitionDecided(step.entityId, outcome.state, remarks ?? null);
      }
    }

    if (override && outcome.state !== 'InProgress') await notifyOutcome(override.schedule.candidateId, effective, passTarget);

    // Selection approved → tell the recruiter (whoever raised the proposal) that the offer can be generated.
    if (sel.value?.approved) {
      const offer = await prisma.offerLetter.findUnique({ where: { id: step.entityId }, select: { createdById: true, offerNo: true } });
      const to = await userEmail(offer?.createdById);
      if (to) await sendRecruitmentEmail({ candidateId: sel.value.candidateId, event: EVT.FINAL_SELECTION, to, vars: { OfferNo: offer?.offerNo ?? '' }, triggeredBy: 'Auto', createdById: actor.userId });
    }
    return NextResponse.json({ state: outcome.state });
  } catch (e) {
    if (e instanceof ApprovalError) return NextResponse.json({ error: e.message }, { status: e.status });
    throw e;
  }
}

function loadOverride(summaryId: number) {
  return prisma.interviewEvaluationSummary.findUnique({
    where: { id: summaryId },
    include: {
      schedule: {
        include: {
          candidate: { select: { id: true, departmentId: true, designationId: true, createdAt: true } },
          interviewLevel: { select: { levelName: true } },
        },
      },
    },
  });
}
