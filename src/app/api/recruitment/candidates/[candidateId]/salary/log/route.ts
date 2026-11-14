/**
 * GET /api/recruitment/candidates/[candidateId]/salary/log
 * The applicant's salary negotiation history, oldest first: stage, who, when,
 * option used, gross / annual CTC and the full breakdown before and after.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { canAccessCandidateSalary, negotiationLog } from '@/lib/recruitment/candidate-salary';

export async function GET(request: NextRequest, { params }: { params: Promise<{ candidateId: string }> }) {
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const sid = Number(new URL(request.url).searchParams.get('interviewScheduleId')) || null;
  const access = await canAccessCandidateSalary(request, sid);
  if (!access.read) return NextResponse.json({ error: 'Forbidden — you cannot see this applicant\'s salary.' }, { status: 403 });
  const candidateId = Number((await params).candidateId);
  const candidate = await prisma.candidate.findFirst({
    where: { id: candidateId, deletedAt: null, OR: [{ companyId: scope.companyId }, { companyId: null }] },
    select: { id: true },
  });
  if (!candidate) return NextResponse.json({ error: 'Applicant not found' }, { status: 404 });
  return NextResponse.json({ data: await negotiationLog({ candidateId }) });
}
