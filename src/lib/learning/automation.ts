/**
 * Learning automations that close the training loop (research ranking for
 * manufacturing / IT — docs/LEARNING_INDUSTRY_ENHANCEMENT_2026-11-16.md):
 *
 *   importLearningPreset   industry skill library, level scale, trainings, hours target
 *   createGapNeeds         skill-matrix gap        → training need (SKILL_GAP / COMPETENCY_GAP)
 *   createRecertNeeds      certificate expiring    → training need (REFRESHER); course certificate → course reopened
 *   createAppraisalNeeds   low appraisal rating    → training need (PERFORMANCE); linked KPI / competency → skill gap + course (Phase 7)
 *   addNeedsToPlan         approved needs          → yearly plan lines (needs → PLANNED)
 *   scheduleFromPlanLine   approved plan line      → training session + approved nominations
 *   skillCoverage          qualified people per skill vs target (cross-training)
 *
 * Every creator is idempotent: it skips an item that already has an open need
 * (or, for plan / schedule, one already linked), so a button can be pressed twice.
 */

import { prisma } from '@/lib/prisma';
import { LEARNING_PRESETS, type LearningIndustry } from './industryLibrary';
import { notifyTrainingScheduled } from './shared';
import { notifyCourseEvent } from './courseNotify';

const OPEN_NEED_STATUSES = ['DRAFT', 'SUBMITTED', 'PENDING', 'APPROVED', 'RETURNED', 'PLANNED'];

// ── Industry preset import ───────────────────────────────────────────────────
export interface PresetImportOptions {
  /** track key → departmentId to attach the requirement to (null / missing = skills only). */
  departmentMap: Record<string, number | null>;
  setHoursTarget: boolean;
}

export async function importLearningPreset(companyId: number, industry: LearningIndustry, opts: PresetImportOptions) {
  const preset = LEARNING_PRESETS[industry];
  const out = { levelsCreated: 0, skillsCreated: 0, requirementsCreated: 0, programsCreated: 0, hoursTargetSet: null as number | null, usedExistingScale: false };

  // Level scale: reuse the company's scale when it has one, else create the preset's.
  let levels = await prisma.skillLevel.findMany({ where: { companyId, deletedAt: null, isActive: true }, orderBy: { levelNumber: 'asc' } });
  if (levels.length === 0) {
    for (const l of preset.levels) {
      await prisma.skillLevel.create({ data: { companyId, levelNumber: l.levelNumber, name: l.name, description: l.description } });
      out.levelsCreated += 1;
    }
    levels = await prisma.skillLevel.findMany({ where: { companyId, deletedAt: null, isActive: true }, orderBy: { levelNumber: 'asc' } });
  } else {
    out.usedExistingScale = true;
  }
  const levelFor = (n: number) => [...levels].reverse().find((l) => l.levelNumber <= n) ?? levels[levels.length - 1];

  const skillIdByCode = new Map<string, number>();
  for (const track of preset.tracks) {
    const deptId = opts.departmentMap[track.key] ?? null;
    const required = levelFor(track.requiredLevel);
    for (const sk of track.skills) {
      let skill = await prisma.skill.findFirst({ where: { companyId, code: sk.code, deletedAt: null }, select: { id: true } });
      if (!skill) {
        skill = await prisma.skill.create({ data: { companyId, code: sk.code, name: sk.name, category: sk.category, description: `${preset.label} · ${track.label}` }, select: { id: true } });
        out.skillsCreated += 1;
      }
      skillIdByCode.set(sk.code, skill.id);
      if (deptId && required) {
        const exists = await prisma.skillRequirement.findFirst({
          where: { companyId, skillId: skill.id, departmentId: deptId, designationId: null, gradeId: null, jobRole: null, deletedAt: null },
          select: { id: true },
        });
        if (!exists) {
          await prisma.skillRequirement.create({ data: { companyId, skillId: skill.id, departmentId: deptId, requiredLevelId: required.id } });
          out.requirementsCreated += 1;
        }
      }
    }
  }

  for (const p of preset.programs) {
    const exists = await prisma.trainingProgram.findFirst({ where: { companyId, code: p.code, deletedAt: null }, select: { id: true } });
    if (exists) continue;
    await prisma.trainingProgram.create({
      data: {
        companyId,
        code: p.code,
        name: p.name.slice(0, 100),
        category: preset.label,
        type: p.type,
        targetAudience: p.audience,
        method: p.method,
        duration: p.durationHours,
        durationUnit: 'HOURS',
        validityMonths: p.validityMonths,
        refresherFrequency: p.validityMonths ? `${p.validityMonths} months` : null,
        isMandatory: p.isMandatory,
        certificationRequired: p.certificationRequired,
        assessmentRequired: p.assessmentRequired,
        skillId: p.skillCode ? skillIdByCode.get(p.skillCode) ?? null : null,
      },
    });
    out.programsCreated += 1;
  }

  if (opts.setHoursTarget) {
    const policy = await prisma.trainingPolicy.findFirst({ where: { companyId, isActive: true, deletedAt: null }, orderBy: { id: 'desc' }, select: { id: true } });
    if (policy) {
      await prisma.trainingPolicy.update({ where: { id: policy.id }, data: { minTrainingHoursPerYear: preset.hoursPerYear } });
      out.hoursTargetSet = preset.hoursPerYear;
    }
  }
  return out;
}

