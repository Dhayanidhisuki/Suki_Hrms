/**
 * Learning Dashboard — the online-course and skill-flow summary (2026-11-28).
 * The classroom KPIs stay in /api/training-dashboard; this adds what the Online
 * Learning BRD and the manufacturing skill flow brought: courses, learning paths,
 * test review and practical sign-off queues, skills against job levels, expiry,
 * auto-assign and appraisal-linked needs.
 */

import { prisma } from '@/lib/prisma';
import { skillRowsFor } from './skillGaps';

const DAY = 86_400_000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const OPEN_NEED = ['DRAFT', 'SUBMITTED', 'PENDING', 'APPROVED', 'RETURNED', 'PLANNED'];

/** Skill summary from the employee × required-skill rows (pure, tested). */
export function skillSummary(
  rows: Array<{ employeeId: number; skillId: number; currentLevel: number; requiredLevel: number; gap: number; levelAchievedAt: Date | null; expiredAt: Date | null; validityMonths: number | null }>,
  now: Date,
) {
  const pairs = rows.length;
  const met = rows.filter((r) => r.gap <= 0).length;
  // Skills a job needs that only one person currently meets — a single point of failure.
  const meetBySkill = new Map<number, number>();
  for (const r of rows) if (r.gap <= 0) meetBySkill.set(r.skillId, (meetBySkill.get(r.skillId) ?? 0) + 1);
  const needed = new Set(rows.map((r) => r.skillId));
  const singlePerson = [...needed].filter((id) => meetBySkill.get(id) === 1).length;
  const expired = rows.filter((r) => r.expiredAt).length;
  const soon = now.getTime() + 30 * DAY;
  const expiringSoon = rows.filter((r) => {
    if (r.expiredAt || !r.levelAchievedAt || !r.validityMonths) return false;
    const end = new Date(r.levelAchievedAt);
    end.setMonth(end.getMonth() + r.validityMonths);
    return end.getTime() >= now.getTime() && end.getTime() <= soon;
  }).length;
  return {
    skillPairs: pairs,
    skillsMetPct: pairs ? Math.round((met / pairs) * 100) : 0,
    skillGapsOpen: pairs - met,
    skillsSinglePerson: singlePerson,
    skillLevelsExpired: expired,
    skillLevelsExpiringSoon: expiringSoon,
  };
}

// ── Overview (Idea A, 2026-11-28) ──────────────────────────────────────────────

/** One designation's spread of current levels across its people's required skills. */
export interface DesignationLevels {
  designation: string;
  people: number;
  pairs: number;
  /** Counts per bucket: L1, L2, L3, L4+ and not rated (no level / level 0). */
  l1: number; l2: number; l3: number; l4: number; notRated: number;
}

/**
 * Skill levels by designation (pure, tested). Rows are employee × required skill;
 * `designationOf` maps an employee to their current designation name. Sorted by
 * people, then name; employees with no designation fall under "No designation".
 */
export function designationSkillLevels(
  rows: Array<{ employeeId: number; currentLevel: number; currentLevelId?: number | null }>,
  designationOf: Map<number, string>,
): DesignationLevels[] {
  const by = new Map<string, DesignationLevels & { ids: Set<number> }>();
  for (const r of rows) {
    const name = designationOf.get(r.employeeId) ?? 'No designation';
    let d = by.get(name);
    if (!d) { d = { designation: name, people: 0, pairs: 0, l1: 0, l2: 0, l3: 0, l4: 0, notRated: 0, ids: new Set() }; by.set(name, d); }
    d.ids.add(r.employeeId);
    d.pairs += 1;
    const lv = r.currentLevelId === null ? 0 : r.currentLevel;
    if (lv <= 0) d.notRated += 1;
    else if (lv === 1) d.l1 += 1;
    else if (lv === 2) d.l2 += 1;
    else if (lv === 3) d.l3 += 1;
    else d.l4 += 1;
  }
  return [...by.values()]
    .map(({ ids, ...d }) => ({ ...d, people: ids.size }))
    .sort((a, b) => b.people - a.people || a.designation.localeCompare(b.designation));
}

