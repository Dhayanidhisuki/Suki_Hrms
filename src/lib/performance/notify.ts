/**
 * Performance mails / in-app notices. Every goal-set status a route moves a
 * set into tells the person who has to act next (or who is affected):
 *
 *   PENDING_ACCEPTANCE   → employee        goals assigned (or re-issued)
 *   ACCEPTED             → manager         employee accepted the goals
 *   RETURNED             → manager         employee sent the goals back (remark)
 *   SELF_ASSESSMENT      → employee        self-assessment open (due date)
 *   MANAGER_ASSESSMENT   → manager         self-assessment done — manager's turn
 *   REVIEWER_ASSESSMENT  → reviewer        (second reporting manager)
 *   HR_FINALIZATION      → HR admins       ready to finalise
 *   ASSESSMENT_RETURNED  → stage owner     sent back to self / manager / reviewer
 *   COMPLETED            → employee, mgr   final score and grade
 *
 * plus KPI target revisions (requested → HR, decided → requesting manager and,
 * when approved, the employee).
 *
 * Mails go through the platform notification service (emitPlatformEvent): the
 * events are registered in src/lib/platform/notification/event-registry.ts,
 * their wording is in Masters → Mail Templates (seeded by
 * scripts/seed-performance-learning-mail.mjs), and a company can switch each
 * one off there. Fire-and-forget: a mail problem never fails the action.
 */

import { prisma } from '@/lib/prisma';
import { emitPlatformEvent } from '@/lib/platform/events';

export const PERFORMANCE_MODULE_CODE = 'PERF';

/** Goal-set status → the event raised when a set lands in it. */
export const GOAL_SET_STATUS_EVENT: Record<string, string> = {
  PENDING_ACCEPTANCE: 'PMS_GOALS_ASSIGNED',
  ACCEPTED: 'PMS_GOALS_ACCEPTED',
  RETURNED: 'PMS_GOALS_RETURNED',
  SELF_ASSESSMENT: 'PMS_SELF_ASSESSMENT_DUE',
  MANAGER_ASSESSMENT: 'PMS_MANAGER_ASSESSMENT_DUE',
  REVIEWER_ASSESSMENT: 'PMS_REVIEWER_ASSESSMENT_DUE',
  HR_FINALIZATION: 'PMS_HR_FINALIZATION_DUE',
  ASSESSMENT_RETURNED: 'PMS_ASSESSMENT_SENT_BACK',
  COMPLETED: 'PMS_APPRAISAL_COMPLETED',
};

/** Where the recipient acts for each event. */
const LINK: Record<string, string> = {
  PMS_GOALS_ASSIGNED: '/performance/my-goals',
  PMS_GOALS_ACCEPTED: '/performance/goal-assignment',
  PMS_GOALS_RETURNED: '/performance/goal-assignment',
  PMS_SELF_ASSESSMENT_DUE: '/performance/my-assessment',
  PMS_MANAGER_ASSESSMENT_DUE: '/performance/team-assessment',
  PMS_REVIEWER_ASSESSMENT_DUE: '/performance/team-assessment',
  PMS_HR_FINALIZATION_DUE: '/performance/hr-finalization',
  PMS_APPRAISAL_COMPLETED: '/performance/my-performance',
  PMS_KPI_REVISION_REQUESTED: '/performance/kpi-revisions',
  PMS_KPI_REVISION_APPROVED: '/performance/goal-assignment',
  PMS_KPI_REVISION_REJECTED: '/performance/goal-assignment',
};

/**
 * returnedToStage / returnedByStage hold the stage's status name
 * (SELF_ASSESSMENT, MANAGER_ASSESSMENT …, see PREV_STAGE); the short form is
 * accepted too. Reduced to SELF / MANAGER / REVIEWER / HR.
 */