// ── Gap → training need ──────────────────────────────────────────────────────
export interface GapItem {
  employeeId: number;
  itemType: 'SKILL' | 'COMPETENCY';
  itemId: number;
  currentLevelId: number | null;
  requiredLevelId: number;
  gap: number;
}

export async function createGapNeeds(companyId: number, items: GapItem[]) {
  const out = { created: 0, skippedOpen: 0, skippedInvalid: 0, withProgram: 0 };
  const year = new Date().getFullYear();
  for (const it of items) {
    if (!(it.gap > 0)) { out.skippedInvalid += 1; continue; }
    const isSkill = it.itemType === 'SKILL';
    const [emp, item, open] = await Promise.all([
      prisma.employee.findFirst({ where: { id: it.employeeId, companyId, deletedAt: null }, select: { id: true } }),
      isSkill
        ? prisma.skill.findFirst({ where: { id: it.itemId, companyId, deletedAt: null }, select: { id: true, name: true } })
        : prisma.competency.findFirst({ where: { id: it.itemId, companyId, deletedAt: null }, select: { id: true, name: true } }),
      prisma.trainingNeedRequest.findFirst({
        where: { companyId, employeeId: it.employeeId, deletedAt: null, status: { in: OPEN_NEED_STATUSES }, ...(isSkill ? { skillId: it.itemId } : { competencyId: it.itemId }) },
        select: { id: true },
      }),
    ]);
    if (!emp || !item) { out.skippedInvalid += 1; continue; }
    if (open) { out.skippedOpen += 1; continue; }
    const program = await prisma.trainingProgram.findFirst({
      where: { companyId, deletedAt: null, isActive: true, ...(isSkill ? { skillId: it.itemId } : { competencyId: it.itemId }) },
      select: { id: true },
      orderBy: { id: 'asc' },
    });
    if (program) out.withProgram += 1;
    await prisma.trainingNeedRequest.create({
      data: {
        companyId,
        employeeId: it.employeeId,
        source: isSkill ? 'SKILL_GAP' : 'COMPETENCY_GAP',
        ...(isSkill ? { skillId: it.itemId } : { competencyId: it.itemId }),
        trainingProgramId: program?.id ?? null,
        currentLevelId: it.currentLevelId,
        requiredLevelId: it.requiredLevelId,
        gapLevel: it.gap >= 2 ? 'CRITICAL' : 'OPEN',
        priority: it.gap >= 2 ? 'HIGH' : 'MEDIUM',
        status: 'SUBMITTED',
        reason: `Skill matrix gap of ${it.gap} level${it.gap === 1 ? '' : 's'} in ${item.name}`,
        tnaYear: year,
        category: 'Skill gap',
        proposedMethod: 'OJT / classroom',
      },
    });
    out.created += 1;
  }
  return out;
}

