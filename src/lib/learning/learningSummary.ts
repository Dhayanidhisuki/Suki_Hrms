/**
 * One employee's learning, as the appraisal screens, the manager's team view
 * and the Learning card show it: online courses, classroom training, skills
 * against their job's levels, open training needs and the learning KPI
 * (courses due in the period finished on time). The Learning card also asks
 * for certificates and test scores (`detail`).
 */

import type { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { skillRowsFor } from '@/lib/learning/skillGaps';
import { onTimeCompletionPct } from '@/lib/learning/performanceLink';
import { callerEmployeeId, isLearningHrSide } from '@/lib/learning/shared';
import type { PlatformActor } from '@/lib/platform/contracts';

const OPEN_NEED = ['DRAFT', 'SUBMITTED', 'PENDING', 'APPROVED', 'RETURNED', 'PLANNED'];
const DAY = 86_400_000;

/** ?from / ?to as a period; the last 12 months when absent or unreadable. */
export function summaryPeriod(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  const to = p.get('to') ? new Date(`${p.get('to')}T23:59:59`) : new Date();
  const from = p.get('from') ? new Date(`${p.get('from')}T00:00:00`) : new Date(to.getTime() - 365 * DAY);
  return { from: Number.isNaN(from.getTime()) ? new Date(Date.now() - 365 * DAY) : from, to: Number.isNaN(to.getTime()) ? new Date() : to };
}

function addMonths(d: Date, months: number) {
  const out = new Date(d);
  out.setUTCMonth(out.getUTCMonth() + months);
  return out;
}

export async function learningSummaries(companyId: number, employeeIds: number[], from: Date, to: Date, opts: { detail?: boolean } = {}) {
  const now = new Date();
  const [enrolments, history, needs, skills, certificates, attempts] = await Promise.all([
    prisma.courseEnrollment.findMany({
      where: { companyId, employeeId: { in: employeeIds }, status: { not: 'CANCELLED' } },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true, employeeId: true, status: true, progressPct: true, dueDate: true, completedAt: true, certificateId: true,
        course: { select: { id: true, title: true, isMandatory: true, modules: { where: { contentType: 'FINAL_TEST' }, select: { id: true } } } },
        progress: { select: { moduleId: true, score: true } },
      },
    }),
    prisma.trainingHistory.findMany({
      where: { companyId, employeeId: { in: employeeIds }, deletedAt: null, isActive: true, OR: [{ scheduledDate: { gte: from, lte: to } }, { scheduledDate: null, createdAt: { gte: from, lte: to } }] },
      orderBy: { scheduledDate: 'desc' },
      select: { employeeId: true, programName: true, scheduledDate: true, result: true, score: true, attendanceStatus: true, method: true, duration: true, certificateNumber: true },
    }),
    prisma.trainingNeedRequest.findMany({
      where: { companyId, employeeId: { in: employeeIds }, deletedAt: null, status: { in: OPEN_NEED } },
      orderBy: { createdAt: 'desc' },
      select: { employeeId: true, id: true, source: true, status: true, reason: true, skillId: true },
    }),
    skillRowsFor(companyId, employeeIds),
    opts.detail
      ? prisma.trainingCertificate.findMany({
        where: { companyId, employeeId: { in: employeeIds }, deletedAt: null },
        orderBy: { issueDate: 'desc' },
        select: { id: true, employeeId: true, certificateNumber: true, issueDate: true, expiryDate: true, trainingProgramId: true, trainingScheduleId: true },
      })
      : Promise.resolve([]),
    opts.detail
      ? prisma.assessmentAttempt.findMany({
        where: { companyId, employeeId: { in: employeeIds }, deletedAt: null, submittedAt: { gte: from, lte: to } },
        orderBy: { submittedAt: 'desc' },
        select: { employeeId: true, assessmentId: true, attemptNumber: true, scorePercent: true, result: true, submittedAt: true },
      })
      : Promise.resolve([]),
  ]);

  // What each certificate was for: the training history row carrying its number, else its course.
  const certTitle = new Map<string, string>();
  if (opts.detail && certificates.length) {
    const rows = await prisma.trainingHistory.findMany({
      where: { companyId, deletedAt: null, certificateNumber: { in: certificates.map((c) => c.certificateNumber) } },
      select: { certificateNumber: true, programName: true },
    });
    for (const r of rows) if (r.certificateNumber) certTitle.set(r.certificateNumber, r.programName.replace(/^E-learning:\s*/, ''));
    for (const e of enrolments) {
      const c = certificates.find((x) => x.id === e.certificateId);
      if (c && !certTitle.has(c.certificateNumber)) certTitle.set(c.certificateNumber, e.course.title);
    }
  }
  const assessmentTitle = new Map<number, string>();
  if (attempts.length) {
    const list = await prisma.assessment.findMany({ where: { id: { in: [...new Set(attempts.map((a) => a.assessmentId))] } }, select: { id: true, title: true } });
    for (const a of list) assessmentTitle.set(a.id, a.title);
  }
  const today = now.toISOString().slice(0, 10);

  return employeeIds.map((id) => {
    const mine = enrolments.filter((e) => e.employeeId === id);
    const courses = mine.map((e) => {
      const finalIds = new Set(e.course.modules.map((m) => m.id));
      const finalScore = e.progress.find((p) => finalIds.has(p.moduleId) && p.score != null)?.score;
      const overdue = !!e.dueDate && e.status !== 'COMPLETED' && e.dueDate < now;
      return {
        enrollmentId: e.id, courseId: e.course.id, title: e.course.title, mandatory: e.course.isMandatory, status: e.status, progressPct: Number(e.progressPct),
        dueDate: e.dueDate, completedAt: e.completedAt, finalScore: finalScore == null ? null : Number(finalScore), overdue,
      };
    });
    const skillRows = skills.filter((s) => s.employeeId === id).map((s) => {
      const expiresOn = s.levelAchievedAt && s.validityMonths ? addMonths(s.levelAchievedAt, s.validityMonths) : null;
      return {
        skillId: s.skillId, skill: s.skillName, current: s.currentLevel, currentName: s.currentName, required: s.requiredLevel, requiredName: s.requiredName, gap: s.gap,
        expired: !!s.expiredAt || (!!expiresOn && expiresOn.toISOString().slice(0, 10) < today),
        reachedOn: s.levelAchievedAt, expiresOn,
      };
    });
    return {
      employeeId: id,
      learningKpi: onTimeCompletionPct(mine, from, to),
      courses,
      classroom: history.filter((h) => h.employeeId === id).map((h) => ({
        program: h.programName, date: h.scheduledDate, result: h.result, score: h.score == null ? null : Number(h.score), attendance: h.attendanceStatus,
        method: h.method, hours: h.duration == null ? null : Number(h.duration), certificateNumber: h.certificateNumber,
      })),
      skills: skillRows,
      openNeeds: needs.filter((n) => n.employeeId === id).map((n) => ({ id: n.id, source: n.source, status: n.status, reason: n.reason })),
      certificates: certificates.filter((c) => c.employeeId === id).map((c) => ({
        id: c.id, number: c.certificateNumber, title: certTitle.get(c.certificateNumber) ?? null, issueDate: c.issueDate, expiryDate: c.expiryDate,
        expired: !!c.expiryDate && c.expiryDate.toISOString().slice(0, 10) < today,
      })),
      tests: attempts.filter((a) => a.employeeId === id).map((a) => ({
        assessment: assessmentTitle.get(a.assessmentId) ?? `#${a.assessmentId}`, attempt: a.attemptNumber, scorePct: a.scorePercent, result: a.result, submittedAt: a.submittedAt,
      })),
    };
  });
}