function stageKey(stage: string | null): string | null {
  if (!stage) return null;
  if (stage.startsWith('SELF')) return 'SELF';
  if (stage.startsWith('MANAGER')) return 'MANAGER';
  if (stage.startsWith('REVIEWER')) return 'REVIEWER';
  if (stage.startsWith('HR')) return 'HR';
  return stage;
}
/** Where a sent-back assessment resumes → its link. */
const SENT_BACK_LINK: Record<string, string> = {
  SELF: '/performance/my-assessment',
  MANAGER: '/performance/team-assessment',
  REVIEWER: '/performance/team-assessment',
};
const STAGE_LABEL: Record<string, string> = { SELF: 'Self-assessment', MANAGER: 'Manager', REVIEWER: 'Reviewer', HR: 'HR' };
const stageLabel = (stage: string | null) => {
  const k = stageKey(stage);
  return k ? STAGE_LABEL[k] ?? k : null;
};

const fmtNum = (v: unknown) => (v == null ? null : Math.round(Number(v) * 100) / 100);

async function employeeIdOfUser(companyId: number, userId: number | null | undefined): Promise<number | null> {
  if (!userId) return null;
  const e = await prisma.employee.findFirst({ where: { companyId, userId, deletedAt: null }, select: { id: true } });
  return e?.id ?? null;
}

/**
 * Raise the event for the status a goal set is in now. Call it right after a
 * route moves the set. `actorUserId` is the person who acted (shown as the
 * requester in the mail).
 */
export function notifyGoalSetStatus(companyId: number, goalSetId: number, opts: { actorUserId?: number | null } = {}): void {
  void sendGoalSetStatus(companyId, goalSetId, opts).catch((err) => {
    console.warn(`[performance/notify] goal set ${goalSetId} failed:`, (err as Error).message);
  });
}

/** Awaitable form (tests / scripts). */
export async function sendGoalSetStatus(companyId: number, goalSetId: number, opts: { actorUserId?: number | null } = {}) {
  const set = await prisma.employeeGoalSet.findFirst({
    where: { id: goalSetId, companyId },
    include: {
      cycle: { select: { code: true, name: true, endDate: true } },
      ratingScale: { select: { grade: true, label: true } },
      kras: { select: { _count: { select: { kpis: true } } } },
    },
  });
  if (!set) return;
  const eventCode = GOAL_SET_STATUS_EVENT[set.status];
  if (!eventCode) return;

  const [template, employee, requesterEmpId] = await Promise.all([
    set.templateId ? prisma.goalTemplate.findFirst({ where: { id: set.templateId, companyId }, select: { name: true } }) : null,
    prisma.employee.findFirst({ where: { id: set.employeeId, companyId }, select: { secondReportingManagerId: true } }),
    employeeIdOfUser(companyId, opts.actorUserId),
  ]);

  // Recipients the event's default list can't express: the reviewer (second
  // reporting manager), and whoever a sent-back assessment returns to.
  const recipients: string[] = [];
  const reviewerExpr = async () => {
    if (!employee?.secondReportingManagerId) return null;
    const r = await prisma.employee.findFirst({ where: { id: employee.secondReportingManagerId, companyId, deletedAt: null }, select: { employeeCode: true } });
    return r?.employeeCode ? `EMPLOYEE:${r.employeeCode}` : null;
  };
  let linkPath = LINK[eventCode] ?? '/performance';
  if (eventCode === 'PMS_REVIEWER_ASSESSMENT_DUE') {
    const r = await reviewerExpr();
    if (r) recipients.push(r);
  } else if (eventCode === 'PMS_ASSESSMENT_SENT_BACK') {
    const stage = stageKey(set.returnedToStage) ?? 'SELF';
    linkPath = SENT_BACK_LINK[stage] ?? '/performance';
    if (stage === 'SELF') recipients.push('SUBJECT_EMPLOYEE');
    else if (stage === 'MANAGER') recipients.push('SUBJECT_MANAGER_L1');
    else if (stage === 'REVIEWER') {
      const r = await reviewerExpr();
      if (r) recipients.push(r);
    }
  }

  const kpiCount = set.kras.reduce((s, k) => s + k._count.kpis, 0);
  await emitPlatformEvent(companyId, eventCode, {
    moduleCode: PERFORMANCE_MODULE_CODE,
    sourceEntityType: 'EmployeeGoalSet',
    sourceEntityId: set.id,
    subjectEmpId: set.employeeId,
    requesterEmpId: requesterEmpId ?? undefined,
    recipients,
    linkPath,
    data: {
      Goal: {
        Cycle: set.cycle.name,
        CycleCode: set.cycle.code,
        CycleEnd: set.cycle.endDate,
        Template: template?.name ?? null,
        KraCount: set.kras.length,
        KpiCount: kpiCount,
        DueDate: set.selfAssessmentDueAt,
        EmployeeRemark: set.employeeRemark,
        ReturnRemark: set.returnRemark,
        ReturnedTo: stageLabel(set.returnedToStage),
        ReturnedBy: stageLabel(set.returnedByStage),
        Score: fmtNum(set.overallScore),
        KpiScore: fmtNum(set.kpiScorePct ?? set.overallAchievementPct),
        CompetencyScore: fmtNum(set.competencyScorePct),
        Grade: set.ratingScale?.grade ?? null,
        Rating: set.ratingScale?.label ?? null,
      },
    },
  });
}