// ── Certificate expiry → re-training need ────────────────────────────────────
export async function createRecertNeeds(companyId: number, withinDays: number) {
  const now = new Date();
  const until = new Date(now.getTime() + withinDays * 86_400_000);
  const certs = await prisma.trainingCertificate.findMany({
    where: { companyId, deletedAt: null, isActive: true, expiryDate: { lte: until }, trainingProgramId: { not: null } },
    select: { id: true, employeeId: true, trainingProgramId: true, certificateNumber: true, expiryDate: true },
  });
  const out = { checked: certs.length, created: 0, skippedOpen: 0 };
  for (const c of certs) {
    const ref = `CERT-${c.id}`;
    const open = await prisma.trainingNeedRequest.findFirst({
      where: {
        companyId, deletedAt: null, employeeId: c.employeeId, status: { in: OPEN_NEED_STATUSES },
        OR: [{ tnaReference: ref }, { trainingProgramId: c.trainingProgramId, source: 'REFRESHER' }],
      },
      select: { id: true },
    });
    if (open) { out.skippedOpen += 1; continue; }
    const expired = c.expiryDate != null && c.expiryDate < now;
    await prisma.trainingNeedRequest.create({
      data: {
        companyId,
        employeeId: c.employeeId,
        trainingProgramId: c.trainingProgramId,
        source: 'REFRESHER',
        isMandatory: true,
        priority: expired ? 'CRITICAL' : 'HIGH',
        status: 'SUBMITTED',
        tnaReference: ref,
        tnaYear: now.getFullYear(),
        category: 'Re-qualification',
        targetDate: c.expiryDate,
        reason: `Certificate ${c.certificateNumber} ${expired ? 'expired' : 'expires'} on ${c.expiryDate?.toISOString().slice(0, 10)} — re-qualification due`,
      },
    });
    out.created += 1;
  }
  const courses = await reassignExpiringCourses(companyId, now, until);
  return { ...out, checked: out.checked + courses.checked, coursesReassigned: courses.reassigned };
}

/**
 * E-learning certificates have no training program, so they can't become a
 * program-based need. The re-training for a course is the course itself: the
 * learner's completed enrolment is reopened (progress cleared, due by the
 * certificate's expiry, or today if it has already expired), so it shows again
 * in My Courses, and finishing it issues a fresh certificate. The old
 * certificate and the training-history row stay. Unlinking the old certificate
 * from the enrolment keeps a second run from reopening it again.
 */
async function reassignExpiringCourses(companyId: number, now: Date, until: Date) {
  const enrollments = await prisma.courseEnrollment.findMany({
    where: { companyId, status: 'COMPLETED', certificateId: { not: null }, course: { status: 'PUBLISHED', deletedAt: null } },
    select: { id: true, certificateId: true, employeeId: true, courseId: true },
  });
  const out = { checked: 0, reassigned: 0 };
  if (enrollments.length === 0) return out;
  const certs = await prisma.trainingCertificate.findMany({
    where: {
      companyId, deletedAt: null, isActive: true, expiryDate: { lte: until },
      id: { in: enrollments.map((e) => e.certificateId as number) },
    },
    select: { id: true, expiryDate: true },
  });
  const expiryById = new Map(certs.map((c) => [c.id, c.expiryDate]));
  const today = new Date(now.toISOString().slice(0, 10));
  for (const e of enrollments) {
    if (!expiryById.has(e.certificateId as number)) continue;
    out.checked += 1;
    const expiry = expiryById.get(e.certificateId as number) ?? null;
    const dueDate = expiry && expiry > today ? expiry : today;
    await prisma.$transaction([
      prisma.courseModuleProgress.updateMany({ where: { enrollmentId: e.id }, data: { completedAt: null, score: null, attempts: 0 } }),
      prisma.courseEnrollment.update({
        where: { id: e.id },
        data: { status: 'ENROLLED', progressPct: 0, startedAt: null, completedAt: null, certificateId: null, dueDate },
      }),
    ]);
    notifyCourseEvent(companyId, 'COURSE_RECERT_DUE', { employeeIds: [e.employeeId], courseId: e.courseId, dueDate });
    out.reassigned += 1;
  }
  return out;
}

