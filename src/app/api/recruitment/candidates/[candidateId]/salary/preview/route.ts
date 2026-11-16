/**
 * POST /api/recruitment/candidates/[candidateId]/salary/preview  { salaryComponentId, amount }
 * Both options for the component Save dialog on the applicant's draft salary. Nothing is saved.
 */

import { NextRequest, NextResponse } from 'next/server';
import { getCompanyId } from '@/lib/companyScope';
import { preview, previewSchema } from '@/lib/recruitment/salary-api';
import { canAccessCandidateSalary, loadDraft } from '@/lib/recruitment/candidate-salary';

export async function POST(request: NextRequest, { params }: { params: Promise<{ candidateId: string }> }) {
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const sid = Number(new URL(request.url).searchParams.get('interviewScheduleId')) || null;
  const access = await canAccessCandidateSalary(request, sid);
  if (!access.write) return NextResponse.json({ error: 'Forbidden — only HR, or the interviewer of this round, can change the salary.' }, { status: 403 });
  const parsed = previewSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  const ctx = await loadDraft(Number((await params).candidateId), scope.companyId);
  if (!ctx) return NextResponse.json({ error: 'Applicant not found' }, { status: 404 });
  return NextResponse.json(preview(ctx.lines, ctx.rules, ctx.statutory, parsed.data.salaryComponentId, parsed.data.amount));
}
