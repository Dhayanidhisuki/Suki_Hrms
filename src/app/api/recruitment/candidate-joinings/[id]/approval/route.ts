/**
 * Joining Approval — POST /api/recruitment/candidate-joinings/:id/approval
 * BRD §8. Approves / rejects / holds a joining.
 *
 * When the Joining Approval Matrix has rules for the candidate's department (or
 * company-wide rules), only the employees named there — or a super admin — may
 * decide; with no rule any approver may, as with the other recruitment chains.
 * The deciding employee is recorded. Approved leaves the joining at
 * "Joining Approved": it becomes "Joined" only when the candidate is converted
 * to an employee (push-to-employee).
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { joiningApprovalSchema } from '@/lib/validations/recruitment';
import { setCandidateStatus } from '@/lib/recruitment/status-transitions';
import { getActor } from '@/lib/recruitment/interview-rules';
import { EVT, fmtDate, sendRecruitmentEmail } from '@/lib/recruitment/mailer';

const ACTIONS = ['Approved', 'Rejected', 'Hold'] as const;
type Action = (typeof ACTIONS)[number];

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const joiningId = parseInt(id);
  const body = await request.json();
  const parsed = joiningApprovalSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }
  const action = parsed.data.action as Action;
  if (!ACTIONS.includes(action)) {
    return NextResponse.json({ error: `Action must be one of ${ACTIONS.join(', ')}.` }, { status: 400 });
  }
  const remarks = parsed.data.remarks?.trim() || null;
  if (action === 'Rejected' && !remarks) {
    return NextResponse.json({ error: 'A reason is required when rejecting a joining.' }, { status: 400 });
  }

  const joining = await prisma.candidateJoining.findUnique({
    where: { id: joiningId },
    include: { candidate: { include: { department: true, designation: true } } },
  });
  if (!joining) return NextResponse.json({ error: 'Joining not found' }, { status: 404 });

  if (joining.candidate.convertedEmployeeId || joining.joiningStatus === 'Joined') {
    return NextResponse.json({ error: 'This candidate has already joined — the joining can no longer be changed.' }, { status: 409 });
  }
  if (joining.approvalStatus === 'Approved' || joining.approvalStatus === 'Rejected') {
    return NextResponse.json({ error: `This joining is already ${joining.approvalStatus.toLowerCase()}.` }, { status: 409 });
  }

  // The mandatory checklist comes first.
  if (action === 'Approved') {
    const pending = await prisma.candidateChecklistItem.findMany({
      where: { candidateId: joining.candidateId, status: 'Not Received', checklistMaster: { mandatory: true } },
      select: { checklistMaster: { select: { itemName: true } } },
    });
    if (pending.length > 0) {
      return NextResponse.json({ error: `Complete the joining checklist first — still not received: ${pending.map((p) => p.checklistMaster.itemName).join(', ')}.` }, { status: 409 });
    }
  }

  const actor = await getActor(request);
  const rules = await prisma.joiningApprovalMatrix.findMany({
    where: {
      isActive: true,
      deletedAt: null,
      OR: [{ departmentId: null }, ...(joining.candidate.departmentId != null ? [{ departmentId: joining.candidate.departmentId }] : [])],
    },
    select: { approverId: true },
  });
  if (rules.length > 0 && !actor.isSuperAdmin && !actor.isRecruitmentAdmin && !rules.some((r) => r.approverId === actor.employeeId)) {
    return NextResponse.json({ error: 'You are not an approver for this joining (Joining Approval Matrix).' }, { status: 403 });
  }

  const record = await prisma.$transaction([
    prisma.candidateJoining.update({
      where: { id: joiningId },
      data: {
        joiningStatus: action === 'Approved' ? 'Joining Approved' : action === 'Rejected' ? 'Rejected' : 'Joining Approval',
        approvalStatus: action === 'Approved' ? 'Approved' : action === 'Rejected' ? 'Rejected' : 'Pending',
        approvedAt: action === 'Approved' ? new Date() : null,
        approverId: actor.employeeId ?? joining.approverId,
        approvalRemarks: remarks,
      },
    }),
    prisma.candidateActivityLog.create({
      data: {
        candidateId: joining.candidateId,
        action: `Joining ${action}`,
        remarks,
        performedById: actor.userId,
      },
    }),
  ]);

  // Approved → JOINING_APPROVED (next step: convert to employee).
  // Rejected / Hold leave the stage alone; the joining row carries the outcome.
  if (action === 'Approved') {
    await setCandidateStatus(joining.candidateId, 'JOINING_APPROVED', {
      action: 'Joining approved',
      remarks,
      performedById: actor.userId,
    });

    // Joining confirmed → welcome / confirmation email to the candidate.
    await sendRecruitmentEmail({
      candidateId: joining.candidateId,
      event: EVT.JOINING_CONFIRMATION,
      vars: { JoiningDate: fmtDate(joining.joiningDate) },
      triggeredBy: 'Auto',
    });
  }

  return NextResponse.json({ message: `Joining ${action}`, joining: record[0] });
}
