/**
 * Learning home (Online Learning BRD §6 "Learning home"): everything the
 * employee's learning start page shows, in one read.
 *
 *   - welcome + the next step (the course and lesson to continue)
 *   - learning paths with completion % and time left
 *   - courses in progress / to start, with due dates
 *   - available courses (published, not yet joined)
 *   - weekly learning hours, last 8 weeks (video actually played + time in tests)
 *   - upcoming schedule: classroom sessions they are nominated for + course due dates
 *   - goals from Performance: the latest goal sheet's KRAs and KPIs
 *   - summary cards (2026-11-28 "Idea B"): active courses + average %, skill
 *     have/need dots, best test score this month, learning streak, main skill,
 *     pending practical checks in the schedule
 */

import { prisma } from '@/lib/prisma';
import { istDay } from './courseRepeat';
import { skillRowsFor } from './skillGaps';

const DAY = 86_400_000;
const WEEKS = 8;
const IST_OFFSET_MS = 330 * 60_000;

/** Monday of the (India-time) week a day falls in. */
function weekStart(day: Date): Date {
  const dow = (day.getUTCDay() + 6) % 7; // Monday = 0
  return new Date(day.getTime() - dow * DAY);
}

/* ── Pure helpers (unit-tested: tests/unit/learning-home-helpers.test.ts) ── */

const dayKey = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Days in a row with learning (seconds > 0), counting back from today. Today
 * may still be empty — then the run ending yesterday counts. `today` is an
 * India-time day (istDay), as CourseLearningDay.day is.
 */
export function learningStreak(days: Array<{ day: Date; seconds: number }>, today: Date): number {
  const active = new Set(days.filter((d) => d.seconds > 0).map((d) => dayKey(d.day)));
  let t = active.has(dayKey(today)) ? today.getTime() : today.getTime() - DAY;
  let streak = 0;
  while (active.has(dayKey(new Date(t)))) { streak += 1; t -= DAY; }
  return streak;
}

/** Learning seconds from Monday of today's (India-time) week to today. */
export function secondsThisWeek(days: Array<{ day: Date; seconds: number }>, today: Date): number {
  const from = weekStart(today).getTime();
  return days.reduce((s, d) => (d.day.getTime() >= from && d.day.getTime() <= today.getTime() ? s + Math.max(0, d.seconds) : s), 0);
}

/** The instant the current India-time month began (1st, 00:00 IST), as a UTC Date. */
export function istMonthStart(now: Date): Date {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), 1) - IST_OFFSET_MS);
}

/** Highest score among submitted attempts on or after `from`; null when there are none. */
export function bestScore(attempts: Array<{ scorePct: number | { toString(): string }; submittedAt: Date | null }>, from: Date): number | null {
  let best: number | null = null;
  for (const a of attempts) {
    if (!a.submittedAt || a.submittedAt < from) continue;
    const v = Number(a.scorePct);
    if (Number.isFinite(v) && (best === null || v > best)) best = v;
  }
  return best === null ? null : Math.round(best * 10) / 10;
}

/** Same meaning as the Skill Grid circles: met / 1 level short / 2+ short / not rated. */
export type SkillTone = 'met' | 'open' | 'critical' | 'none';
export function skillTone(r: { currentLevelId: number | null; gap: number }): SkillTone {
  if (r.currentLevelId == null) return 'none';
  return r.gap <= 0 ? 'met' : r.gap === 1 ? 'open' : 'critical';
}

interface SkillReq { skillId: number; skillName: string; currentLevelId: number | null; currentLevel: number; currentName: string | null; requiredLevel: number; gap: number }

/** Up to `max` job skills as have/need dots, biggest gap first. */
export function skillDots(rows: SkillReq[], max = 4) {
  return [...rows]
    .sort((a, b) => b.gap - a.gap || a.skillName.localeCompare(b.skillName))
    .slice(0, max)
    .map((r) => ({ skillId: r.skillId, name: r.skillName, have: r.currentLevelId == null ? null : r.currentLevel, need: r.requiredLevel, tone: skillTone(r) }));
}

/**
 * The skill shown in the welcome chip: the job-required skill with the largest
 * gap; with no gap, the employee's highest-level skill (job or other); null when
 * they have neither.
 */
