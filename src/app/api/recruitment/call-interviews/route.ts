/**
 * Call Interview API — list (filter by candidate) + create (BRD §5.4).
 *
 * GET  /api/recruitment/call-interviews?candidateId=&page=&limit=
 * POST /api/recruitment/call-interviews
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { callInterviewCreateSchema } from '@/lib/validations/recruitment';
import { EVT, sendRecruitmentEmail } from '@/lib/recruitment/mailer';
import { triggerRejectionEmail } from '@/lib/recruitment/email-automation';
import { setCandidateStatus } from '@/lib/recruitment/status-transitions';
import { getCompanyId } from '@/lib/companyScope';

/** A call moves the candidate only while they are still being screened. */
const SCREENING_CODES = ['NEW', 'SCREENING', 'CALL_INTERVIEW'];
const CLEARED = ['Proceed', 'Connected-Interested'];

const include = {
  candidate: { select: { id: true, applicationNo: true, firstName: true, lastName: true, mobile: true, email: true } },
  recruiter: { select: { id: true, firstName: true, lastName: true } },
} as const;

export async function GET(request: NextRequest) {
  // Security audit 2026-11-07 (H6): company-scoped.
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { companyId } = scope;
  const { searchParams } = new URL(request.url);
  const page = parseInt(searchParams.get('page') ?? '1');
  const limit = parseInt(searchParams.get('limit') ?? '20');
  const candidateId = searchParams.get('candidateId');

  const where: Record<string, unknown> = { candidate: { deletedAt: null, OR: [{ companyId }, { companyId: null }] } };
  if (candidateId) where.candidateId = parseInt(candidateId);

  const [data, total] = await Promise.all([
    prisma.callInterview.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: { createdAt: 'desc' },
      include,
    }),
    prisma.callInterview.count({ where }),
  ]);

  return NextResponse.json({ data, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
}

export async function POST(request: NextRequest) {
  // Security audit 2026-11-07 (H6): company-scoped.
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { companyId } = scope;
  const body = await request.json();
  const parsed = callInterviewCreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  const candidate = await prisma.candidate.findFirst({
    where: { id: parsed.data.candidateId, deletedAt: null, OR: [{ companyId }, { companyId: null }] },
    include: { currentStatus: { select: { statusCode: true } }, designation: { select: { name: true } } },
  });
  if (!candidate) return NextResponse.json({ error: 'Candidate not found' }, { status: 404 });

  const outcome = parsed.data.callOutcome;
  const closes = outcome === 'Rejected' || outcome === 'Connected-Not Interested';
  if (closes && !parsed.data.remarks?.trim()) {
    return NextResponse.json({ error: 'Add a reason in the remarks — this outcome closes the candidate.' }, { status: 400 });
  }

  const record = await prisma.callInterview.create({ data: parsed.data, include });

  // Where the call leaves the candidate. A call logged later in the flow (say at the
  // offer stage) is kept on record but must not pull them back to screening.
  const code = candidate.currentStatus?.statusCode ?? 'NEW';
  if (SCREENING_CODES.includes(code)) {
    const target = outcome === 'Rejected' ? 'REJECTED' : outcome === 'Connected-Not Interested' ? 'WITHDRAWN' : CLEARED.includes(outcome) ? 'CALL_INTERVIEW' : 'SCREENING';
    await setCandidateStatus(candidate.id, target, {
      action: `Screening call — ${outcome}`,
      remarks: parsed.data.remarks ?? null,
      performedById: Number(request.headers.get('x-user-id')) || null,
    });
    if (target === 'REJECTED' && candidate.email) {
      try {
        await triggerRejectionEmail(candidate.id, candidate.email, `${candidate.firstName} ${candidate.lastName}`, candidate.designation?.name ?? null, null);
      } catch {
        // Email logging failure should not block logging the call.
      }
    }
  }

  // "Proceed to Interview" → invitation email (BRD §4.5).
  let email: { status: string; error?: string } | null = null;
  if (parsed.data.callOutcome === 'Proceed') {
    email = await sendRecruitmentEmail({
      candidateId: candidate.id,
      event: EVT.CALL_INVITATION,
      triggeredBy: 'Auto',
      createdById: Number(request.headers.get('x-user-id')) || null,
    });
  }

  return NextResponse.json({ ...record, email }, { status: 201 });
}
