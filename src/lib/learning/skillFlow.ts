/**
 * The manufacturing learning cycle, wired to the masters (2026-11-28,
 * docs/LEARNING_MASTERS_2026-11-28.md):
 *
 *   skill matrix → gap → training (online / classroom) → score → level → gap closed
 *
 *   learningScope      Learning Roles master: whom the caller may ASSIGN / REVIEW /
 *                      SIGN_OFF for. No saved rules = defaults (HR-side roles: everyone;
 *                      reporting manager: own team for REVIEW and SIGN_OFF).
 *   applyTrainingResult a finished training's score → level by the Score Bands master
 *                      (else the training's "to" level). A skill that needs practical
 *                      sign-off gets a PENDING sign-off instead of the level.
 *   raiseSkillLevel    only ever up; stamps levelAchievedAt (expiry counts from it),
 *                      closes the matching training needs and, when the certificate setup
 *                      says so, issues a skill level certificate.
 *   expireSkillLevels  hourly: a level older than Skill.validityMonths drops one level
 *                      (DROP_LEVEL) or is flagged (FLAG).
 */

import type { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { issueSkillLevelCertificate } from '@/lib/learning/certificateConfig';
import type { PlatformActor } from '@/lib/platform/contracts';
import { callerEmployeeId, isLearningHrSide, resolveTnaIfGapClosed } from './shared';
import { bandsFor, levelForScore, type LearningAction } from './skillRules';
import { notifySignOffDue } from './courseNotify';

export type Scope = { all: true } | { all: false; employeeIds: number[] };

/* ── Learning Roles ─────────────────────────────────────────────────────── */

async function directReports(companyId: number, managerId: number): Promise<number[]> {
  const rows = await prisma.employee.findMany({ where: { companyId, reportingManagerId: managerId, deletedAt: null }, select: { id: true } });
  return rows.map((r) => r.id);
}

/**
 * Department head: the Department master has no "head" field, so a manager who has
 * direct reports in their own department counts as that department's head, and
 * covers everyone in it.
 */
async function departmentOf(companyId: number, headId: number): Promise<number[]> {
  const job = await prisma.jobInfo.findFirst({ where: { employeeId: headId, effectiveTo: null }, select: { departmentId: true } });
  if (!job?.departmentId) return [];
  const members = await prisma.jobInfo.findMany({
    where: { departmentId: job.departmentId, effectiveTo: null, employee: { companyId, deletedAt: null } },
    select: { employeeId: true, employee: { select: { reportingManagerId: true } } },
  });
  if (!members.some((m) => m.employee.reportingManagerId === headId)) return [];
  return members.map((m) => m.employeeId).filter((id) => id !== headId);
}

export async function learningScope(request: NextRequest, companyId: number, actor: PlatformActor, action: LearningAction): Promise<Scope> {
  const roleId = Number(request.headers.get('x-role-id')) || null;
  const rules = await prisma.learningRoleRule.findMany({ where: { companyId, action }, select: { who: true, roleId: true } }).catch(() => []);
  const anySaved = rules.length > 0 || (await prisma.learningRoleRule.count({ where: { companyId } }).catch(() => 0)) > 0;
  const self = await callerEmployeeId(companyId, actor);

  if (!anySaved) {
    if (await isLearningHrSide(request)) return { all: true };
    if ((action === 'REVIEW' || action === 'SIGN_OFF') && self) return { all: false, employeeIds: await directReports(companyId, self) };
    return { all: false, employeeIds: [] };
  }
  if (roleId && rules.some((r) => r.who === 'ROLE' && r.roleId === roleId)) return { all: true };
  const ids = new Set<number>();
  if (self && rules.some((r) => r.who === 'REPORTING_MANAGER')) for (const id of await directReports(companyId, self)) ids.add(id);
  if (self && rules.some((r) => r.who === 'DEPARTMENT_HEAD')) for (const id of await departmentOf(companyId, self)) ids.add(id);
  if (self) ids.delete(self);
  return { all: false, employeeIds: [...ids] };
}

export const inScope = (s: Scope, employeeId: number) => s.all || s.employeeIds.includes(employeeId);

/* ── Levels ─────────────────────────────────────────────────────────────── */

/** Raises an employee's skill to `levelId` (never lowers). Returns true when it moved. */
export async function raiseSkillLevel(companyId: number, employeeId: number, skillId: number, levelId: number): Promise<boolean> {
  const [target, current] = await Promise.all([
    prisma.skillLevel.findFirst({ where: { id: levelId, companyId }, select: { id: true, levelNumber: true } }),
    prisma.employeeSkillLevel.findUnique({
      where: { companyId_employeeId_skillId: { companyId, employeeId, skillId } },
      include: { currentLevel: { select: { levelNumber: true } } },
    }),
  ]);
  if (!target) return false;
  const now = new Date();
  if (current && current.currentLevel.levelNumber >= target.levelNumber) {
    // Reached again (e.g. a refresher): the validity starts over and an expiry flag clears.
    if (current.currentLevel.levelNumber === target.levelNumber) {
      await prisma.employeeSkillLevel.update({ where: { id: current.id }, data: { levelAchievedAt: now, expiredAt: null } });
    }
    return false;
  }
  await prisma.employeeSkillLevel.upsert({
    where: { companyId_employeeId_skillId: { companyId, employeeId, skillId } },
    update: { currentLevelId: target.id, levelAchievedAt: now, expiredAt: null },
    create: { companyId, employeeId, skillId, currentLevelId: target.id, levelAchievedAt: now },
  });
  await resolveTnaIfGapClosed(companyId, employeeId, 'SKILL', skillId).catch(() => 0);
  await issueSkillLevelCertificate(companyId, employeeId, skillId, target.id).catch((err) => {
    console.warn('[skillFlow] skill level certificate not issued', err);
    return null;
  });
  return true;
}

/**
 * A finished training's result. With score bands the score decides the level
 * (a higher score can reach above the training's "to" level; below the lowest
 * band nothing moves). Without bands the training's "to" level applies. A skill
 * that needs practical sign-off gets a PENDING sign-off for that level instead.
 */
export async function applyTrainingResult(input: {
  companyId: number; employeeId: number; skillId: number; scorePct: number | null; toLevelId: number | null;
  source: 'COURSE' | 'CLASSROOM'; sourceId: number; sourceTitle: string;
}): Promise<{ action: 'RAISED' | 'SIGN_OFF' | 'NONE'; levelId: number | null }> {
  const { companyId, employeeId, skillId } = input;
  const [skill, bands] = await Promise.all([
    prisma.skill.findFirst({ where: { id: skillId, companyId }, select: { practicalSignOff: true, practicalChecklistId: true } }),
    prisma.learningScoreBand.findMany({ where: { companyId, OR: [{ skillId: null }, { skillId }] }, select: { skillId: true, minScore: true, levelId: true } }).catch(() => []),
  ]);
  if (!skill) return { action: 'NONE', levelId: null };
  const use = bandsFor(bands.map((b) => ({ ...b, minScore: Number(b.minScore) })), skillId);
  const levelId = use.length && input.scorePct != null ? levelForScore(use, input.scorePct) : input.toLevelId;
  if (!levelId) return { action: 'NONE', levelId: null };

  if (skill.practicalSignOff) {
    const items = skill.practicalChecklistId
      ? await prisma.trainingChecklistItem.findMany({ where: { checklistId: skill.practicalChecklistId, deletedAt: null, isActive: true }, orderBy: { sortOrder: 'asc' }, select: { label: true, isMandatory: true } })
      : [];
    const open = await prisma.skillSignOff.findFirst({ where: { companyId, employeeId, skillId, status: 'PENDING' }, select: { id: true } });
    const data = {
      proposedLevelId: levelId, source: input.source, sourceId: input.sourceId, sourceTitle: input.sourceTitle.slice(0, 200),
      scorePct: input.scorePct, checklistJson: JSON.stringify(items.map((i) => ({ label: i.label, mandatory: i.isMandatory, done: false }))),
    };
    if (open) {
      await prisma.skillSignOff.update({ where: { id: open.id }, data });
    } else {
      const created = await prisma.skillSignOff.create({ data: { companyId, employeeId, skillId, ...data } });
      // The reporting manager and HR hear that a check is waiting (only for a new check).
      const [sk, cur, to] = await Promise.all([
        prisma.skill.findFirst({ where: { id: skillId, companyId }, select: { name: true } }),
        prisma.employeeSkillLevel.findUnique({ where: { companyId_employeeId_skillId: { companyId, employeeId, skillId } }, select: { currentLevel: { select: { levelNumber: true, name: true } } } }),
        prisma.skillLevel.findFirst({ where: { id: levelId, companyId }, select: { levelNumber: true, name: true } }),
      ]);
      notifySignOffDue(companyId, employeeId, created.id, {
        skill: sk?.name ?? 'Skill', training: input.sourceTitle, scorePct: input.scorePct,
        fromLevel: cur ? `L${cur.currentLevel.levelNumber} ${cur.currentLevel.name}` : 'not rated',
        toLevel: to ? `L${to.levelNumber} ${to.name}` : null,
      });
    }
    return { action: 'SIGN_OFF', levelId };
  }
  const moved = await raiseSkillLevel(companyId, employeeId, skillId, levelId);
  return { action: moved ? 'RAISED' : 'NONE', levelId };
}

/* ── Practical sign-off ─────────────────────────────────────────────────── */

export async function decideSignOff(companyId: number, scope: Scope, id: number, input: { pass: boolean; ticks: boolean[]; note: string | null; userId: number | null }) {
  const so = await prisma.skillSignOff.findFirst({ where: { id, companyId } });
  if (!so) return { error: 'Sign-off not found', status: 404 } as const;
  if (!inScope(scope, so.employeeId)) return { error: 'Not yours to sign off', status: 403 } as const;
  if (so.status !== 'PENDING') return { error: 'Already decided', status: 409 } as const;
  let items: Array<{ label: string; mandatory: boolean; done: boolean }> = [];
  try { items = JSON.parse(so.checklistJson ?? '[]'); } catch { /* none */ }
  items = items.map((it, i) => ({ ...it, done: !!input.ticks[i] }));
  if (input.pass && items.some((it) => it.mandatory && !it.done)) return { error: 'Tick every required item before passing', status: 400 } as const;
  if (!input.pass && !input.note?.trim()) return { error: 'Say what the employee should practise', status: 400 } as const;
  await prisma.skillSignOff.update({
    where: { id },
    data: { status: input.pass ? 'PASSED' : 'FAILED', checklistJson: JSON.stringify(items), note: input.note?.slice(0, 500) ?? null, decidedByUserId: input.userId, decidedAt: new Date() },
  });
  const raised = input.pass ? await raiseSkillLevel(companyId, so.employeeId, so.skillId, so.proposedLevelId) : false;
  return { ok: true, raised } as const;
}

/* ── Expiry ─────────────────────────────────────────────────────────────── */

/** True when a level reached at `achievedAt` has lapsed after `months` (pure, tested). */
export function expiryDue(achievedAt: Date, months: number, now: Date): boolean {
  const end = new Date(achievedAt);
  end.setMonth(end.getMonth() + months);
  return end <= now;
}

/** Hourly: lapse skill levels past their validity. Only levels reached since 28 Nov 2026 carry a date. */
export async function expireSkillLevels(now = new Date()): Promise<number> {
  const skills = await prisma.skill.findMany({ where: { deletedAt: null, validityMonths: { gt: 0 } }, select: { id: true, companyId: true, validityMonths: true, expiryAction: true } }).catch(() => []);
  let n = 0;
  for (const sk of skills) {
    const rows = await prisma.employeeSkillLevel.findMany({
      where: { companyId: sk.companyId, skillId: sk.id, deletedAt: null, expiredAt: null, levelAchievedAt: { not: null } },
      include: { currentLevel: { select: { levelNumber: true } } },
    });
    for (const r of rows) {
      if (!expiryDue(r.levelAchievedAt!, sk.validityMonths!, now)) continue;
      if (sk.expiryAction === 'FLAG') {
        await prisma.employeeSkillLevel.update({ where: { id: r.id }, data: { expiredAt: now } });
      } else {
        const lower = await prisma.skillLevel.findFirst({
          where: { companyId: sk.companyId, deletedAt: null, isActive: true, levelNumber: { lt: r.currentLevel.levelNumber } },
          orderBy: { levelNumber: 'desc' }, select: { id: true },
        });
        await prisma.employeeSkillLevel.update({ where: { id: r.id }, data: { expiredAt: now, ...(lower ? { currentLevelId: lower.id } : {}) } });
      }
      n += 1;
    }
  }
  return n;
}