const pad = (n: number) => String(n).padStart(2, '0');
/** Calendar key of a local date ("today" on the server, IST). */
export const localKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** Calendar key of a SQL `date` column — Prisma returns it as UTC midnight. */
export const dbDateKey = (d: Date) => d.toISOString().slice(0, 10);
const dayLabel = (d: Date) => `${d.getDate()} ${MONTHS[d.getMonth()]}`;

export interface ActivityBucket { label: string; online: number; classroom: number }
export interface ActivitySeries { day: ActivityBucket[]; week: ActivityBucket[]; month: ActivityBucket[] }

/**
 * Rolling buckets ending today (pure, tested): `count` windows of `size` days,
 * oldest first. Returns [startKey, endKey] (inclusive) and a label per window.
 */
export function rollingWindows(now: Date, size: number, count: number) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const out: { start: string; end: string; label: string }[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const end = new Date(today); end.setDate(today.getDate() - i * size);
    const start = new Date(end); start.setDate(end.getDate() - (size - 1));
    out.push({ start: localKey(start), end: localKey(end), label: size === 1 ? dayLabel(end) : dayLabel(start) });
  }
  return out;
}

/**
 * Learning hours per day (last 7), week (last 8 rolling weeks) and month (last 6
 * calendar months) — online seconds and classroom hours, keyed by calendar date
 * "YYYY-MM-DD" (pure, tested). Hours are rounded to one decimal.
 */
export function activitySeries(
  online: Array<{ key: string; seconds: number }>,
  classroom: Array<{ key: string; hours: number }>,
  now: Date,
): ActivitySeries {
  const r1 = (n: number) => Math.round(n * 10) / 10;
  const sum = (from: string, to: string) => {
    let on = 0, cl = 0;
    for (const o of online) if (o.key >= from && o.key <= to) on += o.seconds;
    for (const c of classroom) if (c.key >= from && c.key <= to) cl += c.hours;
    return { online: r1(on / 3600), classroom: r1(cl) };
  };
  const day = rollingWindows(now, 1, 7).map((w) => ({ label: w.label, ...sum(w.start, w.end) }));
  const week = rollingWindows(now, 7, 8).map((w) => ({ label: w.label, ...sum(w.start, w.end) }));
  const month: ActivityBucket[] = [];
  for (let i = 5; i >= 0; i--) {
    const s = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const e = new Date(now.getFullYear(), now.getMonth() - i + 1, 0);
    month.push({ label: MONTHS[s.getMonth()], ...sum(localKey(s), localKey(e)) });
  }
  return { day, week, month };
}

/** Completions per rolling week, last `weeks` weeks, oldest first (pure, tested). */
export function completionsPerWeek(completedAt: Date[], now: Date, weeks = 4): number[] {
  return rollingWindows(now, 7, weeks).map((w) => completedAt.filter((d) => { const k = localKey(d); return k >= w.start && k <= w.end; }).length);
}

/** Course progress rows: top `limit` published courses by learners (pure, tested). */
export function courseProgressRows(
  courses: Array<{ id: number; title: string }>,
  stats: Array<{ courseId: number; learners: number; avgProgress: number | null }>,
  limit = 6,
) {
  const s = new Map(stats.map((x) => [x.courseId, x]));
  return courses
    .map((c) => ({ courseId: c.id, title: c.title, learners: s.get(c.id)?.learners ?? 0, avgProgressPct: Math.round(s.get(c.id)?.avgProgress ?? 0) }))
    .filter((c) => c.learners > 0)
    .sort((a, b) => b.learners - a.learners || b.avgProgressPct - a.avgProgressPct || a.title.localeCompare(b.title))
    .slice(0, limit);
}