export type LearningSummary = Awaited<ReturnType<typeof learningSummaries>>[number];

/**
 * Whose learning the caller may see: HR-side logins anyone in the company;
 * otherwise the employee, their reporting manager, the manager's manager and
 * their second reporting manager (the appraisal reviewer). `employeeId` may
 * be "self" for the caller's own record.
 */
export async function learningSubject(request: NextRequest, companyId: number, actor: PlatformActor, rawEmployeeId: string | null) {
  const me = await callerEmployeeId(companyId, actor);
  const employeeId = rawEmployeeId === 'self' ? me : Number(rawEmployeeId);
  if (!employeeId || !Number.isInteger(employeeId) || employeeId <= 0) {
    return { error: rawEmployeeId === 'self' ? 'Your login is not linked to an employee' : 'employeeId is required', status: 400 } as const;
  }
  const emp = await prisma.employee.findFirst({
    where: { id: employeeId, companyId, deletedAt: null },
    select: {
      id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true, reportingManagerId: true, secondReportingManagerId: true,
      reportingManager: { select: { reportingManagerId: true } },
      jobInfos: { where: { effectiveTo: null }, take: 1, select: { department: { select: { name: true } }, designation: { select: { name: true } } } },
    },
  });
  if (!emp) return { error: 'Employee not found', status: 404 } as const;
  const hrSide = await isLearningHrSide(request);
  const allowed = hrSide || (me != null && (me === emp.id || me === emp.reportingManagerId || me === emp.secondReportingManagerId || me === emp.reportingManager?.reportingManagerId));
  if (!allowed) return { error: 'You can see the learning of yourself and your team only', status: 403 } as const;
  return {
    me,
    employee: {
      id: emp.id, employeeCode: emp.employeeCode, oldEmployeeCode: emp.oldEmployeeCode, firstName: emp.firstName, lastName: emp.lastName,
      department: emp.jobInfos[0]?.department?.name ?? null, designation: emp.jobInfos[0]?.designation?.name ?? null,
    },
  } as const;
}