// ── Appraisal → training need ────────────────────────────────────────────────
/**
 * After a goal set is COMPLETED: every competency rated 2 or lower and every
 * KPI below 60% achievement becomes a PERFORMANCE training need for the
 * manager / HR to review. Never throws (called after the appraisal is saved).
 */
export async function createAppraisalNeeds(companyId: number, goalSetId: number): Promise<number> {
  try {
    const set = await prisma.employeeGoalSet.findFirst({
      where: { id: goalSetId, companyId, status: 'COMPLETED' },
      select: {
        id: true, employeeId: true, cycle: { select: { code: true } },
        competencies: { select: { code: true, name: true, selfRating: true, managerRating: true, reviewerRating: true } },
        kras: { select: { kpis: { select: { achievementPct: true, kpi: { select: { code: true, name: true } } } } } },
      },
    });
    if (!set) return 0;
    const weak: Array<{ ref: string; text: string; type: 'KPI' | 'COMPETENCY'; code: string }> = [];
    for (const c of set.competencies) {
      const r = c.reviewerRating ?? c.managerRating ?? c.selfRating;
      if (r != null && Number(r) <= 2) weak.push({ ref: `PMS-${set.id}-C-${c.code}`, text: `${c.name} rated ${Number(r)}/5`, type: 'COMPETENCY', code: c.code });
    }
    for (const kra of set.kras) for (const k of kra.kpis) {
      if (k.achievementPct != null && Number(k.achievementPct) < 60) {
        weak.push({ ref: `PMS-${set.id}-K-${k.kpi.code}`, text: `${k.kpi.name} at ${Number(k.achievementPct)}% of target`, type: 'KPI', code: k.kpi.code });
      }
    }
    if (!weak.length) return 0;

    // Phase 7: weak items mapped to a skill level (Masters → Learning → Performance Link)
    // become skill gaps — skill, current → required level, best program, suggested course.
    const { performanceLinks, linkFor } = await import('./performanceLink');
    const { bestTraining, autoAssignSettings } = await import('./skillGaps');
    const links = await performanceLinks(companyId);
    const [levels, mine, programs, courses, auto] = links.length
      ? await Promise.all([
          prisma.skillLevel.findMany({ where: { companyId, deletedAt: null }, select: { id: true, levelNumber: true } }),
          prisma.employeeSkillLevel.findMany({ where: { companyId, employeeId: set.employeeId, deletedAt: null }, select: { skillId: true, currentLevelId: true } }),
          prisma.trainingProgram.findMany({ where: { companyId, deletedAt: null, isActive: true, skillId: { not: null }, toLevelId: { not: null } }, select: { id: true, name: true, skillId: true, fromLevelId: true, toLevelId: true } }),
          prisma.course.findMany({ where: { companyId, deletedAt: null, status: 'PUBLISHED', skillId: { not: null }, skillLevelOnCompletionId: { not: null } }, select: { id: true, title: true, skillId: true, skillFromLevelId: true, skillLevelOnCompletionId: true } }),
          autoAssignSettings(companyId),
        ])
      : [[], [], [], [], null] as const;
    const num = new Map(levels.map((l) => [l.id, l.levelNumber]));
    const held = new Map(mine.map((m) => [m.skillId, m.currentLevelId]));
    const toCourse: Array<{ courseId: number; title: string }> = [];

    let created = 0;
    for (const w of weak) {
      const ref = w.ref.slice(0, 50);
      const exists = await prisma.trainingNeedRequest.findFirst({ where: { companyId, employeeId: set.employeeId, tnaReference: ref, deletedAt: null }, select: { id: true } });
      if (exists) continue;
      const link = linkFor(links, w.type, w.code);
      const curId = link ? held.get(link.skillId) ?? null : null;
      const cur = curId ? num.get(curId) ?? 0 : 0;
      const req = link ? num.get(link.levelId) ?? 0 : 0;
      const skillGap = !!link && req > cur;
      let programId: number | null = null;
      let suggestion = '';
      if (skillGap && link) {
        const program = bestTraining(programs.filter((p) => p.skillId === link.skillId).map((p) => ({ ...p, fromLevel: p.fromLevelId ? num.get(p.fromLevelId) ?? null : null, toLevel: num.get(p.toLevelId!) ?? 0 })), cur);
        const course = bestTraining(courses.filter((c) => c.skillId === link.skillId).map((c) => ({ ...c, fromLevel: c.skillFromLevelId ? num.get(c.skillFromLevelId) ?? null : null, toLevel: num.get(c.skillLevelOnCompletionId!) ?? 0 })), cur);
        programId = program?.id ?? null;
        if (course) {
          suggestion = ` — suggested course: ${course.title}`;
          if (auto?.enabled) toCourse.push({ courseId: course.id, title: course.title });
        } else if (program) suggestion = ` — suggested program: ${program.name}`;
      }
      await prisma.trainingNeedRequest.create({
        data: {
          companyId,
          employeeId: set.employeeId,
          source: 'PERFORMANCE',
          priority: 'MEDIUM',
          status: 'SUBMITTED',
          tnaReference: ref,
          tnaYear: new Date().getFullYear(),
          category: 'Appraisal',
          reason: `Appraisal ${set.cycle.code}: ${w.text}${suggestion}`.slice(0, 500),
          ...(skillGap && link ? { skillId: link.skillId, currentLevelId: curId, requiredLevelId: link.levelId, trainingProgramId: programId } : {}),
        },
      });
      created += 1;
    }
    // Auto-assign on: the suggested online course is assigned now (same as a skill-matrix gap).
    if (toCourse.length && auto?.enabled) {
      const { enrollEmployees } = await import('./courses');
      const dueDate = new Date(Date.now() + auto.dueDays * 86_400_000);
      for (const c of new Map(toCourse.map((x) => [x.courseId, x])).values()) {
        const { newEmployeeIds } = await enrollEmployees(companyId, [c.courseId], [set.employeeId], { source: 'ASSIGNED', dueDate, assignedByUserId: null });
        if (newEmployeeIds.length) notifyCourseEvent(companyId, 'COURSE_ASSIGNED', { employeeIds: newEmployeeIds, courseId: c.courseId, dueDate });
      }
    }
    return created;
  } catch (err) {
    console.warn('[learning] appraisal → training need failed', (err as Error).message);
    return 0;
  }
}

