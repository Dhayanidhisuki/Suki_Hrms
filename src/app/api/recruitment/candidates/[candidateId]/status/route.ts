/**
 * Candidate status update — POST /api/recruitment/candidates/:id/status
 * Updates currentStatusId and logs an activity entry (BRD §5.2).
 * Auto-triggers rejection email when status → REJECTED (BRD §10.4).
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { candidateStatusUpdateSchema } from '@/lib/validations/recruitment';
import { triggerRejectionEmail } from '@/lib/recruitment/email-automation';
import { EVT, sendRecruitmentEmail } from '@/lib/recruitment/mailer';
import { SYSTEM_STAGES } from '@/lib/recruitment/status-flow';

export async function POST(request: NextRequest, { params }: { params: Promise<{ candidateId: string }> }) {
  const { candidateId: candidateIdParam } = await params;
  const body = await request.json();
  const parsed = candidateStatusUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  const candidateId = parseInt(candidateIdParam);
  const candidate = await prisma.candidate.findFirst({
    where: { id: candidateId, deletedAt: null },
    include: { department: true, designation: true },
  });
  if (!candidate) return NextResponse.json({ error: 'Candidate not found' }, { status: 404 });

  const newStatus = await prisma.recruitmentStatus.findUnique({ where: { id: parsed.data.statusId } });
  if (!newStatus) return NextResponse.json({ error: 'Status not found' }, { status: 404 });

  // Selection, offer, appointment and joining stages move only through their own actions
  // (approval chain, offer/appointment/joining routes) — a hand-picked jump would skip their checks.
  if (candidate.convertedEmployeeId) {
    return NextResponse.json({ error: 'This candidate has already been converted to an employee — their recruitment status is closed.' }, { status: 409 });
  }
  if (SYSTEM_STAGES.includes(newStatus.statusCode)) {
    return NextResponse.json({ error: `"${newStatus.statusName}" is set automatically by the ${newStatus.stageCategory.toLowerCase()} workflow and cannot be chosen by hand.` }, { status: 409 });
  }

  const fromStatus = candidate.currentStatusId
    ? (await prisma.recruitmentStatus.findUnique({ where: { id: candidate.currentStatusId } }))?.statusCode ?? null
    : null;

  await prisma.$transaction([
    prisma.candidate.update({
      where: { id: candidateId },
      data: { currentStatusId: parsed.data.statusId },
    }),
    prisma.candidateActivityLog.create({
      data: {
        candidateId,
        action: `Status changed to ${newStatus.statusName}`,
        fromStatus,
        toStatus: newStatus.statusCode,
        remarks: parsed.data.remarks ?? null,
      },
    }),
  ]);

  // Rejection automation (BRD §10.4) — auto-log rejection email when status → REJECTED
  if (newStatus.statusCode === 'REJECTED' && candidate.email) {
    try {
      await triggerRejectionEmail(
        candidateId,
        candidate.email,
        `${candidate.firstName} ${candidate.lastName}`,
        candidate.designation?.name ?? null,
        null
      );
    } catch {
      // Email logging failure should not block the status update
    }
  }

  // Hold / cancellation notices.
  if (newStatus.statusCode === 'ON_HOLD') {
    await sendRecruitmentEmail({ candidateId, event: EVT.ON_HOLD, triggeredBy: 'Manual' });
  } else if (newStatus.statusCode === 'CANCELLED' || newStatus.statusCode === 'WITHDRAWN') {
    await sendRecruitmentEmail({ candidateId, event: EVT.CANCELLATION, triggeredBy: 'Manual' });
  }

  return NextResponse.json({ message: 'Status updated', status: newStatus });
}
