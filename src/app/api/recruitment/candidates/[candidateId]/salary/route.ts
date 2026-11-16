/**
 * Applicant draft salary (docs/RECRUITMENT_AUTO_OPENINGS_PLAN_2026-11-13.md, Charts 2–3).
 *   GET  ?interviewScheduleId=  → breakdown + totals; read-only unless it may change now
 *   PUT  ?interviewScheduleId=  { mode: 'resplit', monthlyGross } | { mode: 'adjust_others' | 'change_gross', salaryComponentId, amount }, remarks?
 * Every change is logged (SalaryNegotiationLog). The job opening never changes.
 */

import { NextRequest, NextResponse } from 'next/server';
import { getCompanyId } from '@/lib/companyScope';
import { applyEdit, editSchema } from '@/lib/recruitment/salary-api';
import { canAccessCandidateSalary, draftState, loadDraft, negotiationStage, saveDraft } from '@/lib/recruitment/candidate-salary';

const scheduleOf = (request: NextRequest) => {
  const v = Number(new URL(request.url).searchParams.get('interviewScheduleId'));
  return Number.isFinite(v) && v > 0 ? v : null;
};

export async function GET(request: NextRequest, { params }: { params: Promise<{ candidateId: string }> }) {
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const access = await canAccessCandidateSalary(request, scheduleOf(request));
  if (!access.read) return NextResponse.json({ error: 'Forbidden — you cannot see this applicant\'s salary.' }, { status: 403 });
  const userId = Number(request.headers.get('x-user-id')) || null;
  const ctx = await loadDraft(Number((await params).candidateId), scope.companyId, userId);
  if (!ctx) return NextResponse.json({ error: 'Applicant not found' }, { status: 404 });
  const state = draftState(ctx, await negotiationStage(ctx, scheduleOf(request)));
  // View-only callers always get it read-only.
  return NextResponse.json(access.write ? state : { ...state, readOnly: true, readOnlyReason: state.readOnlyReason ?? 'View only.' });
}

export async function PUT(request: NextRequest, { params }: { params: Promise<{ candidateId: string }> }) {
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const access = await canAccessCandidateSalary(request, scheduleOf(request));
  if (!access.write) return NextResponse.json({ error: 'Forbidden — only HR, or the interviewer of this round, can change the salary.' }, { status: 403 });
  const userId = Number(request.headers.get('x-user-id')) || null;
  const ctx = await loadDraft(Number((await params).candidateId), scope.companyId, userId);
  if (!ctx) return NextResponse.json({ error: 'Applicant not found' }, { status: 404 });
  const check = await negotiationStage(ctx, scheduleOf(request));
  if (!check.allowed) return NextResponse.json({ error: check.reason }, { status: 409 });

  const parsed = editSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  const result = applyEdit(ctx.lines, ctx.rules, parsed.data);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });

  await saveDraft(ctx, result.lines, {
    stage: check.stage,
    action: result.action,
    salaryComponentId: result.salaryComponentId,
    interviewLevelId: check.interviewLevelId,
    offerLetterId: check.offerLetterId,
    remarks: parsed.data.remarks ?? null,
    userId,
  });
  return NextResponse.json(draftState(ctx, check));
}