// ── Approved needs → plan lines ──────────────────────────────────────────────
export async function approvedUnplannedNeeds(companyId: number) {
  const needs = await prisma.trainingNeedRequest.findMany({
    where: { companyId, deletedAt: null, status: 'APPROVED', trainingProgramId: { not: null } },
    select: { id: true, employeeId: true, trainingProgramId: true, priority: true, isMandatory: true },
  });
  const programs = await prisma.trainingProgram.findMany({
    where: { id: { in: [...new Set(needs.map((n) => n.trainingProgramId!))] } },
    select: { id: true, name: true, estimatedCost: true, duration: true, durationUnit: true, method: true },
  });
  const byProgram = new Map(programs.map((p) => [p.id, p]));
  const groups = new Map<number, { program: (typeof programs)[number]; needIds: number[]; employeeIds: number[]; mandatory: boolean; high: boolean }>();
  for (const n of needs) {
    const program = byProgram.get(n.trainingProgramId!);
    if (!program) continue;
    const g = groups.get(program.id) ?? { program, needIds: [], employeeIds: [], mandatory: false, high: false };
    g.needIds.push(n.id);
    if (!g.employeeIds.includes(n.employeeId)) g.employeeIds.push(n.employeeId);
    g.mandatory ||= n.isMandatory;
    g.high ||= n.priority === 'HIGH' || n.priority === 'CRITICAL';
    groups.set(program.id, g);
  }
  return [...groups.values()];
}

