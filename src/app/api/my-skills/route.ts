/**
 * GET /api/my-skills — the signed-in employee's skills: each skill their job needs
 * (current vs required level, valid until / expired), what is under way to close a
 * gap (course with progress, classroom need, practical check), plus skills they have
 * that their job does not list. Gap rule: src/lib/learning/skillGaps.ts.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { learningAuth, callerEmployeeId } from '@/lib/learning/shared';
import { skillRowsFor } from '@/lib/learning/skillGaps';

const OPEN_NEED = ['DRAFT', 'SUBMITTED', 'PENDING', 'APPROVED', 'RETURNED', 'PLANNED'];

export async function GET(request: NextRequest) {
  const auth = learningAuth(request);
  if ('error' in auth) return auth.error;
  const me = await callerEmployeeId(auth.companyId, auth.actor);
  if (!me) return NextResponse.json({ error: 'This login has no linked employee record' }, { status: 403 });
  const c = auth.companyId;
  const [rows, enrolled, needs, signOffs, all, levels] = await Promise.all([
    skillRowsFor(c, [me]),
    prisma.courseEnrollment.findMany({ where: { companyId: c, employeeId: me, status: { in: ['ENROLLED', 'IN_PROGRESS'] }, course: { skillId: { not: null } } }, select: { id: true, progressPct: true, dueDate: true, course: { select: { title: true, skillId: true } } } }),
    prisma.trainingNeedRequest.findMany({ where: { companyId: c, employeeId: me, deletedAt: null, skillId: { not: null }, status: { in: OPEN_NEED } }, select: { skillId: true, status: true, targetDate: true, trainingProgramId: true } }),
    prisma.skillSignOff.findMany({ where: { companyId: c, employeeId: me, status: 'PENDING' }, select: { skillId: true } }).catch(() => []),
    prisma.employeeSkillLevel.findMany({ where: { companyId: c, employeeId: me, deletedAt: null }, select: { skillId: true, currentLevelId: true, levelAchievedAt: true, expiredAt: true, skill: { select: { name: true, category: true, validityMonths: true } } } }),
    prisma.skillLevel.findMany({ where: { companyId: c, deletedAt: null }, orderBy: { levelNumber: 'asc' }, select: { id: true, levelNumber: true, name: true } }),
  ]);
  const progIds = [...new Set(needs.map((n) => n.trainingProgramId).filter((x): x is number => x != null))];
  const progs = progIds.length ? await prisma.trainingProgram.findMany({ where: { id: { in: progIds } }, select: { id: true, name: true } }) : [];
  const pName = new Map(progs.map((p) => [p.id, p.name]));
  const lvl = new Map(levels.map((l) => [l.id, l]));
  const validUntil = (at: Date | null, months: number | null) => {
    if (!at || !months) return null;
    const d = new Date(at); d.setMonth(d.getMonth() + months); return d;
  };
  const underWay = (skillId: number) => [
    ...enrolled.filter((e) => e.course.skillId === skillId).map((e) => ({ kind: 'ONLINE' as const, title: e.course.title, progressPct: Number(e.progressPct), dueDate: e.dueDate, enrollmentId: e.id })),
    ...needs.filter((n) => n.skillId === skillId).map((n) => ({ kind: 'CLASSROOM' as const, title: n.trainingProgramId ? pName.get(n.trainingProgramId) ?? 'Classroom training' : 'Training need', progressPct: null, dueDate: n.targetDate, enrollmentId: null })),
    ...(signOffs.some((x) => x.skillId === skillId) ? [{ kind: 'SIGN_OFF' as const, title: 'Practical check with your supervisor', progressPct: null, dueDate: null, enrollmentId: null }] : []),
  ];
  const required = new Set(rows.map((r) => r.skillId));
  return NextResponse.json({
    levels,
    skills: rows.map((r) => ({
      skillId: r.skillId, name: r.skillName, category: r.category,
      current: r.currentLevel, currentName: r.currentName, required: r.requiredLevel, requiredName: r.requiredName, gap: r.gap,
      expired: !!r.expiredAt, validUntil: validUntil(r.levelAchievedAt, r.validityMonths), practical: r.practicalSignOff,
      underWay: underWay(r.skillId),
    })).sort((a, b) => b.gap - a.gap || a.name.localeCompare(b.name)),
    otherSkills: all.filter((a) => !required.has(a.skillId)).map((a) => ({
      skillId: a.skillId, name: a.skill.name, category: a.skill.category,
      current: lvl.get(a.currentLevelId)?.levelNumber ?? 0, currentName: lvl.get(a.currentLevelId)?.name ?? null,
      expired: !!a.expiredAt, validUntil: validUntil(a.levelAchievedAt, a.skill.validityMonths),
    })),
  });
}