/** The Overview block: summary-card inputs, designations, activity, course progress. */
async function overviewExtras(companyId: number, now: Date, rowsP: Promise<Array<{ employeeId: number; currentLevel: number; currentLevelId: number | null }>>) {
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const nextMonthStart = new Date(now.getFullYear(), now.getMonth() + 1, 1);
  const fourWeeksAgo = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 27);
  const sixMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 5, 1);
  // Date columns compare as UTC midnight — bound them by the calendar key.
  const dbDay = (d: Date) => new Date(`${localKey(d)}T00:00:00.000Z`);
  const safe = <T>(p: Promise<T>, fallback: T, what: string) => p.catch((err) => { console.warn(`[learning-dashboard] ${what} failed`, (err as Error).message); return fallback; });

  const [
    activeLearners, completions, nominees, attendance, avgScore, jobs,
    onlineDays, classroomSessions, publishedCourses, courseStats,
  ] = await Promise.all([
    safe(prisma.courseEnrollment.findMany({ where: { companyId, status: { in: ['ENROLLED', 'IN_PROGRESS'] } }, distinct: ['employeeId'], select: { employeeId: true } }).then((r) => r.length), 0, 'active learners'),
    safe(prisma.courseEnrollment.findMany({ where: { companyId, status: 'COMPLETED', completedAt: { gte: fourWeeksAgo } }, select: { completedAt: true } }), [], 'completions'),
    // Classroom nominees on sessions dated this month (rejected / cancelled excluded).
    safe(prisma.trainingNomination.count({
      where: { companyId, deletedAt: null, status: { notIn: ['REJECTED', 'CANCELLED'] }, trainingSchedule: { deletedAt: null, scheduledDate: { gte: dbDay(monthStart), lt: dbDay(nextMonthStart) } } },
    }), 0, 'nominees'),
    safe(prisma.trainingAttendance.groupBy({
      by: ['status'], _count: true,
      where: { companyId, deletedAt: null, trainingSchedule: { deletedAt: null, scheduledDate: { gte: dbDay(monthStart), lt: dbDay(nextMonthStart) } } },
    }), [] as Array<{ status: string; _count: number }>, 'attendance'),
    safe(prisma.courseTestAttempt.aggregate({ where: { companyId, submittedAt: { gte: monthStart, lt: nextMonthStart } }, _avg: { scorePct: true }, _count: true }), null, 'avg score'),
    // Current designation of every active employee (same set skillRowsFor reads).
    safe(prisma.jobInfo.findMany({ where: { effectiveTo: null, employee: { companyId, deletedAt: null, status: 'active' } }, select: { employeeId: true, designation: { select: { name: true } } } }), [], 'designations'),
    safe(prisma.courseLearningDay.groupBy({ by: ['day'], where: { companyId, day: { gte: dbDay(sixMonthsAgo) } }, _sum: { seconds: true } }), [] as Array<{ day: Date; _sum: { seconds: number | null } }>, 'online hours'),
    // Classroom person-hours: completed sessions' duration × attendees present (PRESENT / LATE).
    safe(prisma.trainingSchedule.findMany({
      where: { companyId, deletedAt: null, status: 'COMPLETED', scheduledDate: { gte: dbDay(sixMonthsAgo) } },
      select: { scheduledDate: true, duration: true, _count: { select: { attendances: { where: { deletedAt: null, status: { in: ['PRESENT', 'LATE'] } } } } } },
    }), [] as Array<{ scheduledDate: Date | null; duration: unknown; _count: { attendances: number } }>, 'classroom hours'),
    safe(prisma.course.findMany({ where: { companyId, deletedAt: null, status: 'PUBLISHED' }, select: { id: true, title: true } }), [], 'courses'),
    safe(prisma.courseEnrollment.groupBy({ by: ['courseId'], where: { companyId, status: { not: 'CANCELLED' } }, _count: true, _avg: { progressPct: true } }), [] as Array<{ courseId: number; _count: number; _avg: { progressPct: unknown } }>, 'course progress'),
  ]);

  const rows = await rowsP;
  const att = (s: string[]) => attendance.filter((a) => s.includes(a.status)).reduce((n, a) => n + a._count, 0);
  const designationOf = new Map<number, string>();
  for (const j of jobs) if (j.designation?.name) designationOf.set(j.employeeId, j.designation.name);
  const avg = avgScore?._avg.scorePct;

  return {
    activeLearners,
    completionsByWeek: completionsPerWeek(completions.map((c) => c.completedAt).filter((d): d is Date => !!d), now),
    classroomNominees: nominees,
    classroomAttended: att(['PRESENT', 'LATE']),
    classroomAbsent: att(['ABSENT']),
    avgTestScore: avg == null ? null : Math.round(Number(avg)),
    testsSubmittedThisMonth: avgScore?._count ?? 0,
    designationLevels: designationSkillLevels(rows, designationOf),
    activity: activitySeries(
      onlineDays.map((d) => ({ key: dbDateKey(d.day), seconds: d._sum.seconds ?? 0 })),
      classroomSessions.filter((s) => s.scheduledDate).map((s) => ({ key: dbDateKey(s.scheduledDate!), hours: Number(s.duration ?? 0) * s._count.attendances })),
      now,
    ),
    courseProgress: courseProgressRows(publishedCourses, courseStats.map((c) => ({ courseId: c.courseId, learners: c._count, avgProgress: c._avg.progressPct == null ? null : Number(c._avg.progressPct) }))),
  };
}