/**
 * Approved needs that name no training program yet — the yearly plan cannot
 * group them, so HR picks the program there. `suggestedProgramId` is an active
 * program for the same skill / competency, when there is one.
 */
export async function approvedNeedsWithoutProgram(companyId: number) {
  const needs = await prisma.trainingNeedRequest.findMany({
    where: { companyId, deletedAt: null, status: 'APPROVED', trainingProgramId: null },
    select: { id: true, employeeId: true, skillId: true, competencyId: true, reason: true, priority: true },
    orderBy: { id: 'asc' },
  });
  if (!needs.length) return [];
  const ids = (key: 'employeeId' | 'skillId' | 'competencyId') => [...new Set(needs.map((n) => n[key]).filter((x): x is number => x != null))];
  const [employees, skills, competencies, programs] = await Promise.all([
    prisma.employee.findMany({ where: { companyId, id: { in: ids('employeeId') } }, select: { id: true, firstName: true, lastName: true, employeeCode: true } }),
    prisma.skill.findMany({ where: { companyId, id: { in: ids('skillId') } }, select: { id: true, name: true } }),
    prisma.competency.findMany({ where: { companyId, id: { in: ids('competencyId') } }, select: { id: true, name: true } }),
    prisma.trainingProgram.findMany({ where: { companyId, deletedAt: null, isActive: true }, select: { id: true, skillId: true, competencyId: true } }),
  ]);
  return needs.map((n) => {
    const e = employees.find((x) => x.id === n.employeeId);
    const match = programs.find((p) => (n.skillId != null && p.skillId === n.skillId) || (n.competencyId != null && p.competencyId === n.competencyId));
    return {
      needId: n.id,
      employee: e ? `${[e.firstName, e.lastName].filter(Boolean).join(' ')} (${e.employeeCode})` : `#${n.employeeId}`,
      item: skills.find((s) => s.id === n.skillId)?.name ?? competencies.find((c) => c.id === n.competencyId)?.name ?? null,
      reason: n.reason,
      priority: n.priority,
      suggestedProgramId: match?.id ?? null,
    };
  });
}

/** Gives an approved, program-less need its training program. */
export async function setNeedProgram(companyId: number, needId: number, programId: number) {
  const program = await prisma.trainingProgram.findFirst({ where: { id: programId, companyId, deletedAt: null }, select: { id: true } });
  if (!program) return { error: 'Training program not found' as const };
  const done = await prisma.trainingNeedRequest.updateMany({
    where: { id: needId, companyId, deletedAt: null, status: 'APPROVED', trainingProgramId: null },
    data: { trainingProgramId: program.id },
  });
  return done.count ? { updated: true as const } : { error: 'This need is no longer waiting for a program' as const };
}

