/**
 * GET /api/training-reports?type=<report>&from=&to=&departmentId=
 *   — consolidated training reports (BRD §41). Each type returns
 *   { columns: string[], rows: (string|number|null)[][] } so the page can
 *   render a generic table and export to CSV.
 *
 *   Types: schedule-list | employee-history | department-wise | hours |
 *          cost | budget | effectiveness | certification |
 *          assessment-results | attendance | planned-vs-actual | annual |
 *          monthly | tna | pending | overdue | upcoming | trainer-performance |
 *          roi | feedback | skill-levels | course-completion
 *
 *   Every report about people starts with Emp ID, Employee and Department
 *   and honours ?departmentId= and ?employeeId=.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { learningAuth } from '@/lib/learning/shared';
import { managerAverage } from '@/lib/learning/sessionOutcome';
import { EMP_ID_LABEL } from '@/lib/employeeId';
import { istWallClock } from '@/lib/attendancePunch';
import { reportPeople, personPasses, type PeopleFilter } from '@/lib/learning/reportPeople';
import { skillRowsFor } from '@/lib/learning/skillGaps';

/**
 * Financial year for the plan / budget reports. Budgets and plans are stored
 * as "2026-27" (some as "2026"), so ?year= may be either; with none, the FY
 * of today's Indian date (April–March). Defaulting to the calendar year
 * ("2026") matched nothing, so these reports were always empty.
 */
function financialYear(raw: string | null) {
  const m = raw?.match(/^(\d{4})(?:-(\d{2,4}))?$/);
  const today = istWallClock(new Date());
  const startYear = m ? Number(m[1]) : today.getUTCMonth() >= 3 ? today.getUTCFullYear() : today.getUTCFullYear() - 1;
  const label = `${startYear}-${String((startYear + 1) % 100).padStart(2, '0')}`;
  return {
    keys: [label, String(startYear)],
    start: new Date(Date.UTC(startYear, 3, 1)),
    end: new Date(Date.UTC(startYear + 1, 3, 1)),
  };
}

type Cell = string | number | null;

/** The three columns every report about people starts with. */
const PERSON_COLUMNS = [EMP_ID_LABEL, 'Employee', 'Department'];

/**
 * Rows for a report about people: drops those outside the department /
 * employee filter and puts Emp ID, Employee and Department in front.
 */
async function personRows<T>(companyId: number, data: T[], idOf: (t: T) => number, rest: (t: T) => Cell[], f: PeopleFilter): Promise<Cell[][]> {
  const people = await reportPeople(companyId, data.map(idOf));
  return data
    .filter((d) => personPasses(people.get(idOf(d)), idOf(d), f))
    .map((d) => {
      const p = people.get(idOf(d));
      return [p?.empId ?? '', p?.name ?? `#${idOf(d)}`, p?.department ?? '', ...rest(d)];
    });
}

const day = (d: Date | null | undefined) => d?.toISOString().slice(0, 10) ?? null;

function addMonths(d: Date, months: number) {
  const out = new Date(d);
  out.setUTCMonth(out.getUTCMonth() + months);
  return out;
}

