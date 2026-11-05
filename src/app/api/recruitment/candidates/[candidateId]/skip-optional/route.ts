/**
 * Move on from interviews when only optional levels are left —
 * POST /api/recruitment/candidates/:id/skip-optional
 *
 * Refused while a mandatory level is unpassed, an interview is open, or an
 * override is waiting. The candidate goes to document verification.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requireRecruitment } from '@/lib/recruitment/access';
import { levelProgress, remainingMandatory, resolveProcess } from '@/lib/recruitment/interview-rules';
import { setCandidateStatus } from '@/lib/recruitment/status-transitions';

export async function POST(request: NextRequest, { params }: { params: Promise<{ candidateId: string }> }) {
  const denied = await requireRecruitment(request, 'work', 'Your role cannot move candidates on.');
  if (denied) return denied;

  const { candidateId } = await params;
  const id = parseInt(candidateId);
  const candidate = await prisma.candidate.findFirst({
    where: { id, deletedAt: null },
    include: { currentStatus: { select: { statusCode: true } } },
  });
  if (!candidate) return NextResponse.json({ error: 'Candidate not found' }, { status: 404 });

  const code = candidate.currentStatus?.statusCode ?? '';
  if (!code.startsWith('INTERVIEW_')) return NextResponse.json({ error: 'This candidate is not at the interview stage.' }, { status: 409 });

  const progress = await levelProgress(id);
  if ([...progress.values()].some((p) => p.hasOpen)) {
    return NextResponse.json({ error: 'An interview is still open for this candidate.' }, { status: 409 });
  }
  const overrides = await prisma.interviewEvaluationSummary.count({ where: { overrideStatus: 'Pending', schedule: { candidateId: id } } });
  if (overrides > 0) return NextResponse.json({ error: 'An interview-result override is awaiting approval.' }, { status: 409 });

  const proc = await resolveProcess(candidate);
  if (proc) {
    const left = remainingMandatory(proc, progress);
    if (left.length) return NextResponse.json({ error: `Mandatory interview level(s) not passed: ${left.map((l) => l.levelName).join(', ')}.` }, { status: 409 });
  } else {
    // No process: the active mandatory rounds (by sequence, as the master can hold two rows for one round).
    const levels = await prisma.interviewLevel.findMany({ where: { deletedAt: null }, select: { id: true, levelName: true, sequenceNo: true, mandatory: true, isActive: true } });
    const passedRounds = new Set(levels.filter((l) => progress.get(l.id)?.passed).map((l) => l.sequenceNo));
    const left = levels.filter((l) => l.isActive && l.mandatory && !passedRounds.has(l.sequenceNo));
    if (left.length) return NextResponse.json({ error: `Mandatory interview level(s) not passed: ${left.map((l) => l.levelName).join(', ')}.` }, { status: 409 });
  }

  const status = await setCandidateStatus(id, 'DOCUMENT_VERIFICATION', {
    action: 'Optional interview level skipped',
    performedById: Number(request.headers.get('x-user-id')) || null,
  });
  return NextResponse.json({ message: 'Moved to document verification', status });
}