export async function addNeedsToPlan(companyId: number, planId: number, plannedMonth: number, programIds: number[] | null) {
  const plan = await prisma.trainingPlan.findFirst({ where: { id: planId, companyId, deletedAt: null }, select: { id: true, status: true } });
  if (!plan) return { error: 'Plan not found' as const };
  if (!['DRAFT', 'RETURNED'].includes(plan.status)) return { error: `Lines can only be added to a Draft or Returned plan (this one is ${plan.status})` as const };
  const groups = (await approvedUnplannedNeeds(companyId)).filter((g) => !programIds || programIds.includes(g.program.id));
  let lines = 0;
  let needs = 0;
  for (const g of groups) {
    const perHead = g.program.estimatedCost != null ? Number(g.program.estimatedCost) : null;
    await prisma.$transaction([
      prisma.trainingPlanLine.create({
        data: {
          companyId,
          trainingPlanId: planId,
          trainingProgramId: g.program.id,
          plannedMonth,
          trainingMethod: g.program.method,
          duration: g.program.duration,
          durationUnit: g.program.durationUnit,
          participantCount: g.employeeIds.length,
          targetEmployeeIds: JSON.stringify(g.employeeIds),
          estimatedCost: perHead != null ? perHead * g.employeeIds.length : null,
          priority: g.high ? 'HIGH' : 'MEDIUM',
          isMandatory: g.mandatory,
          status: 'DRAFT',
          tnaReference: `TNA:${g.needIds.join(',')}`.slice(0, 100),
          expectedOutcome: 'Close the skill / re-qualification gaps raised in the training needs',
        },
      }),
      prisma.trainingNeedRequest.updateMany({ where: { id: { in: g.needIds }, companyId }, data: { status: 'PLANNED' } }),
    ]);
    lines += 1;
    needs += g.needIds.length;
  }
  return { lines, needs };
}

// ── Plan line → session + nominations ────────────────────────────────────────
export function parseEmployeeIds(raw: string | null | undefined): number[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    if (Array.isArray(v)) return v.map(Number).filter((n) => Number.isInteger(n) && n > 0);
  } catch { /* comma list */ }
  return raw.split(',').map((x) => Number(x.trim())).filter((n) => Number.isInteger(n) && n > 0);
}

export async function scheduleFromPlanLine(
  companyId: number,
  lineId: number,
  input: { scheduledDate: Date; startTime: string | null; endTime: string | null; trainerId: number | null; venueId: number | null; userId: number | null },
) {
  const line = await prisma.trainingPlanLine.findFirst({
    where: { id: lineId, companyId, deletedAt: null },
    include: { trainingPlan: { select: { status: true } }, trainingProgram: true },
  });
  if (!line) return { error: 'Plan line not found' as const };
  if (line.trainingPlan.status !== 'APPROVED') return { error: 'The yearly plan must be Approved before its lines are scheduled' as const };
  const already = await prisma.trainingSchedule.findFirst({ where: { companyId, trainingPlanLineId: lineId, deletedAt: null, status: { not: 'CANCELLED' } }, select: { id: true } });
  if (already) return { error: 'This plan line already has a session — open it in the Training Calendar' as const };

  const employees = parseEmployeeIds(line.targetEmployeeIds);
  const p = line.trainingProgram;
  const schedule = await prisma.trainingSchedule.create({
    data: {
      companyId,
      trainingPlanLineId: line.id,
      trainingProgramId: line.trainingProgramId,
      title: p.name,
      scheduledDate: input.scheduledDate,
      startTime: input.startTime,
      endTime: input.endTime,
      duration: line.duration ?? p.duration,
      durationUnit: line.durationUnit ?? p.durationUnit ?? 'HOURS',
      method: line.trainingMethod ?? p.method,
      trainerId: input.trainerId ?? line.trainerId,
      venueId: input.venueId,
      maxParticipants: Math.max(employees.length, line.participantCount ?? 0) || null,
      targetEmployeeIds: employees.length ? JSON.stringify(employees) : null,
      assessmentRequired: p.assessmentRequired,
      certificationRequired: p.certificationRequired,
      status: 'SCHEDULED',
    },
  });
  // The people came from approved training needs, so their nominations start Approved.
  const nominatedIds: number[] = [];
  for (const employeeId of employees) {
    const dup = await prisma.trainingNomination.findFirst({ where: { companyId, trainingScheduleId: schedule.id, employeeId }, select: { id: true } });
    if (dup) continue;
    await prisma.trainingNomination.create({
      data: {
        companyId, trainingScheduleId: schedule.id, employeeId, reason: 'TRAINING_PLAN', priority: line.priority ?? 'MEDIUM',
        status: 'APPROVED', approvedByUserId: input.userId, approvedAt: new Date(),
      },
    });
    nominatedIds.push(employeeId);
  }
  const nominated = nominatedIds.length;
  await prisma.trainingPlanLine.update({ where: { id: line.id }, data: { status: 'SCHEDULED' } });
  // Each nominee gets the session's date, time and venue.
  notifyTrainingScheduled(companyId, schedule.id, nominatedIds);
  return { scheduleId: schedule.id, nominated };
}