/** Manager evaluations of online courses, in the effectiveness report's columns. */
async function onlineEffectivenessRows(companyId: number, f: PeopleFilter, updatedAt: object): Promise<Cell[][]> {
  try {
    const data = await prisma.courseEffectiveness.findMany({ where: { companyId, ...(f.employeeId ? { employeeId: f.employeeId } : {}), ...updatedAt }, orderBy: { updatedAt: 'desc' } });
    if (!data.length) return [];
    const courses = await prisma.course.findMany({ where: { companyId }, select: { id: true, title: true } });
    const titles = new Map(courses.map((c) => [c.id, c.title]));
    return personRows(companyId, data, (e) => e.employeeId, (e) => {
      const avg = managerAverage(e);
      const rating = avg == null ? null : avg >= 4.5 ? 'EXCELLENT' : avg >= 3.5 ? 'GOOD' : avg >= 2.5 ? 'AVERAGE' : 'POOR';
      return [`ONL-${e.id}`, `Online: ${titles.get(e.courseId) ?? `#${e.courseId}`}`, `ROUND ${e.cycle}`, null, null, null, rating, day(e.updatedAt)];
    }, f);
  } catch (err) {
    console.warn('[training-reports] online evaluations not read', err);
    return [];
  }
}

export async function GET(request: NextRequest) {
  const auth = learningAuth(request);
  if ('error' in auth) return auth.error;
  const { companyId } = auth;

  const sp = new URL(request.url).searchParams;
  const type = sp.get('type') ?? 'schedule-list';
  const from = sp.get('from') ? new Date(sp.get('from')!) : null;
  const to = sp.get('to') ? new Date(sp.get('to')! + 'T23:59:59') : null;
  const intParam = (k: string) => (/^\d+$/.test(sp.get(k) ?? '') ? Number(sp.get(k)) : null);
  const departmentId = intParam('departmentId');
  const employeeId = intParam('employeeId');
  const people: PeopleFilter = { departmentId, employeeId };
  /** Narrows a query to the one employee asked for (the department is checked per row). */
  const empWhere = employeeId ? { employeeId } : {};

  const dateRange = (field = 'scheduledDate') =>
    from || to ? { [field]: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {};

  let columns: string[] = [];
  let rows: Cell[][] = [];

  switch (type) {
    case 'schedule-list': {
      const data = await prisma.trainingSchedule.findMany({
        where: { companyId, deletedAt: null, ...dateRange() },
        include: { trainingProgram: { select: { name: true } }, nominations: { where: { deletedAt: null }, select: { id: true } }, attendances: { where: { deletedAt: null, status: { in: ['PRESENT', 'LATE'] } }, select: { id: true } } },
        orderBy: { scheduledDate: 'asc' },
      });
      columns = ['ID', 'Program', 'Title', 'Date', 'Time', 'Method', 'Nominees', 'Attended', 'Status'];
      rows = data.map((s) => [s.id, s.trainingProgram?.name ?? '', s.title, s.scheduledDate?.toISOString().slice(0, 10) ?? null, s.startTime, s.method, s.nominations.length, s.attendances.length, s.status]);
      break;
    }

    case 'employee-history': {
      const data = await prisma.trainingHistory.findMany({
        where: { companyId, deletedAt: null, ...empWhere, ...dateRange() },
        orderBy: { scheduledDate: 'desc' },
      });
      columns = [...PERSON_COLUMNS, 'Program', 'Date', 'Method', 'Attendance %', 'Result'];
      rows = await personRows(companyId, data, (h) => h.employeeId, (h) => [h.programName, day(h.scheduledDate), h.method, h.attendancePercent != null ? Number(h.attendancePercent) : null, h.result], people);
      break;
    }

    case 'department-wise': {
      const noms = await prisma.trainingNomination.findMany({
        where: { companyId, deletedAt: null, ...empWhere },
        select: { employeeId: true, status: true },
      });
      const emps = await prisma.employee.findMany({
        where: { id: { in: Array.from(new Set(noms.map((n) => n.employeeId))) } },
        select: { id: true, jobInfos: { where: { effectiveTo: null }, take: 1, select: { departmentId: true, department: { select: { name: true } } } } },
      });
      const deptOf = new Map(emps.map((e) => [e.id, e.jobInfos[0]?.department?.name ?? 'Unassigned']));
      const byDept = new Map<string, { total: number; approved: number }>();
      for (const n of noms) {
        const dept = deptOf.get(n.employeeId) ?? 'Unassigned';
        if (departmentId && emps.find((e) => e.id === n.employeeId)?.jobInfos[0]?.departmentId !== departmentId) continue;
        const cur = byDept.get(dept) ?? { total: 0, approved: 0 };
        cur.total++;
        if (n.status === 'APPROVED') cur.approved++;
        byDept.set(dept, cur);
      }
      columns = ['Department', 'Nominations', 'Approved', 'Approval %'];
      rows = [...byDept.entries()].map(([d, v]) => [d, v.total, v.approved, v.total ? Math.round((v.approved / v.total) * 100) : 0]);
      break;
    }

    case 'hours': {
      const data = await prisma.trainingSchedule.findMany({
        where: { companyId, deletedAt: null, status: 'COMPLETED', ...dateRange() },
        select: { scheduledDate: true, duration: true, attendances: { where: { deletedAt: null, status: { in: ['PRESENT', 'LATE'] } }, select: { id: true } } },
      });
      const byMonth = new Map<string, { sessions: number; hours: number; attendees: number }>();
      for (const s of data) {
        const key = s.scheduledDate?.toISOString().slice(0, 7) ?? 'unknown';
        const cur = byMonth.get(key) ?? { sessions: 0, hours: 0, attendees: 0 };
        cur.sessions++; cur.hours += Number(s.duration ?? 0); cur.attendees += s.attendances.length;
        byMonth.set(key, cur);
      }
      columns = ['Month', 'Sessions', 'Training Hours', 'Attendees', 'Person-Hours'];
      rows = [...byMonth.entries()].sort().map(([m, v]) => [m, v.sessions, v.hours, v.attendees, Math.round(v.hours * v.attendees * 100) / 100]);
      break;
    }

    case 'cost': {
      const data = await prisma.trainingSchedule.findMany({
        where: { companyId, deletedAt: null, status: 'COMPLETED', ...dateRange() },
        include: { trainingProgram: { select: { name: true, estimatedCost: true } } },
      });
      columns = ['Schedule', 'Program', 'Date', 'Estimated Cost'];
      rows = data.map((s) => [s.id, s.trainingProgram?.name ?? s.title, s.scheduledDate?.toISOString().slice(0, 10) ?? null, s.trainingProgram?.estimatedCost != null ? Number(s.trainingProgram.estimatedCost) : null]);
      rows.push(['', 'TOTAL', '', data.reduce((sum, s) => sum + Number(s.trainingProgram?.estimatedCost ?? 0), 0)]);
      break;
    }

    case 'budget': {
      const fy = financialYear(sp.get('year'));
      const data = await prisma.trainingBudget.findMany({ where: { companyId, deletedAt: null, year: { in: fy.keys } } });
      const depts = await prisma.department.findMany({ where: { id: { in: data.map((d) => d.departmentId).filter((x): x is number => x != null) } }, select: { id: true, name: true } });
      const dMap = new Map(depts.map((d) => [d.id, d.name]));
      columns = ['Year', 'Department', 'Allocated', 'Approved', 'Utilized', 'Balance', 'Utilization %'];
      rows = data.map((b) => {
        const base = Number(b.approvedAmount ?? b.allocatedAmount);
        const used = Number(b.utilizedAmount);
        return [b.year, b.departmentId ? dMap.get(b.departmentId) ?? `#${b.departmentId}` : 'Company-wide', Number(b.allocatedAmount), b.approvedAmount != null ? Number(b.approvedAmount) : null, used, base - used, base > 0 ? Math.round((used / base) * 100) : 0];
      });
      break;
    }

    case 'effectiveness': {
      const data = await prisma.trainingEffectiveness.findMany({
        where: { companyId, deletedAt: null, ...empWhere, ...dateRange('createdAt') },
        orderBy: { createdAt: 'desc' },
      });
      const effScheds = await prisma.trainingSchedule.findMany({ where: { id: { in: data.map((d) => d.trainingScheduleId) } }, select: { id: true, title: true } });
      const effSched = new Map(effScheds.map((x) => [x.id, x.title ?? `#${x.id}`]));
      columns = [...PERSON_COLUMNS, 'ID', 'Schedule', 'Stage', 'Pre', 'Post', 'Improvement', 'Rating', 'Evaluated'];
      rows = await personRows(companyId, data, (e) => e.employeeId, (e) => [e.id, effSched.get(e.trainingScheduleId) ?? `#${e.trainingScheduleId}`, e.evaluationStage, e.preScore, e.postScore, e.scoreImprovement, e.effectivenessRating, day(e.evaluationDate)], people);
      // Online courses are evaluated separately (manager ratings only).
      rows.push(...(await onlineEffectivenessRows(companyId, people, dateRange('updatedAt'))));
      break;
    }

    case 'certification': {
      const data = await prisma.trainingCertificate.findMany({ where: { companyId, deletedAt: null, ...empWhere, ...dateRange('issueDate') }, orderBy: { issueDate: 'desc' } });
      const today = istWallClock(new Date()).toISOString().slice(0, 10);
      // What each was for: the training history row written with it (course, program or "Skill – Level").
      const forRows = await prisma.trainingHistory.findMany({
        where: { companyId, deletedAt: null, certificateNumber: { in: data.map((c) => c.certificateNumber) } },
        select: { certificateNumber: true, programName: true },
      });
      const forOf = new Map(forRows.map((h) => [h.certificateNumber, h.programName.replace(/^E-learning:\s*/, '')]));
      columns = [...PERSON_COLUMNS, 'Certificate #', 'For', 'Type', 'Issued', 'Expires', 'Status'];
      rows = await personRows(companyId, data, (c) => c.employeeId, (c) => [
        c.certificateNumber, forOf.get(c.certificateNumber) ?? '—', c.skillId ? 'Skill level' : c.trainingScheduleId || c.trainingProgramId ? 'Classroom' : 'Course / certification',
        day(c.issueDate), day(c.expiryDate), c.expiryDate && c.expiryDate.toISOString().slice(0, 10) < today ? 'EXPIRED' : 'VALID',
      ], people);
      break;
    }

    case 'assessment-results': {
      const data = await prisma.assessmentAttempt.findMany({
        where: { companyId, deletedAt: null, ...empWhere, ...(from || to ? dateRange('submittedAt') : { submittedAt: { not: null } }) },
        orderBy: { submittedAt: 'desc' },
      });
      const assessments = await prisma.assessment.findMany({ where: { id: { in: data.map((d) => d.assessmentId) } }, select: { id: true, title: true, assessmentType: true } });
      const aMap = new Map(assessments.map((a) => [a.id, a]));
      columns = [...PERSON_COLUMNS, 'Assessment', 'Type', 'Attempt', 'Score', 'Result', 'Time (s)', 'Submitted'];
      rows = await personRows(companyId, data, (a) => a.employeeId, (a) => {
        const asmt = aMap.get(a.assessmentId);
        return [asmt?.title ?? `#${a.assessmentId}`, asmt?.assessmentType ?? '', a.attemptNumber, a.scorePercent, a.result, a.timeTakenSeconds, day(a.submittedAt)];
      }, people);
      break;
    }

    case 'attendance': {
      const all = await prisma.trainingAttendance.findMany({
        where: { companyId, deletedAt: null, ...empWhere },
        orderBy: { createdAt: 'desc' },
      });
      const scheds = await prisma.trainingSchedule.findMany({ where: { id: { in: all.map((d) => d.trainingScheduleId) } }, select: { id: true, title: true, scheduledDate: true } });
      const sMap = new Map(scheds.map((s) => [s.id, s]));
      // In the period by the session's date.
      const data = all.filter((a) => {
        const d = sMap.get(a.trainingScheduleId)?.scheduledDate;
        return !(from || to) || (!!d && (!from || d >= from) && (!to || d <= to));
      });
      columns = [...PERSON_COLUMNS, 'Schedule', 'Date', 'Status', 'Attendance %'];
      rows = await personRows(companyId, data, (a) => a.employeeId, (a) => {
        const s = sMap.get(a.trainingScheduleId);
        return [s?.title ?? `#${a.trainingScheduleId}`, day(s?.scheduledDate), a.status, a.attendancePercent != null ? Number(a.attendancePercent) : null];
      }, people);
      break;
    }

    case 'planned-vs-actual': {
      const fy = financialYear(sp.get('year'));
      const plans = await prisma.trainingPlan.findMany({
        where: { companyId, deletedAt: null, year: { in: fy.keys } },
        include: { lines: { where: { deletedAt: null }, include: { trainingProgram: { select: { name: true } } } } },
      });
      // Completed sessions inside the plan's financial year (April–March); the
      // old calendar-year range was an invalid date for "2026-27" (500).
      const completed = await prisma.trainingSchedule.findMany({
        where: { companyId, deletedAt: null, status: 'COMPLETED', scheduledDate: { gte: fy.start, lt: fy.end } },
        select: { trainingProgramId: true },
      });
      const doneByProgram = new Map<number, number>();
      for (const c of completed) doneByProgram.set(c.trainingProgramId, (doneByProgram.get(c.trainingProgramId) ?? 0) + 1);
      columns = ['Plan', 'Month', 'Program', 'Planned Sessions', 'Completed Sessions', 'Status'];
      for (const p of plans) {
        for (const l of p.lines) {
          rows.push([p.title ?? `Plan ${p.id}`, l.plannedMonth, l.trainingProgram?.name ?? `#${l.trainingProgramId}`, 1, doneByProgram.get(l.trainingProgramId) ?? 0, l.status]);
        }
      }
      break;
    }

    // ── Phase 14 additions ────────────────────────────────────────────────────

    case 'trainer-performance': {
      // Sessions delivered + attendees + avg trainer rating from feedback.
      const trainers = await prisma.trainer.findMany({ where: { companyId, deletedAt: null }, select: { id: true, name: true, isExternal: true } });
      const schedules = await prisma.trainingSchedule.findMany({
        where: { companyId, deletedAt: null, trainerId: { in: trainers.map((t) => t.id) }, ...dateRange() },
        select: { trainerId: true, status: true, attendances: { where: { deletedAt: null, status: { in: ['PRESENT', 'LATE'] } }, select: { id: true } }, feedbacks: { where: { deletedAt: null }, select: { trainerRating: true } } },
      });
      columns = ['Trainer', 'Type', 'Sessions', 'Completed', 'Attendees', 'Avg Rating'];
      rows = trainers.map((t) => {
        const mine = schedules.filter((s) => s.trainerId === t.id);
        const ratings = mine.flatMap((s) => s.feedbacks.map((f) => f.trainerRating).filter((x): x is number => x != null));
        const avg = ratings.length ? Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10 : null;
        return [t.name, t.isExternal ? 'External' : 'Internal', mine.length, mine.filter((s) => s.status === 'COMPLETED').length, mine.reduce((sum, s) => sum + s.attendances.length, 0), avg];
      });
      break;
    }

    case 'roi': {
      // Cost vs measured improvement per program.
      const programs = await prisma.trainingProgram.findMany({ where: { companyId, deletedAt: null }, select: { id: true, name: true, estimatedCost: true } });
      const schedIds = await prisma.trainingSchedule.findMany({ where: { companyId, deletedAt: null, status: 'COMPLETED', ...dateRange() }, select: { id: true, trainingProgramId: true } });
      const effectiveness = await prisma.trainingEffectiveness.findMany({
        where: { companyId, deletedAt: null, scoreImprovement: { not: null } },
        select: { scoreImprovement: true, trainingScheduleId: true },
      });
      const progOfSched = new Map(schedIds.map((s) => [s.id, s.trainingProgramId]));
      const impByProgram = new Map<number, { sum: number; n: number }>();
      for (const e of effectiveness) {
        const pid = progOfSched.get(e.trainingScheduleId);
        if (pid == null) continue;
        const cur = impByProgram.get(pid) ?? { sum: 0, n: 0 };
        cur.sum += e.scoreImprovement ?? 0; cur.n++;
        impByProgram.set(pid, cur);
      }
      columns = ['Program', 'Sessions Completed', 'Est. Cost', 'Avg Improvement (pts)', 'Improvement per ₹1k'];
      rows = programs.map((p) => {
        const sessions = schedIds.filter((s) => s.trainingProgramId === p.id).length;
        const cost = Number(p.estimatedCost ?? 0);
        const imp = impByProgram.get(p.id);
        const avgImp = imp && imp.n ? Math.round((imp.sum / imp.n) * 10) / 10 : null;
        const perThousand = avgImp != null && cost > 0 ? Math.round((avgImp / cost) * 1000 * 100) / 100 : null;
        return [p.name, sessions, cost, avgImp, perThousand];
      });
      break;
    }

    case 'tna': {
      const data = await prisma.trainingNeedRequest.findMany({
        where: { companyId, deletedAt: null, ...empWhere, ...dateRange('createdAt') },
        orderBy: { createdAt: 'desc' },
      });
      const comps = await prisma.competency.findMany({ where: { id: { in: data.map((d) => d.competencyId).filter((x): x is number => x != null) } }, select: { id: true, name: true } });
      const compMap = new Map(comps.map((c) => [c.id, c.name]));
      columns = [...PERSON_COLUMNS, 'ID', 'Competency', 'Source', 'Priority', 'Status', 'Stage', 'Created'];
      rows = await personRows(companyId, data, (t) => t.employeeId, (t) => [t.id, t.competencyId ? compMap.get(t.competencyId) ?? `#${t.competencyId}` : '—', t.source, t.priority, t.status, t.currentStageOrder, day(t.createdAt)], people);
      break;
    }

    case 'pending':
    case 'overdue':
    case 'upcoming': {
      // Today on the Indian calendar (the UTC date is a day behind before 05:30 IST).
      const today = istWallClock(new Date()).toISOString().slice(0, 10);
      const noms = await prisma.trainingNomination.findMany({
        where: { companyId, deletedAt: null, ...empWhere },
        include: { trainingSchedule: { select: { id: true, title: true, scheduledDate: true, status: true, trainingProgram: { select: { name: true } } } } },
      });
      columns = [...PERSON_COLUMNS, 'Program', 'Schedule', 'Date', 'Nomination Status', 'Schedule Status'];
      const filtered = noms.filter((n) => {
        const d = n.trainingSchedule?.scheduledDate?.toISOString().slice(0, 10) ?? '';
        const done = n.trainingSchedule?.status === 'COMPLETED';
        // A rejected / cancelled nomination is nobody's pending, overdue or upcoming training.
        if (n.status === 'REJECTED' || n.status === 'CANCELLED') return false;
        if (type === 'pending') return !done;
        if (type === 'overdue') return !done && d !== '' && d < today;
        return !done && d >= today; // upcoming
      });
      rows = await personRows(companyId, filtered, (n) => n.employeeId, (n) => [n.trainingSchedule?.trainingProgram?.name ?? '—', n.trainingSchedule?.title ?? `#${n.trainingScheduleId}`, day(n.trainingSchedule?.scheduledDate), n.status, n.trainingSchedule?.status ?? '—'], people);
      break;
    }

    case 'annual': {
      const fy = financialYear(sp.get('year'));
      const plans = await prisma.trainingPlan.findMany({
        where: { companyId, deletedAt: null, year: { in: fy.keys } },
        include: { lines: { where: { deletedAt: null }, include: { trainingProgram: { select: { name: true } } } } },
      });
      columns = ['Plan', 'Status', 'Month', 'Program', 'Participants', 'Est. Cost', 'Mandatory', 'Line Status'];
      for (const p of plans) {
        for (const l of p.lines) {
          rows.push([p.title ?? `Plan ${p.id}`, p.status, l.plannedMonth, l.trainingProgram?.name ?? `#${l.trainingProgramId}`, l.participantCount, l.estimatedCost != null ? Number(l.estimatedCost) : null, l.isMandatory ? 'Yes' : 'No', l.status]);
        }
      }
      break;
    }

    case 'monthly': {
      const fy = financialYear(sp.get('year'));
      const month = sp.get('month') ? parseInt(sp.get('month')!) : istWallClock(new Date()).getUTCMonth() + 1;
      const plans = await prisma.trainingPlan.findMany({
        where: { companyId, deletedAt: null, year: { in: fy.keys } },
        include: { lines: { where: { deletedAt: null, plannedMonth: month }, include: { trainingProgram: { select: { name: true } } } } },
      });
      columns = ['Plan', 'Program', 'Participants', 'Trainer', 'Method', 'Est. Cost', 'Mandatory', 'Status'];
      const trainerIds = plans.flatMap((p) => p.lines.map((l) => l.trainerId)).filter((x): x is number => x != null);
      const trainers = trainerIds.length ? await prisma.trainer.findMany({ where: { id: { in: trainerIds } }, select: { id: true, name: true } }) : [];
      const trainerName = new Map(trainers.map((t) => [t.id, t.name]));
      for (const p of plans) {
        for (const l of p.lines) {
          rows.push([p.title ?? `Plan ${p.id}`, l.trainingProgram?.name ?? `#${l.trainingProgramId}`, l.participantCount, l.trainerId != null ? trainerName.get(l.trainerId) ?? `#${l.trainerId}` : '—', l.trainingMethod, l.estimatedCost != null ? Number(l.estimatedCost) : null, l.isMandatory ? 'Yes' : 'No', l.status]);
        }
      }
      break;
    }

    case 'feedback': {
      const data = await prisma.trainingFeedback.findMany({ where: { companyId, deletedAt: null, ...empWhere, ...dateRange('createdAt') }, orderBy: { createdAt: 'desc' } });
      const scheds = await prisma.trainingSchedule.findMany({ where: { id: { in: data.map((d) => d.trainingScheduleId) } }, select: { id: true, title: true } });
      const sMap = new Map(scheds.map((s) => [s.id, s.title ?? `#${s.id}`]));
      columns = [...PERSON_COLUMNS, 'Schedule', 'Trainer', 'Content', 'Material', 'Duration', 'Relevance', 'Outcome', 'Venue', 'Overall'];
      rows = await personRows(companyId, data, (f) => f.employeeId, (f) => [sMap.get(f.trainingScheduleId) ?? `#${f.trainingScheduleId}`, f.trainerRating, f.contentRating, f.materialRating, f.durationRating, f.relevanceRating, f.learningOutcomeRating, f.venueRating, f.overallRating], people);
      break;
    }

    case 'skill-levels': {
      // Current vs required level for every skill an employee's job needs (active employees).
      const data = await skillRowsFor(companyId, employeeId ? [employeeId] : undefined);
      const today = istWallClock(new Date()).toISOString().slice(0, 10);
      columns = [...PERSON_COLUMNS, 'Skill', 'Category', 'Required', 'Current', 'Gap', 'Reached On', 'Expires On', 'Status'];
      rows = await personRows(companyId, data, (r) => r.employeeId, (r) => {
        const expires = r.levelAchievedAt && r.validityMonths ? addMonths(r.levelAchievedAt, r.validityMonths) : null;
        const expired = !!r.expiredAt || (!!expires && day(expires)! < today);
        const status = r.currentLevel === 0 ? 'NOT RATED' : expired ? 'EXPIRED' : r.gap > 0 ? 'SHORT' : 'MET';
        return [r.skillName, r.category ?? '', `L${r.requiredLevel} ${r.requiredName}`, r.currentLevel ? `L${r.currentLevel} ${r.currentName ?? ''}`.trim() : '—', Math.max(r.gap, 0), day(r.levelAchievedAt), day(expires), status];
      }, people);
      break;
    }

    case 'course-completion': {
      // Online course enrolments — one row per employee and course, by due or completion date in the period.
      const today = new Date(istWallClock(new Date()).toISOString().slice(0, 10));
      const data = await prisma.courseEnrollment.findMany({
        where: {
          companyId, status: { not: 'CANCELLED' }, ...empWhere,
          ...(from || to ? { OR: [dateRange('dueDate'), dateRange('completedAt'), { dueDate: null, completedAt: null }] } : {}),
        },
        orderBy: [{ courseId: 'asc' }, { employeeId: 'asc' }],
        take: 10000,
        select: {
          id: true, employeeId: true, status: true, progressPct: true, dueDate: true, completedAt: true, cycle: true,
          course: { select: { title: true, isMandatory: true } },
          progress: { select: { score: true } },
        },
      });
      columns = [...PERSON_COLUMNS, 'Course', 'Mandatory', 'Status', 'Progress %', 'Due', 'Overdue', 'Score', 'Completed On'];
      rows = await personRows(companyId, data, (e) => e.employeeId, (e) => {
        const scores = e.progress.map((p) => p.score).filter((x) => x != null).map(Number);
        const score = scores.length ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10 : null;
        const overdue = !!e.dueDate && e.status !== 'COMPLETED' && e.dueDate < today;
        return [e.cycle > 1 ? `${e.course.title} (round ${e.cycle})` : e.course.title, e.course.isMandatory ? 'Yes' : 'No', e.status, Math.floor(Number(e.progressPct)), day(e.dueDate), overdue ? 'Yes' : 'No', score, day(e.completedAt)];
      }, people);
      break;
    }

    default:
      return NextResponse.json({ error: `Unknown report type: ${type}` }, { status: 400 });
  }

  return NextResponse.json({ type, columns, rows });
}
