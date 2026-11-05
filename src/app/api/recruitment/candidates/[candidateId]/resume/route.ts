/**
 * Bring a closed candidate back — POST /api/recruitment/candidates/:id/resume
 *
 * They return to the stage they were at before being closed (from the activity log).
 * HR can resume someone On Hold. Reopening a rejected, withdrawn or cancelled
 * candidate is Admin only.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { recruitmentRole } from '@/lib/recruitment/access';
import { CAN } from '@/lib/recruitment/access-rules';
import { isClosedStatus } from '@/lib/recruitment/flow';
import { setCandidateStatus } from '@/lib/recruitment/status-transitions';

export async function POST(request: NextRequest, { params }: { params: Promise<{ candidateId: string }> }) {
  const { candidateId } = await params;
  const id = parseInt(candidateId);
  const body = await request.json().catch(() => ({}));

  const candidate = await prisma.candidate.findFirst({
    where: { id, deletedAt: null },
    select: { id: true, currentStatus: { select: { statusCode: true, statusName: true } } },
  });
  if (!candidate) return NextResponse.json({ error: 'Candidate not found' }, { status: 404 });

  const code = candidate.currentStatus?.statusCode ?? null;
  if (!isClosedStatus(code)) return NextResponse.json({ error: 'This candidate is not closed.' }, { status: 409 });

  const role = await recruitmentRole(request);
  const allowed = code === 'ON_HOLD' ? CAN[role].work : CAN[role].overrideStage;
  if (!allowed) {
    return NextResponse.json({ error: code === 'ON_HOLD' ? 'Your role cannot resume candidates.' : 'Only an Admin can reopen a closed candidate.' }, { status: 403 });
  }

  // The latest log entry that moved them into this closed status says where they came from.
  const entry = await prisma.candidateActivityLog.findFirst({
    where: { candidateId: id, toStatus: code, fromStatus: { not: null } },
    orderBy: { id: 'desc' },
    select: { fromStatus: true },
  });
  const back = entry?.fromStatus && !isClosedStatus(entry.fromStatus) ? entry.fromStatus : 'SCREENING';

  const userId = Number(request.headers.get('x-user-id')) || null;
  const status = await setCandidateStatus(id, back, {
    action: code === 'ON_HOLD' ? 'Resumed from hold' : `Reopened — was ${candidate.currentStatus?.statusName ?? code}`,
    remarks: typeof body?.remarks === 'string' ? body.remarks.slice(0, 2000) : null,
    performedById: userId,
  });
  return NextResponse.json({ message: 'Candidate is back in the pipeline', status });
}