// ── Cross-training coverage ──────────────────────────────────────────────────
export async function skillCoverage(companyId: number, opts: { departmentId: number | null; qualifiedLevel: number; trainerLevel: number; target: number; teamOfEmployeeId?: number | null }) {
  const skills = await prisma.skill.findMany({ where: { companyId, deletedAt: null, isActive: true }, select: { id: true, code: true, name: true, category: true }, orderBy: { name: 'asc' } });
  // EmployeeSkillLevel has no Employee relation — resolve the (active, optionally department) employees first.
  const employees = await prisma.employee.findMany({
    where: {
      companyId,
      deletedAt: null,
      ...(opts.departmentId ? { jobInfos: { some: { effectiveTo: null, departmentId: opts.departmentId } } } : {}),
      // A reporting manager sees coverage across their own direct reports.
      ...(opts.teamOfEmployeeId !== undefined ? { reportingManagerId: opts.teamOfEmployeeId ?? -1 } : {}),
    },
    select: { id: true },
  });
  const levels = await prisma.employeeSkillLevel.findMany({
    where: { companyId, deletedAt: null, isActive: true, employeeId: { in: employees.map((e) => e.id) } },
    select: { skillId: true, employeeId: true, currentLevel: { select: { levelNumber: true } } },
  });
  const reqs = await prisma.skillRequirement.findMany({
    where: { companyId, deletedAt: null, isActive: true, ...(opts.departmentId && opts.teamOfEmployeeId === undefined ? { departmentId: opts.departmentId } : {}) },
    select: { skillId: true },
  });
  const required = new Set(reqs.map((r) => r.skillId));
  const rows = skills.map((sk) => {
    const lv = levels.filter((l) => l.skillId === sk.id);
    const qualified = lv.filter((l) => l.currentLevel.levelNumber >= opts.qualifiedLevel).length;
    const trainers = lv.filter((l) => l.currentLevel.levelNumber >= opts.trainerLevel).length;
    const learning = lv.filter((l) => l.currentLevel.levelNumber < opts.qualifiedLevel).length;
    const flags: string[] = [];
    if (qualified <= 1) flags.push(qualified === 0 ? 'NOBODY_QUALIFIED' : 'SINGLE_POINT');
    else if (qualified < opts.target) flags.push('BELOW_TARGET');
    if (trainers === 0) flags.push('NO_TRAINER');
    return { skillId: sk.id, code: sk.code, name: sk.name, category: sk.category, required: required.has(sk.id), rated: lv.length, qualified, trainers, learning, flags };
  }).filter((r) => r.rated > 0 || r.required);
  return {
    rows,
    summary: {
      skills: rows.length,
      atTarget: rows.filter((r) => r.qualified >= opts.target).length,
      singlePoint: rows.filter((r) => r.flags.includes('SINGLE_POINT') || r.flags.includes('NOBODY_QUALIFIED')).length,
      noTrainer: rows.filter((r) => r.flags.includes('NO_TRAINER')).length,
    },
  };
}
