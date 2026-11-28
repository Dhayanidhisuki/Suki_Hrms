/**
 * Skill gaps per employee, and automatic training for them (2026-11-28).
 *
 *   A gap = the role requirement for the employee's job (department / designation /
 *   grade / job role — the most specific matching requirement wins, as on the Skill
 *   Matrix) is above the employee's current level.
 *
 *   Auto-assign (Masters → Learning → Training Catalogue → Auto-assign, off by
 *   default): for each open skill gap with nothing under way, the best catalogue
 *   training of that skill — an online course that starts at or below the current
 *   level and goes above it — is assigned with a due date; with "online and
 *   classroom", a classroom program becomes an approved training need when no
 *   course fits. Runs after a rating is saved and in the hourly learning scheduler.
 *   Idempotent: a gap with an open enrolment, open need or pending sign-off is left.
 */

import { prisma } from '@/lib/prisma';
import { enrollEmployees } from './courses';
import { notifyCourseEvent } from './courseNotify';

const OPEN_NEED = ['DRAFT', 'SUBMITTED', 'PENDING', 'APPROVED', 'RETURNED', 'PLANNED'];
const DAY = 86_400_000;

type Req = { skillId: number; departmentId: number | null; designationId: number | null; gradeId: number | null; jobRole: string | null; requiredLevelId: number };
type Job = { departmentId: number | null; designationId: number | null; gradeId: number | null; jobTitle: string | null } | null;

/** The requirement per skill that applies to a job — the most specific match wins (pure, tested). */
export function requirementsForJob<T extends Req>(reqs: T[], job: Job): T[] {
  const score = (r: Req) => (r.departmentId != null ? 1 : 0) + (r.designationId != null ? 2 : 0) + (r.gradeId != null ? 4 : 0) + (r.jobRole != null ? 8 : 0);
  const best = new Map<number, { r: T; s: number }>();
  for (const r of reqs) {
    if (r.departmentId != null && r.departmentId !== job?.departmentId) continue;
    if (r.designationId != null && r.designationId !== job?.designationId) continue;
    if (r.gradeId != null && r.gradeId !== job?.gradeId) continue;
    if (r.jobRole != null && r.jobRole.trim().toLowerCase() !== (job?.jobTitle ?? '').trim().toLowerCase()) continue;
    const s = score(r);
    const cur = best.get(r.skillId);
    if (!cur || s > cur.s) best.set(r.skillId, { r, s });
  }
  return [...best.values()].map((b) => b.r);
}

/**
 * The next training step for a gap (pure, tested): trainings of the skill whose
 * "to" level is above the current one; those starting at / below the current level
 * (or "any") first, then the smallest step.
 */
export function bestTraining<T extends { fromLevel: number | null; toLevel: number }>(options: T[], currentLevel: number): T | null {
  const ok = options.filter((o) => o.toLevel > currentLevel);
  ok.sort((a, b) => {
    const fa = a.fromLevel == null || a.fromLevel <= currentLevel ? 0 : 1;
    const fb = b.fromLevel == null || b.fromLevel <= currentLevel ? 0 : 1;
    return fa - fb || a.toLevel - b.toLevel;
  });
  return ok[0] ?? null;
}

export interface EmployeeSkillRow {
  employeeId: number; skillId: number; skillName: string; category: string | null;
  requiredLevelId: number; requiredLevel: number; requiredName: string;
  currentLevelId: number | null; currentLevel: number; currentName: string | null;
  levelAchievedAt: Date | null; expiredAt: Date | null; validityMonths: number | null; practicalSignOff: boolean;
  gap: number;
}

