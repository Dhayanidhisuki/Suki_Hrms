/**
 * 360 feedback requests for one appraisal (2026-12-08) — the lead or HR.
 * POST   { raters: [{ employeeId, relation }], dueDate? } → asks each colleague (skips ones already asked)
 * DELETE ?requestId= → cancels a request that is still pending
 * Raters answer through /api/performance/my-feedback.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { canManageGoalsFor, checkPerformanceUserPermission, isGoalOwner, resolveActor } from '@/lib/performance/access';
import { RELATIONS, type Relation } from '@/lib/performance/feedback360';
import { notifyFeedbackRequested } from '@/lib/performance/feedbackNotify';
import { safeErrorMessage } from '@/lib/safeError';

type Ctx = { params: Promise<{ id: string }> };

async function gate(request: NextRequest, id: number) {
  const scope = getCompanyId(request);
  if ('error' in scope) return { error: scope.error } as const;
  const actor = await resolveActor(request, scope.companyId);
  if (!actor) return { error: NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 }) } as const;
  const set = await prisma.employeeGoalSet.findFirst({ where: { id, companyId: scope.companyId }, select: { id: true, employeeId: true, status: true } });
  if (!set) return { error: NextResponse.json({ error: 'Goal set not found' }, { status: 404 }) } as const;
  if (isGoalOwner(actor, set.employeeId) || !(await canManageGoalsFor(actor, scope.companyId, set.employeeId))) {
    return { error: NextResponse.json({ error: 'Only the lead or HR can ask for 360 feedback' }, { status: 403 }) } as const;
  }
  if (set.status === 'COMPLETED') return { error: NextResponse.json({ error: 'This appraisal is already final' }, { status: 409 }) } as const;
  return { companyId: scope.companyId, actor, set } as const;
}

export async function POST(request: NextRequest, { params }: Ctx) {
  const authErr = await checkPerformanceUserPermission(request);
  if (authErr) return authErr;
  try {
    const g = await gate(request, Number((await params).id));
    if ('error' in g) return g.error;
    const body = (await request.json().catch(() => ({}))) as { raters?: unknown; dueDate?: unknown };
    const raters = (Array.isArray(body.raters) ? body.raters : [])
      .map((r) => ({ employeeId: Number((r as { employeeId?: unknown }).employeeId), relation: String((r as { relation?: unknown }).relation ?? 'PEER') }))
      .filter((r) => Number.isInteger(r.employeeId) && r.employeeId > 0);
    if (!raters.length) return NextResponse.json({ error: 'Pick at least one colleague' }, { status: 400 });
    if (raters.some((r) => !RELATIONS.includes(r.relation as Relation))) return NextResponse.json({ error: 'Unknown relation' }, { status: 400 });
    if (raters.some((r) => r.employeeId === g.set.employeeId)) return NextResponse.json({ error: 'The employee cannot rate themselves' }, { status: 400 });
    const due = typeof body.dueDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.dueDate) ? new Date(`${body.dueDate}T00:00:00.000Z`) : null;

    const found = await prisma.employee.findMany({ where: { companyId: g.companyId, id: { in: raters.map((r) => r.employeeId) } }, select: { id: true } });
    if (found.length !== new Set(raters.map((r) => r.employeeId)).size) return NextResponse.json({ error: 'Colleague not found' }, { status: 400 });

    const existing = await prisma.feedbackRequest.findMany({ where: { goalSetId: g.set.id }, select: { id: true, raterEmployeeId: true, status: true } });
    const byRater = new Map(existing.map((e) => [e.raterEmployeeId, e]));
    const created: number[] = [];
    for (const r of raters) {
      const ex = byRater.get(r.employeeId);
      if (ex && ex.status !== 'CANCELLED') continue;
      const row = ex
        ? await prisma.feedbackRequest.update({ where: { id: ex.id }, data: { status: 'PENDING', relation: r.relation, dueDate: due, requestedByUserId: g.actor.userId, submittedAt: null, comment: null, declineReason: null } })
        : await prisma.feedbackRequest.create({
            data: { companyId: g.companyId, goalSetId: g.set.id, employeeId: g.set.employeeId, raterEmployeeId: r.employeeId, relation: r.relation, dueDate: due, requestedByUserId: g.actor.userId },
          });
      created.push(row.id);
    }
    if (created.length) notifyFeedbackRequested(g.companyId, created);
    return NextResponse.json({ asked: created.length, skipped: raters.length - created.length });
  } catch (err) {
    console.error('[feedback-requests] POST failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Could not ask for feedback') }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest, { params }: Ctx) {
  const authErr = await checkPerformanceUserPermission(request);
  if (authErr) return authErr;
  try {
    const g = await gate(request, Number((await params).id));
    if ('error' in g) return g.error;
    const requestId = Number(request.nextUrl.searchParams.get('requestId'));
    const row = await prisma.feedbackRequest.findFirst({ where: { id: requestId, goalSetId: g.set.id } });
    if (!row) return NextResponse.json({ error: 'Request not found' }, { status: 404 });
    if (row.status !== 'PENDING') return NextResponse.json({ error: 'Only a pending request can be cancelled' }, { status: 409 });
    await prisma.feedbackRequest.update({ where: { id: row.id }, data: { status: 'CANCELLED' } });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[feedback-requests] DELETE failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Could not cancel the request') }, { status: 500 });
  }
}
