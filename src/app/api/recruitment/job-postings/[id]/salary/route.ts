/**
 * Job opening salary (docs/RECRUITMENT_AUTO_OPENINGS_PLAN_2026-11-13.md, Chart 3).
 *   GET → breakdown, totals (employer PF/ESI, monthly + annual CTC)
 *   PUT → { mode: 'resplit', monthlyGross } | { mode: 'adjust_others' | 'change_gross', salaryComponentId, amount }
 * Applicants already on the opening keep their own draft salary — this never changes them.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { getCompanyId } from '@/lib/companyScope';
import { loadSalarySetup, toLines } from '@/lib/recruitment/salary-setup';
import { applyEdit, editSchema, stateOf } from '@/lib/recruitment/salary-api';
import { grossOf } from '@/lib/recruitment/salary-split';

async function load(request: NextRequest, id: string) {
  const scope = getCompanyId(request);
  if ('error' in scope) return { error: scope.error };
  const posting = await prisma.jobPosting.findFirst({
    where: { id: Number(id), deletedAt: null, OR: [{ companyId: scope.companyId }, { companyId: null }] },
    select: { id: true, status: true, monthlyGross: true, salaryComponents: { include: { salaryComponent: { select: { code: true, name: true } } } } },
  });
  if (!posting) return { error: NextResponse.json({ error: 'Job opening not found' }, { status: 404 }) };
  const setup = await loadSalarySetup(scope.companyId);
  let lines = toLines(posting.salaryComponents, setup.rules);
  // Gross saved before the breakdown existed: show it split by the master.
  if (lines.length === 0 && posting.monthlyGross != null) {
    const { resplit } = await import('@/lib/recruitment/salary-split');
    lines = resplit(Number(posting.monthlyGross), setup.rules);
  }
  return { posting, setup, lines };
}

const CLOSED = ['Filled', 'Cancelled', 'Closed', 'Rejected'];

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const r = await load(request, (await params).id);
  if ('error' in r) return r.error;
  const readOnly = CLOSED.includes(r.posting.status);
  return NextResponse.json(stateOf(r.lines, r.setup.rules, r.setup.statutory, { readOnly, readOnlyReason: readOnly ? `This opening is ${r.posting.status}.` : null }));
}

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const r = await load(request, (await params).id);
  if ('error' in r) return r.error;
  if (CLOSED.includes(r.posting.status)) return NextResponse.json({ error: `This opening is ${r.posting.status} — its salary can't change.` }, { status: 409 });
  const parsed = editSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });

  const result = applyEdit(r.lines, r.setup.rules, parsed.data);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });
  const state = stateOf(result.lines, r.setup.rules, r.setup.statutory);

  await prisma.$transaction([
    prisma.jobPostingSalaryComponent.deleteMany({ where: { jobPostingId: r.posting.id } }),
    prisma.jobPostingSalaryComponent.createMany({
      data: result.lines.map((l) => ({ jobPostingId: r.posting.id, salaryComponentId: l.salaryComponentId, amount: l.amount })),
    }),
    prisma.jobPosting.update({
      where: { id: r.posting.id },
      data: { monthlyGross: grossOf(result.lines), annualCtc: state.totals?.annualCtc ?? null },
    }),
  ]);
  return NextResponse.json(state);
}