export function pickMainSkill(
  required: SkillReq[],
  others: Array<{ skillId: number; skillName: string; level: number; levelName: string | null; expired?: boolean }>,
): { skillId: number; name: string; level: number | null; levelName: string | null } | null {
  const gaps = required.filter((r) => r.gap > 0).sort((a, b) => b.gap - a.gap || a.skillName.localeCompare(b.skillName));
  if (gaps[0]) return { skillId: gaps[0].skillId, name: gaps[0].skillName, level: gaps[0].currentLevelId == null ? null : gaps[0].currentLevel, levelName: gaps[0].currentName };
  const held = [
    ...required.filter((r) => r.currentLevelId != null && r.currentLevel > 0).map((r) => ({ skillId: r.skillId, skillName: r.skillName, level: r.currentLevel, levelName: r.currentName })),
    ...others.filter((o) => o.level > 0 && !o.expired),
  ].sort((a, b) => b.level - a.level || a.skillName.localeCompare(b.skillName));
  return held[0] ? { skillId: held[0].skillId, name: held[0].skillName, level: held[0].level, levelName: held[0].levelName } : null;
}

export async function learningHome(companyId: number, employeeId: number, now = new Date()) {
  const today = istDay(now);
  const firstWeek = new Date(weekStart(today).getTime() - (WEEKS - 1) * 7 * DAY);

  const monthStart = istMonthStart(now);
  const [employee, enrollments, catalogue, days, nominations, goalSet, skillRows, heldSkills, levels, attempts, signOffs] = await Promise.all([
    prisma.employee.findFirst({ where: { id: employeeId, companyId }, select: { firstName: true } }),
    prisma.courseEnrollment.findMany({
      where: { companyId, employeeId, status: { not: 'CANCELLED' } },
      include: {
        course: { select: { id: true, title: true, category: true, level: true, estimatedMinutes: true, isMandatory: true, modules: { orderBy: { sortOrder: 'asc' }, select: { id: true, title: true, contentType: true, url: true } } } },
        progress: { select: { moduleId: true, completedAt: true } },
      },
      orderBy: [{ dueDate: 'asc' }, { createdAt: 'desc' }],
    }),
    prisma.course.findMany({
      where: { companyId, deletedAt: null, status: 'PUBLISHED', enrollments: { none: { employeeId, status: { not: 'CANCELLED' } } } },
      orderBy: [{ isMandatory: 'desc' }, { title: 'asc' }],
      take: 6,
      select: {
        id: true, title: true, description: true, category: true, level: true, estimatedMinutes: true, isMandatory: true, _count: { select: { modules: true } },
        modules: { where: { contentType: 'VIDEO' }, orderBy: { sortOrder: 'asc' }, take: 1, select: { url: true } },
      },
    }),
    prisma.courseLearningDay.findMany({ where: { companyId, employeeId, day: { gte: new Date(Math.min(firstWeek.getTime(), today.getTime() - 120 * DAY)) } }, select: { day: true, seconds: true } }),
    prisma.trainingNomination.findMany({
      where: { companyId, employeeId, deletedAt: null, status: { in: ['APPROVED', 'NOMINATED'] } },
      select: { trainingScheduleId: true, status: true },
    }),
    prisma.employeeGoalSet.findFirst({
      where: { companyId, employeeId },
      orderBy: { updatedAt: 'desc' },
      select: {
        status: true,
        cycle: { select: { name: true } },
        kras: { select: { kraName: true, kpis: { select: { description: true, target: true, unit: true }, take: 3 } }, take: 5 },
      },
    }),
    // Skills: the same source as /ess/my-skills. A skill-table problem must not take the whole home down.
    skillRowsFor(companyId, [employeeId]).catch(() => []),
    prisma.employeeSkillLevel.findMany({ where: { companyId, employeeId, deletedAt: null }, select: { skillId: true, currentLevelId: true, expiredAt: true, skill: { select: { name: true } } } }).catch(() => []),
    prisma.skillLevel.findMany({ where: { companyId, deletedAt: null }, select: { id: true, levelNumber: true, name: true } }).catch(() => []),
    prisma.courseTestAttempt.findMany({ where: { companyId, employeeId, submittedAt: { gte: monthStart } }, select: { scorePct: true, submittedAt: true } }),
    prisma.skillSignOff.findMany({ where: { companyId, employeeId, status: 'PENDING' }, orderBy: { createdAt: 'asc' }, select: { id: true, skillId: true, proposedLevelId: true, sourceTitle: true, createdAt: true } }).catch(() => []),
  ]);

  // Courses: what is done, what is next, minutes left.
  const courses = enrollments.map((e) => {
    const done = new Set(e.progress.filter((p) => p.completedAt).map((p) => p.moduleId));
    const next = e.course.modules.find((m) => !done.has(m.id)) ?? null;
    const pct = Number(e.progressPct);
    return {
      enrollmentId: e.id,
      courseId: e.course.id,
      title: e.course.title,
      category: e.course.category,
      level: e.course.level,
      lessons: e.course.modules.length,
      minutes: e.course.estimatedMinutes,
      /** First video lesson — the card shows its thumbnail. */
      videoUrl: e.course.modules.find((m) => m.contentType === 'VIDEO')?.url ?? null,
      status: e.status,
      pct,
      dueDate: e.dueDate,
      mandatory: e.course.isMandatory,
      pathId: e.pathId,
      nextLesson: next?.title ?? null,
      /** VIDEO | DOCUMENT | LINK | TEXT | QUIZ … — the row says "test" for a QUIZ. */
      nextType: next?.contentType ?? null,
      minutesLeft: e.status === 'COMPLETED' ? 0 : Math.round(e.course.estimatedMinutes * (1 - pct / 100)),
      overdue: !!e.dueDate && e.status !== 'COMPLETED' && e.dueDate < today,
    };
  });
  const open = courses.filter((c) => c.status !== 'COMPLETED');
  // The next step: an overdue or soonest-due course first, then one already started.
  const nextStep = [...open].sort((a, b) =>
    Number(b.overdue) - Number(a.overdue)
    || (a.dueDate?.getTime() ?? Infinity) - (b.dueDate?.getTime() ?? Infinity)
    || b.pct - a.pct)[0] ?? null;

  // Learning paths.
  const pathIds = [...new Set(courses.map((c) => c.pathId).filter((x): x is number => x != null))];
  const pathRows = pathIds.length
    ? await prisma.learningPath.findMany({ where: { id: { in: pathIds }, companyId }, select: { id: true, title: true, courses: { select: { courseId: true } } } })
    : [];
  const paths = pathRows.map((p) => {
    const mine = courses.filter((c) => c.pathId === p.id);
    const total = Math.max(p.courses.length, mine.length);
    const completed = mine.filter((c) => c.status === 'COMPLETED').length;
    return {
      id: p.id,
      title: p.title,
      pct: total ? Math.round((completed / total) * 100) : 0,
      coursesDone: completed,
      coursesTotal: total,
      minutesLeft: mine.reduce((s, c) => s + c.minutesLeft, 0),
    };
  });

  // Weekly learning hours.
  const weeks = Array.from({ length: WEEKS }, (_, i) => ({ weekOf: new Date(firstWeek.getTime() + i * 7 * DAY), hours: 0 }));
  for (const d of days) {
    if (d.day < firstWeek) continue;
    const i = Math.floor((weekStart(d.day).getTime() - firstWeek.getTime()) / (7 * DAY));
    if (weeks[i]) weeks[i].hours += d.seconds / 3600;
  }
  for (const w of weeks) w.hours = Math.round(w.hours * 10) / 10;

  // Upcoming: nominated classroom sessions + course due dates, soonest first.
  const schedules = nominations.length
    ? await prisma.trainingSchedule.findMany({
        where: { companyId, id: { in: nominations.map((n) => n.trainingScheduleId) }, status: 'SCHEDULED', scheduledDate: { gte: today } },
        select: { id: true, title: true, scheduledDate: true, startTime: true, endTime: true, trainingProgram: { select: { name: true } } },
        orderBy: { scheduledDate: 'asc' },
        take: 10,
      })
    : [];
  const upcoming = [
    ...schedules.map((s) => ({ kind: 'SESSION' as const, title: s.title ?? s.trainingProgram?.name ?? 'Training session', date: s.scheduledDate, time: s.startTime, endTime: s.endTime, overdue: false })),
    ...open.filter((c) => c.dueDate).map((c) => ({ kind: 'DUE' as const, title: c.title, date: c.dueDate, time: null, endTime: null, overdue: c.overdue })),
  ].sort((a, b) => (a.date?.getTime() ?? 0) - (b.date?.getTime() ?? 0)).slice(0, 10);

  // Learning streak: days in a row with any learning, up to today (today may still be empty).
  const streak = learningStreak(days, today);

  // Skills: have/need dots, gaps to close, the main skill for the welcome chip.
  const lvl = new Map(levels.map((l) => [l.id, l]));
  const required = new Set(skillRows.map((r) => r.skillId));
  const others = heldSkills.filter((h) => !required.has(h.skillId)).map((h) => ({
    skillId: h.skillId, skillName: h.skill.name, level: lvl.get(h.currentLevelId)?.levelNumber ?? 0, levelName: lvl.get(h.currentLevelId)?.name ?? null, expired: !!h.expiredAt,
  }));
  const skillName = new Map([...skillRows.map((r) => [r.skillId, r.skillName] as const), ...heldSkills.map((h) => [h.skillId, h.skill.name] as const)]);
  const missingNames = [...new Set(signOffs.map((x) => x.skillId))].filter((id) => !skillName.has(id));
  if (missingNames.length) {
    for (const sk of await prisma.skill.findMany({ where: { id: { in: missingNames }, companyId }, select: { id: true, name: true } }).catch(() => [])) skillName.set(sk.id, sk.name);
  }

  // Continue learning: Pluto's next step first, then the other open courses.
  const continueList = nextStep ? [nextStep, ...open.filter((c) => c.enrollmentId !== nextStep.enrollmentId)].slice(0, 3) : [];

  // My schedule: pending practical checks (they wait on the supervisor now), then sessions and due dates by date.
  const schedule = [
    ...signOffs.map((x) => ({
      kind: 'CHECK' as const,
      title: 'Practical check — with supervisor',
      detail: [skillName.get(x.skillId) ?? 'Skill', lvl.get(x.proposedLevelId) ? `Level ${lvl.get(x.proposedLevelId)!.levelNumber}` : null].filter(Boolean).join(' · '),
      date: x.createdAt, time: null as string | null, endTime: null as string | null, overdue: false,
    })),
    ...upcoming.map((u) => ({ kind: u.kind, title: u.title, detail: null as string | null, date: u.date, time: u.time, endTime: u.endTime, overdue: u.overdue })),
  ].slice(0, 8);

  const activeCourses = open.filter((c) => c.status === 'ENROLLED' || c.status === 'IN_PROGRESS');

  return {
    firstName: employee?.firstName ?? null,
    streakDays: streak,
    overallPct: courses.length ? Math.round(courses.reduce((s, c) => s + c.pct, 0) / courses.length) : 0,
    summary: {
      inProgress: open.filter((c) => c.pct > 0).length,
      notStarted: open.filter((c) => c.pct === 0).length,
      completed: courses.length - open.length,
      overdue: open.filter((c) => c.overdue).length,
      hoursThisWeek: weeks[weeks.length - 1]?.hours ?? 0,
    },
    nextStep,
    mainSkill: pickMainSkill(skillRows, others),
    cards: {
      activeCourses: activeCourses.length,
      activeAvgPct: activeCourses.length ? Math.round(activeCourses.reduce((a, c) => a + c.pct, 0) / activeCourses.length) : 0,
      skillDots: skillDots(skillRows),
      skillsTotal: skillRows.length,
      skillGaps: skillRows.filter((r) => r.gap > 0).length,
      bestScorePct: bestScore(attempts, monthStart),
      secondsThisWeek: secondsThisWeek(days, today),
    },
    continueList,
    schedule,
    paths,
    courses: open.slice(0, 8),
    catalogue: catalogue.map(({ modules, ...c }) => ({ ...c, videoUrl: modules[0]?.url ?? null })),
    weeks,
    upcoming,
    goals: goalSet
      ? {
          cycle: goalSet.cycle?.name ?? null,
          status: goalSet.status,
          kras: goalSet.kras.map((k) => ({ name: k.kraName, kpis: k.kpis.map((p) => ({ description: p.description, target: Number(p.target), unit: p.unit })) })),
        }
      : null,
  };
}