/** KPI target revision requested by a manager → HR; decided → manager (+ employee when approved). */
export function notifyKpiRevision(companyId: number, revisionId: number, opts: { actorUserId?: number | null } = {}): void {
  void sendKpiRevision(companyId, revisionId, opts).catch((err) => {
    console.warn(`[performance/notify] KPI revision ${revisionId} failed:`, (err as Error).message);
  });
}

export async function sendKpiRevision(companyId: number, revisionId: number, opts: { actorUserId?: number | null } = {}) {
  const rev = await prisma.kpiRevision.findFirst({
    where: { id: revisionId, goalKpi: { goalKra: { goalSet: { companyId } } } },
    include: {
      goalKpi: {
        select: {
          description: true, unit: true,
          goalKra: { select: { kraName: true, goalSet: { select: { employeeId: true, cycle: { select: { name: true } } } } } },
        },
      },
    },
  });
  if (!rev) return;
  const eventCode =
    rev.status === 'approved' ? 'PMS_KPI_REVISION_APPROVED'
    : rev.status === 'rejected' ? 'PMS_KPI_REVISION_REJECTED'
    : 'PMS_KPI_REVISION_REQUESTED';
  const recipients = eventCode === 'PMS_KPI_REVISION_REQUESTED' || !rev.requestedByUserId ? [] : [`USER:${rev.requestedByUserId}`];
  const requesterEmpId = await employeeIdOfUser(companyId, eventCode === 'PMS_KPI_REVISION_REQUESTED' ? rev.requestedByUserId : opts.actorUserId);
  const set = rev.goalKpi.goalKra.goalSet;

  await emitPlatformEvent(companyId, eventCode, {
    moduleCode: PERFORMANCE_MODULE_CODE,
    sourceEntityType: 'KpiRevision',
    sourceEntityId: rev.id,
    subjectEmpId: set.employeeId,
    requesterEmpId: requesterEmpId ?? undefined,
    recipients,
    linkPath: LINK[eventCode],
    data: {
      Revision: {
        Kpi: rev.goalKpi.description,
        Kra: rev.goalKpi.goalKra.kraName,
        Cycle: set.cycle.name,
        Unit: rev.goalKpi.unit,
        OldTarget: fmtNum(rev.originalTarget),
        NewTarget: fmtNum(rev.revisedTarget),
        EffectiveFrom: rev.revisionDate,
        Reason: rev.reason,
        RejectionReason: rev.rejectionReason,
      },
    },
  });
}