export async function learningDashboardExtras(companyId: number, now = new Date()) {
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const active = { in: ['ENROLLED', 'IN_PROGRESS'] };
  const rowsP = skillRowsFor(companyId);
  const [
    coursesPublished, enrolActive, enrolInProgress, enrolOverdue, coursesCompletedThisMonth,
    pathsActive, pathLearners, onlineSecondsThisMonth, testReviewsPending, signOffsPending,
    autoCourseThisMonth, autoNeedThisMonth, appraisalNeedsOpen, appraisalSkillNeeds, rows, overview,
  ] = await Promise.all([
    prisma.course.count({ where: { companyId, deletedAt: null, status: 'PUBLISHED' } }),
    prisma.courseEnrollment.count({ where: { companyId, status: active } }),
    prisma.courseEnrollment.count({ where: { companyId, status: 'IN_PROGRESS' } }),
    prisma.courseEnrollment.count({ where: { companyId, status: active, dueDate: { lt: now } } }),
    prisma.courseEnrollment.count({ where: { companyId, status: 'COMPLETED', completedAt: { gte: monthStart } } }),
    prisma.learningPath.count({ where: { companyId, deletedAt: null, status: 'PUBLISHED' } }).catch(() => 0),
    prisma.courseEnrollment.findMany({ where: { companyId, pathId: { not: null }, status: { not: 'CANCELLED' } }, distinct: ['employeeId'], select: { employeeId: true } }).then((r) => r.length),
    prisma.courseLearningDay.aggregate({ where: { companyId, day: { gte: monthStart } }, _sum: { seconds: true } }).then((a) => a._sum.seconds ?? 0).catch(() => 0),
    prisma.courseTestAttempt.count({ where: { companyId, reviewStatus: 'PENDING', submittedAt: { not: null } } }).catch(() => 0),
    prisma.skillSignOff.count({ where: { companyId, status: 'PENDING' } }).catch(() => 0),
    // Auto-assign: enrolments made by the engine carry no assigning user.
    prisma.courseEnrollment.count({ where: { companyId, source: 'ASSIGNED', assignedByUserId: null, createdAt: { gte: monthStart } } }),
    prisma.trainingNeedRequest.count({ where: { companyId, deletedAt: null, source: 'SKILL_GAP', reason: { startsWith: 'Skill gap (auto)' }, createdAt: { gte: monthStart } } }),
    prisma.trainingNeedRequest.count({ where: { companyId, deletedAt: null, source: 'PERFORMANCE', status: { in: OPEN_NEED } } }),
    prisma.trainingNeedRequest.count({ where: { companyId, deletedAt: null, source: 'PERFORMANCE', status: { in: OPEN_NEED }, skillId: { not: null } } }),
    rowsP,
    overviewExtras(companyId, now, rowsP),
  ]);
  return {
    coursesPublished, enrolActive, enrolInProgress, enrolOverdue, coursesCompletedThisMonth,
    pathsActive, pathLearners,
    onlineHoursThisMonth: Math.round((onlineSecondsThisMonth / 3600) * 10) / 10,
    testReviewsPending, signOffsPending,
    autoAssignedThisMonth: autoCourseThisMonth + autoNeedThisMonth,
    appraisalNeedsOpen, appraisalSkillNeeds,
    ...skillSummary(rows, now),
    ...overview,
  };
}
