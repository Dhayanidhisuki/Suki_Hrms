/**
 * Learning ↔ Performance (Phase 7, 2026-11-28).
 *
 *   Masters → Learning → Performance Link maps an appraisal KPI (by Kpi.code) or
 *   competency (by its code) to the skill level that supports it. When HR finalises
 *   an appraisal, a weak result (competency rated 2/5 or lower, KPI under 60% of
 *   target — the existing rule in automation.ts) on a linked item whose employee is
 *   below that level becomes a skill-based training need: skill, current → required
 *   level, the best classroom program, and the suggested online course; with
 *   auto-assign on, the course is assigned straight away. Unlinked weak items keep
 *   the old text-only need.
 *
 *   Learning summary (appraisal screens + manager team view): courses, classroom
 *   training, skills vs the job's levels, open needs, and the learning KPI —
 *   courses due in the period finished on time.
 */

import { prisma } from '@/lib/prisma';

export type LinkSource = 'KPI' | 'COMPETENCY';
export interface PerformanceLinkInput { sourceType: LinkSource; sourceCode: string; skillId: number; levelId: number }

/** Validates / de-duplicates the master's rows (pure, tested). One row per source item. */
export function cleanLinks(raw: unknown, skillIds: Set<number>, levelIds: Set<number>): { links: PerformanceLinkInput[] } | { error: string } {
  if (!Array.isArray(raw)) return { error: 'Send a list of links' };
  const seen = new Set<string>();
  const out: PerformanceLinkInput[] = [];
  for (const [i, r] of raw.entries()) {
    const row = (r ?? {}) as Record<string, unknown>;
    const sourceType = String(row.sourceType ?? '').toUpperCase();
    const sourceCode = String(row.sourceCode ?? '').trim();
    const skillId = Number(row.skillId);
    const levelId = Number(row.levelId);
    const n = i + 1;
    if (sourceType !== 'KPI' && sourceType !== 'COMPETENCY') return { error: `Row ${n}: choose KPI or Competency` };
    if (!sourceCode) return { error: `Row ${n}: choose the ${sourceType === 'KPI' ? 'KPI' : 'competency'}` };
    if (sourceCode.length > 30) return { error: `Row ${n}: code is too long` };
    if (!skillIds.has(skillId)) return { error: `Row ${n}: choose a skill` };
    if (!levelIds.has(levelId)) return { error: `Row ${n}: choose the level` };
    const key = `${sourceType}|${sourceCode.toLowerCase()}`;
    if (seen.has(key)) return { error: `Row ${n}: ${sourceCode} is linked twice — keep one row per ${sourceType === 'KPI' ? 'KPI' : 'competency'}` };
    seen.add(key);
    out.push({ sourceType, sourceCode, skillId, levelId });
  }
  return { links: out };
}

/** The link for a weak appraisal item, if any (pure, tested). Codes compare without case. */
export function linkFor<T extends { sourceType: string; sourceCode: string }>(links: T[], type: LinkSource, code: string): T | null {
  const c = code.trim().toLowerCase();
  return links.find((l) => l.sourceType === type && l.sourceCode.trim().toLowerCase() === c) ?? null;
}

/**
 * Learning KPI (pure, tested): of the courses due inside the period, the share
 * finished on or before the due date. null when nothing was due.
 */
export function onTimeCompletionPct(items: Array<{ dueDate: Date | null; completedAt: Date | null }>, from: Date, to: Date): number | null {
  const due = items.filter((i) => i.dueDate && i.dueDate >= from && i.dueDate <= to);
  if (!due.length) return null;
  const ok = due.filter((i) => i.completedAt && i.dueDate && i.completedAt.getTime() <= i.dueDate.getTime() + 86_399_999).length;
  return Math.round((ok / due.length) * 100);
}

export async function performanceLinks(companyId: number) {
  return prisma.learningPerformanceLink.findMany({ where: { companyId }, select: { sourceType: true, sourceCode: true, skillId: true, levelId: true } }).catch(() => []);
}

/** One piece of mandatory training the employee is behind on. */
export interface OverdueTraining { kind: 'COURSE' | 'CLASSROOM'; title: string; dueDate: string; status: string }

const ymdOf = (d: Date) => d.toISOString().slice(0, 10);

/**
 * Pure (tested): mandatory training past its date and not done, as of `today`.
 *   course     mandatory online course, enrolment not COMPLETED / CANCELLED, due date passed
 *   classroom  MANDATORY nomination (not REJECTED / CANCELLED) whose session date has passed
 *              without being completed, or completed while the employee was not present —
 *              the OVERDUE / NOT_COMPLETED rule of the Training Compliance report.
 */
export function overdueItems(
  courses: Array<{ title: string; isMandatory: boolean; status: string; dueDate: Date | null }>,
  nominations: Array<{ title: string; status: string; scheduleStatus: string; scheduledDate: Date | null; attendance: string | null }>,
  today: Date,
): OverdueTraining[] {
  const t = ymdOf(today);
  const out: OverdueTraining[] = [];
  for (const c of courses) {
    if (!c.isMandatory || !c.dueDate || ['COMPLETED', 'CANCELLED'].includes(c.status)) continue;
    if (ymdOf(c.dueDate) < t) out.push({ kind: 'COURSE', title: c.title, dueDate: ymdOf(c.dueDate), status: 'Overdue' });
  }
  for (const n of nominations) {
    if (['REJECTED', 'CANCELLED'].includes(n.status) || !n.scheduledDate) continue;
    if (n.scheduleStatus === 'COMPLETED') {
      if (n.attendance !== 'PRESENT' && n.attendance !== 'LATE') out.push({ kind: 'CLASSROOM', title: n.title, dueDate: ymdOf(n.scheduledDate), status: 'Not attended' });
    } else if (ymdOf(n.scheduledDate) < t) {
      out.push({ kind: 'CLASSROOM', title: n.title, dueDate: ymdOf(n.scheduledDate), status: 'Overdue' });
    }
  }
  return out.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}

/** Mandatory training the employee is behind on today (checked when an appraisal is finalised). */
export async function overdueMandatoryTraining(companyId: number, employeeId: number, today = new Date()): Promise<OverdueTraining[]> {
  const [enrollments, nominations] = await Promise.all([
    prisma.courseEnrollment.findMany({
      where: { companyId, employeeId, course: { isMandatory: true }, status: { notIn: ['COMPLETED', 'CANCELLED'] }, dueDate: { not: null } },
      select: { status: true, dueDate: true, course: { select: { title: true, isMandatory: true } } },
    }),
    prisma.trainingNomination.findMany({
      where: { companyId, employeeId, deletedAt: null, reason: 'MANDATORY', status: { notIn: ['REJECTED', 'CANCELLED'] } },
      select: {
        status: true,
        attendance: { select: { status: true } },
        trainingSchedule: { select: { title: true, status: true, scheduledDate: true, trainingProgram: { select: { name: true } } } },
      },
    }),
  ]);
  return overdueItems(
    enrollments.map((e) => ({ title: e.course.title, isMandatory: e.course.isMandatory, status: e.status, dueDate: e.dueDate })),
    nominations.map((n) => ({
      title: n.trainingSchedule.trainingProgram?.name ?? n.trainingSchedule.title ?? 'Classroom training',
      status: n.status,
      scheduleStatus: n.trainingSchedule.status,
      scheduledDate: n.trainingSchedule.scheduledDate,
      attendance: n.attendance?.status ?? null,
    })),
    today,
  );
}