/** Skill rows (required vs current) for the given employees, or every active employee. */
export async function skillRowsFor(companyId: number, employeeIds?: number[]): Promise<EmployeeSkillRow[]> {
  const employees = await prisma.employee.findMany({
    where: { companyId, deletedAt: null, status: 'active', ...(employeeIds ? { id: { in: employeeIds } } : {}) },
    select: { id: true, jobInfos: { where: { effectiveTo: null }, take: 1, select: { departmentId: true, designationId: true, gradeId: true, jobTitle: true } } },
  });
  if (!employees.length) return [];
  const [reqs, levels, skills, have] = await Promise.all([
    prisma.skillRequirement.findMany({ where: { companyId, deletedAt: null, isActive: true }, select: { skillId: true, departmentId: true, designationId: true, gradeId: true, jobRole: true, requiredLevelId: true } }),
    prisma.skillLevel.findMany({ where: { companyId, deletedAt: null }, select: { id: true, levelNumber: true, name: true } }),
    prisma.skill.findMany({ where: { companyId, deletedAt: null, isActive: true }, select: { id: true, name: true, category: true, validityMonths: true, practicalSignOff: true } }),
    prisma.employeeSkillLevel.findMany({ where: { companyId, deletedAt: null, employeeId: { in: employees.map((e) => e.id) } }, select: { employeeId: true, skillId: true, currentLevelId: true, levelAchievedAt: true, expiredAt: true } }),
  ]);
  const level = new Map(levels.map((l) => [l.id, l]));
  const skill = new Map(skills.map((s) => [s.id, s]));
  const mine = new Map(have.map((h) => [`${h.employeeId}|${h.skillId}`, h]));
  const out: EmployeeSkillRow[] = [];
  for (const e of employees) {
    for (const r of requirementsForJob(reqs, e.jobInfos[0] ?? null)) {
      const sk = skill.get(r.skillId);
      const req = level.get(r.requiredLevelId);
      if (!sk || !req) continue;
      const h = mine.get(`${e.id}|${r.skillId}`);
      const cur = h ? level.get(h.currentLevelId) : null;
      out.push({
        employeeId: e.id, skillId: r.skillId, skillName: sk.name, category: sk.category,
        requiredLevelId: req.id, requiredLevel: req.levelNumber, requiredName: req.name,
        currentLevelId: cur?.id ?? null, currentLevel: cur?.levelNumber ?? 0, currentName: cur?.name ?? null,
        levelAchievedAt: h?.levelAchievedAt ?? null, expiredAt: h?.expiredAt ?? null, validityMonths: sk.validityMonths, practicalSignOff: sk.practicalSignOff,
        gap: req.levelNumber - (cur?.levelNumber ?? 0),
      });
    }
  }
  return out;
}

export interface AutoAssignSettings { enabled: boolean; dueDays: number; mode: 'ONLINE' | 'BOTH' }

export async function autoAssignSettings(companyId: number): Promise<AutoAssignSettings> {
  const row = await prisma.onlineCourseSetting.findUnique({ where: { companyId }, select: { autoAssignEnabled: true, autoAssignDueDays: true, autoAssignMode: true } }).catch(() => null);
  return { enabled: !!row?.autoAssignEnabled, dueDays: row?.autoAssignDueDays ?? 30, mode: row?.autoAssignMode === 'BOTH' ? 'BOTH' : 'ONLINE' };
}

