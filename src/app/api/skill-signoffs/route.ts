/**
 * Practical sign-off (Approvals → Learning → Practical Sign-off).
 * GET  ?status=PENDING|PASSED|FAILED|ALL → rows the caller may sign off (Learning Roles SIGN_OFF).
 * POST { id, pass, ticks: boolean[], note? } — PASSED raises the skill to the proposed level;
 *      FAILED keeps it and records what to practise. Logic: src/lib/learning/skillFlow.ts.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { learningAuth, auditLearning } from '@/lib/learning/shared';
import { decideSignOff, learningScope } from '@/lib/learning/skillFlow';
import { safeErrorMessage } from '@/lib/safeError';

export async function GET(request: NextRequest) {
  const auth = learningAuth(request);
  if ('error' in auth) return auth.error;
  const c = auth.companyId;
  const scope = await learningScope(request, c, auth.actor, 'SIGN_OFF');
  if (!scope.all && !scope.employeeIds.length) return NextResponse.json({ data: [], canSignOff: false });
  const status = request.nextUrl.searchParams.get('status') ?? 'PENDING';
  const rows = await prisma.skillSignOff.findMany({
    where: { companyId: c, ...(status === 'ALL' ? {} : { status }), ...(scope.all ? {} : { employeeId: { in: scope.employeeIds } }) },
    orderBy: { createdAt: 'desc' },
    take: 300,
  });
  const [emps, skills, levels, current] = await Promise.all([
    prisma.employee.findMany({ where: { companyId: c, id: { in: [...new Set(rows.map((r) => r.employeeId))] } }, select: { id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true } }),
    prisma.skill.findMany({ where: { companyId: c, id: { in: [...new Set(rows.map((r) => r.skillId))] } }, select: { id: true, name: true } }),
    prisma.skillLevel.findMany({ where: { companyId: c }, select: { id: true, levelNumber: true, name: true } }),
    prisma.employeeSkillLevel.findMany({ where: { companyId: c, employeeId: { in: rows.map((r) => r.employeeId) } }, select: { employeeId: true, skillId: true, currentLevelId: true } }),
  ]);
  const emp = new Map(emps.map((e) => [e.id, e]));
  const skill = new Map(skills.map((s) => [s.id, s.name]));
  const level = new Map(levels.map((l) => [l.id, l]));
  return NextResponse.json({
    canSignOff: true,
    data: rows.map((r) => {
      const e = emp.get(r.employeeId);
      const curId = current.find((x) => x.employeeId === r.employeeId && x.skillId === r.skillId)?.currentLevelId ?? null;
      let checklist: Array<{ label: string; mandatory: boolean; done: boolean }> = [];
      try { checklist = JSON.parse(r.checklistJson ?? '[]'); } catch { /* none */ }
      return {
        id: r.id, status: r.status, createdAt: r.createdAt, decidedAt: r.decidedAt, note: r.note,
        employee: e ? { id: e.id, employeeCode: e.employeeCode, oldEmployeeCode: e.oldEmployeeCode, name: `${e.firstName} ${e.lastName ?? ''}`.trim() } : null,
        skill: skill.get(r.skillId) ?? '—',
        currentLevel: curId ? level.get(curId) ?? null : null,
        proposedLevel: level.get(r.proposedLevelId) ?? null,
        source: r.source, sourceTitle: r.sourceTitle, scorePct: r.scorePct != null ? Number(r.scorePct) : null,
        checklist,
      };
    }),
  });
}

export async function POST(request: NextRequest) {
  try {
    const auth = learningAuth(request);
    if ('error' in auth) return auth.error;
    const scope = await learningScope(request, auth.companyId, auth.actor, 'SIGN_OFF');
    const body = (await request.json().catch(() => ({}))) as { id?: unknown; pass?: unknown; ticks?: unknown; note?: unknown };
    const out = await decideSignOff(auth.companyId, scope, Number(body.id), {
      pass: body.pass === true,
      ticks: Array.isArray(body.ticks) ? body.ticks.map((t) => t === true) : [],
      note: typeof body.note === 'string' ? body.note : null,
      userId: auth.actor.userId,
    });
    if ('error' in out) return NextResponse.json({ error: out.error }, { status: out.status });
    await auditLearning(auth.companyId, auth.actor, 'SkillSignOff', Number(body.id), body.pass === true ? 'PASS' : 'FAIL', null, out);
    return NextResponse.json(out);
  } catch (err) {
    console.error('[skill-signoffs] POST failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Could not save the sign-off') }, { status: 500 });
  }
}
