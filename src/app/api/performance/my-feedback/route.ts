/**
 * 360 feedback the caller has been asked to give (2026-12-08).
 * GET  → { pending: [...], done: [...] } with the colleague's name and the cycle's questions
 * POST { requestId, answers: [{ code, rating 1–5, comment? }], comment? }      → submit
 * POST { requestId, decline: true, reason }                                     → decline
 * Only the rater themselves (their own linked employee) may answer.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { checkPerformanceUserPermission, resolveActor } from '@/lib/performance/access';
import { parseFeedbackQuestions, RELATION_LABEL, type Relation } from '@/lib/performance/feedback360';
import { safeErrorMessage } from '@/lib/safeError';

async function me(request: NextRequest) {
  const scope = getCompanyId(request);
  if ('error' in scope) return { error: scope.error } as const;
  const actor = await resolveActor(request, scope.companyId);
  if (!actor?.employeeId) return { error: NextResponse.json({ error: 'Your login is not linked to an employee' }, { status: 403 }) } as const;
  return { companyId: scope.companyId, employeeId: actor.employeeId } as const;
}

export async function GET(request: NextRequest) {
  const authErr = await checkPerformanceUserPermission(request);
  if (authErr) return authErr;
  try {
    const m = await me(request);
    if ('error' in m) return m.error;
    const rows = await prisma.feedbackRequest.findMany({
      where: { companyId: m.companyId, raterEmployeeId: m.employeeId, status: { in: ['PENDING', 'SUBMITTED', 'DECLINED'] } },
      include: { answers: true },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    const [emps, sets] = await Promise.all([
      prisma.employee.findMany({ where: { id: { in: rows.map((r) => r.employeeId) } }, select: { id: true, firstName: true, lastName: true, employeeCode: true } }),
      prisma.employeeGoalSet.findMany({ where: { id: { in: rows.map((r) => r.goalSetId) } }, select: { id: true, status: true, cycle: { select: { name: true, feedbackQuestionsJson: true } } } }),
    ]);
    const emp = new Map(emps.map((e) => [e.id, e]));
    const set = new Map(sets.map((s) => [s.id, s]));
    const shape = (r: (typeof rows)[number]) => {
      const e = emp.get(r.employeeId);
      const s = set.get(r.goalSetId);
      return {
        id: r.id, status: r.status, relation: RELATION_LABEL[r.relation as Relation] ?? r.relation, dueDate: r.dueDate, submittedAt: r.submittedAt,
        employee: e ? `${e.firstName} ${e.lastName ?? ''}`.trim() + (e.employeeCode ? ` (${e.employeeCode})` : '') : '—',
        cycle: s?.cycle.name ?? '',
        open: r.status === 'PENDING' && s?.status !== 'COMPLETED',
        questions: parseFeedbackQuestions(s?.cycle.feedbackQuestionsJson),
        answers: r.answers.map((a) => ({ code: a.questionCode, rating: a.rating, comment: a.comment })),
        comment: r.comment,
      };
    };
    return NextResponse.json({ pending: rows.filter((r) => r.status === 'PENDING').map(shape), done: rows.filter((r) => r.status !== 'PENDING').map(shape) });
  } catch (err) {
    console.error('[my-feedback] GET failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Could not load your feedback requests') }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const authErr = await checkPerformanceUserPermission(request);
  if (authErr) return authErr;
  try {
    const m = await me(request);
    if ('error' in m) return m.error;
    const body = (await request.json().catch(() => ({}))) as { requestId?: unknown; answers?: unknown; comment?: unknown; decline?: unknown; reason?: unknown };
    const req = await prisma.feedbackRequest.findFirst({ where: { id: Number(body.requestId), companyId: m.companyId, raterEmployeeId: m.employeeId } });
    if (!req) return NextResponse.json({ error: 'Request not found' }, { status: 404 });
    if (req.status !== 'PENDING') return NextResponse.json({ error: 'Already answered' }, { status: 409 });
    const set = await prisma.employeeGoalSet.findFirst({ where: { id: req.goalSetId }, select: { status: true, cycle: { select: { feedbackQuestionsJson: true } } } });
    if (!set || set.status === 'COMPLETED') return NextResponse.json({ error: 'This appraisal is already final' }, { status: 409 });

    if (body.decline === true) {
      const reason = String(body.reason ?? '').trim();
      if (!reason) return NextResponse.json({ error: 'Say why you are declining' }, { status: 400 });
      await prisma.feedbackRequest.update({ where: { id: req.id }, data: { status: 'DECLINED', declineReason: reason.slice(0, 500), submittedAt: new Date() } });
      return NextResponse.json({ ok: true, status: 'DECLINED' });
    }

    const questions = parseFeedbackQuestions(set.cycle.feedbackQuestionsJson);
    const given = new Map((Array.isArray(body.answers) ? body.answers : []).map((a) => {
      const x = a as { code?: unknown; rating?: unknown; comment?: unknown };
      return [String(x.code ?? ''), { rating: Number(x.rating), comment: typeof x.comment === 'string' ? x.comment.trim().slice(0, 500) : '' }] as const;
    }));
    const answers = questions.map((q) => ({ q, a: given.get(q.code) }));
    const missing = answers.find(({ a }) => !a || !Number.isInteger(a.rating) || a.rating < 1 || a.rating > 5);
    if (missing) return NextResponse.json({ error: `Rate "${missing.q.text}" from 1 to 5` }, { status: 400 });
    const comment = typeof body.comment === 'string' ? body.comment.trim().slice(0, 1000) : '';

    await prisma.$transaction([
      prisma.feedbackAnswer.deleteMany({ where: { requestId: req.id } }),
      prisma.feedbackAnswer.createMany({
        data: answers.map(({ q, a }) => ({ requestId: req.id, questionCode: q.code, questionText: q.text, rating: a!.rating, comment: a!.comment || null })),
      }),
      prisma.feedbackRequest.update({ where: { id: req.id }, data: { status: 'SUBMITTED', submittedAt: new Date(), comment: comment || null } }),
    ]);
    return NextResponse.json({ ok: true, status: 'SUBMITTED' });
  } catch (err) {
    console.error('[my-feedback] POST failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Could not save your feedback') }, { status: 500 });
  }
}