/** Assigns training for open skill gaps (when switched on). Returns what it did. */
export async function autoAssignForGaps(companyId: number, employeeIds?: number[], now = new Date()): Promise<{ online: number; classroom: number; noTraining: number }> {
  const out = { online: 0, classroom: 0, noTraining: 0 };
  const s = await autoAssignSettings(companyId);
  if (!s.enabled) return out;
  const rows = (await skillRowsFor(companyId, employeeIds)).filter((r) => r.gap > 0);
  if (!rows.length) return out;
  const empIds = [...new Set(rows.map((r) => r.employeeId))];
  const [levels, courses, programs, enrolled, needs, signOffs] = await Promise.all([
    prisma.skillLevel.findMany({ where: { companyId, deletedAt: null }, select: { id: true, levelNumber: true } }),
    prisma.course.findMany({ where: { companyId, deletedAt: null, status: 'PUBLISHED', skillId: { not: null }, skillLevelOnCompletionId: { not: null } }, select: { id: true, skillId: true, skillFromLevelId: true, skillLevelOnCompletionId: true } }),
    s.mode === 'BOTH'
      ? prisma.trainingProgram.findMany({ where: { companyId, deletedAt: null, isActive: true, skillId: { not: null }, toLevelId: { not: null } }, select: { id: true, name: true, skillId: true, fromLevelId: true, toLevelId: true } })
      : Promise.resolve([] as Array<{ id: number; name: string; skillId: number | null; fromLevelId: number | null; toLevelId: number | null }>),
    prisma.courseEnrollment.findMany({ where: { companyId, employeeId: { in: empIds }, status: { in: ['ENROLLED', 'IN_PROGRESS'] }, course: { skillId: { not: null } } }, select: { employeeId: true, course: { select: { skillId: true } } } }),
    prisma.trainingNeedRequest.findMany({ where: { companyId, deletedAt: null, employeeId: { in: empIds }, skillId: { not: null }, status: { in: OPEN_NEED } }, select: { employeeId: true, skillId: true } }),
    prisma.skillSignOff.findMany({ where: { companyId, employeeId: { in: empIds }, status: 'PENDING' }, select: { employeeId: true, skillId: true } }).catch(() => []),
  ]);
  const num = new Map(levels.map((l) => [l.id, l.levelNumber]));
  const busy = new Set([
    ...enrolled.map((e) => `${e.employeeId}|${e.course.skillId}`),
    ...needs.map((n) => `${n.employeeId}|${n.skillId}`),
    ...signOffs.map((x) => `${x.employeeId}|${x.skillId}`),
  ]);
  const dueDate = new Date(new Date(now.toISOString().slice(0, 10)).getTime() + s.dueDays * DAY);
  const byCourse = new Map<number, number[]>();

  for (const r of rows) {
    if (busy.has(`${r.employeeId}|${r.skillId}`)) continue;
    const course = bestTraining(
      courses.filter((c) => c.skillId === r.skillId).map((c) => ({ ...c, fromLevel: c.skillFromLevelId ? num.get(c.skillFromLevelId) ?? null : null, toLevel: num.get(c.skillLevelOnCompletionId!) ?? 0 })),
      r.currentLevel,
    );
    if (course) {
      byCourse.set(course.id, [...(byCourse.get(course.id) ?? []), r.employeeId]);
      busy.add(`${r.employeeId}|${r.skillId}`);
      continue;
    }
    const program = bestTraining(
      programs.filter((p) => p.skillId === r.skillId).map((p) => ({ ...p, fromLevel: p.fromLevelId ? num.get(p.fromLevelId) ?? null : null, toLevel: num.get(p.toLevelId!) ?? 0 })),
      r.currentLevel,
    );
    if (program) {
      await prisma.trainingNeedRequest.create({
        data: {
          companyId, employeeId: r.employeeId, skillId: r.skillId, trainingProgramId: program.id, source: 'SKILL_GAP', status: 'APPROVED',
          reason: `Skill gap (auto) — ${program.name}`.slice(0, 500), currentLevelId: r.currentLevelId, requiredLevelId: r.requiredLevelId,
          targetDate: dueDate, proposedMethod: 'CLASSROOM', approvedAt: now,
        },
      });
      busy.add(`${r.employeeId}|${r.skillId}`);
      out.classroom += 1;
      continue;
    }
    out.noTraining += 1;
  }
  for (const [courseId, ids] of byCourse) {
    const { newEmployeeIds, created } = await enrollEmployees(companyId, [courseId], ids, { source: 'ASSIGNED', dueDate, assignedByUserId: null });
    notifyCourseEvent(companyId, 'COURSE_ASSIGNED', { employeeIds: newEmployeeIds, courseId, dueDate });
    out.online += created;
  }
  return out;
}

/** Hourly: every company that switched auto-assign on. */
export async function autoAssignAllCompanies(now = new Date()): Promise<number> {
  const on = await prisma.onlineCourseSetting.findMany({ where: { autoAssignEnabled: true }, select: { companyId: true } }).catch(() => []);
  let n = 0;
  for (const c of on) {
    const r = await autoAssignForGaps(c.companyId, undefined, now);
    n += r.online + r.classroom;
  }
  return n;
}
