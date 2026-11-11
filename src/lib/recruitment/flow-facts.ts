/**
 * Loads the facts computeFlow needs for many candidates in one go, so the
 * pipeline does not run a dozen queries per row.
 */

import type { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { computeFlow, type CandidateFlow, type DocStageFacts } from './flow';
import { gateFromRecords } from './document-rules';
import { recruitmentRole } from './access';
import { CAN } from './access-rules';
import { getActor } from './interview-rules';
import { listPendingApprovals } from './pending-approvals';
import { OPEN_INTERNSHIP_STATUSES, candidateEmploymentTypes, internshipLetterDocs, isInternType } from './internship-track';

const firstByCandidate = <T extends { candidateId: number }>(rows: T[]) => {
  const m = new Map<number, T>();
  for (const r of rows) if (!m.has(r.candidateId)) m.set(r.candidateId, r);
  return m;
};

export interface FlowCandidate {
  id: number;
  departmentId: number | null;
  designationId: number | null;
  createdAt: Date;
  experienceType: string | null;
  convertedEmployeeId: number | null;
  currentStatus?: { statusCode: string; statusName: string } | null;
}

const toDocFacts = (g: { ok: boolean; missing: string[]; notVerified: string[]; required: unknown[] }): DocStageFacts => ({
  ok: g.ok,
  missing: g.missing,
  notVerified: g.notVerified,
  requiredCount: g.required.length,
});

const endOfUtcDay = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 23, 59, 59, 999));

export async function loadFlows(candidates: FlowCandidate[]): Promise<Map<number, CandidateFlow>> {
  const out = new Map<number, CandidateFlow>();
  if (candidates.length === 0) return out;
  const ids = candidates.map((c) => c.id);

  const [schedules, offers, appointments, joinings, pendingChecklist, calls, docTypes, docs, allLevels, processes, postingRows, internships, internLetters] = await Promise.all([
    prisma.interviewSchedule.findMany({
      where: { candidateId: { in: ids }, status: { not: 'Cancelled' } },
      select: {
        id: true, candidateId: true, interviewLevelId: true, status: true, scheduledDate: true, startTime: true, interviewerId: true,
        interviewLevel: { select: { levelName: true } },
        interviewer: { select: { firstName: true, lastName: true } },
        evaluationSummary: { select: { id: true, result: true, overrideStatus: true } },
      },
      orderBy: [{ scheduledDate: 'asc' }, { id: 'asc' }],
    }),
    prisma.offerLetter.findMany({ where: { candidateId: { in: ids } }, orderBy: { createdAt: 'desc' }, select: { id: true, candidateId: true, offerNo: true, status: true, acceptedAt: true, employmentType: true } }),
    prisma.appointmentOrder.findMany({ where: { candidateId: { in: ids } }, orderBy: { createdAt: 'desc' }, select: { candidateId: true, apptNo: true, status: true } }),
    prisma.candidateJoining.findMany({ where: { candidateId: { in: ids } }, select: { id: true, candidateId: true, approvalStatus: true, joiningStatus: true } }),
    prisma.candidateChecklistItem.findMany({ where: { candidateId: { in: ids }, status: 'Not Received', checklistMaster: { mandatory: true } }, select: { candidateId: true } }),
    prisma.callInterview.findMany({ where: { candidateId: { in: ids } }, orderBy: { createdAt: 'desc' }, select: { candidateId: true, callOutcome: true } }),
    prisma.documentType.findMany({ where: { isActive: true, deletedAt: null } }),
    prisma.candidateDocument.findMany({ where: { candidateId: { in: ids } }, select: { candidateId: true, documentTypeId: true, status: true } }),
    prisma.interviewLevel.findMany({ where: { deletedAt: null }, select: { id: true, levelName: true, sequenceNo: true, mandatory: true, isActive: true } }),
    prisma.interviewProcess.findMany({
      where: { isActive: true, deletedAt: null },
      orderBy: { effectiveFrom: 'desc' },
      select: {
        departmentId: true, designationId: true, effectiveFrom: true,
        levels: { orderBy: { sequence: 'asc' }, select: { interviewLevelId: true, mandatory: true, interviewLevel: { select: { levelName: true } } } },
      },
    }),
    // Internship track: the Job Opening's employment type, the internship record and its letters.
    prisma.candidate.findMany({ where: { id: { in: ids } }, select: { id: true, jobPostingId: true } }),
    prisma.internship.findMany({ where: { candidateId: { in: ids } }, orderBy: { id: 'desc' }, select: { id: true, candidateId: true, internId: true, status: true } }),
    internshipLetterDocs(ids),
  ]);
  const employmentTypes = await candidateEmploymentTypes(postingRows);
  const internshipMap = firstByCandidate(internships);

  const firstBy = <T extends { candidateId: number }>(rows: T[]) => {
    const m = new Map<number, T>();
    for (const r of rows) if (!m.has(r.candidateId)) m.set(r.candidateId, r);
    return m;
  };
  const group = <T extends { candidateId: number }>(rows: T[]) => {
    const m = new Map<number, T[]>();
    for (const r of rows) (m.get(r.candidateId) ?? m.set(r.candidateId, []).get(r.candidateId)!).push(r);
    return m;
  };

  const scheduleMap = group(schedules);
  const offerMap = firstBy(offers);
  const apptMap = firstBy(appointments);
  const joiningMap = firstBy(joinings);
  const callMap = firstBy(calls);
  const docMap = group(docs);
  const checklistCount = new Map<number, number>();
  for (const c of pendingChecklist) checklistCount.set(c.candidateId, (checklistCount.get(c.candidateId) ?? 0) + 1);
  const levelById = new Map(allLevels.map((l) => [l.id, l]));
  const activeLevels = allLevels.filter((l) => l.isActive).sort((a, b) => a.sequenceNo - b.sequenceNo);

  for (const c of candidates) {
    const mine = scheduleMap.get(c.id) ?? [];
    const open = mine.find((s) => s.status === 'Pending' || s.status === 'Scheduled') ?? null;
    const pendingOverrideId = mine.find((s) => s.evaluationSummary?.overrideStatus === 'Pending')?.evaluationSummary?.id ?? null;

    // Latest completed result per level (schedules are oldest first).
    const lastResult = new Map<number, string | null>();
    for (const s of mine) if (s.status === 'Completed') lastResult.set(s.interviewLevelId, s.evaluationSummary?.result ?? null);
    const passed = new Set(mine.filter((s) => s.status === 'Completed' && s.evaluationSummary?.result === 'Pass').map((s) => s.interviewLevelId));

    let nextLevel: { name: string; retry: boolean; mandatory: boolean } | null = null;
    const proc = c.departmentId && c.designationId
      ? processes.find((p) => p.departmentId === c.departmentId && p.designationId === c.designationId && p.effectiveFrom <= endOfUtcDay(c.createdAt))
      : undefined;
    if (proc) {
      const next = proc.levels.find((l) => l.mandatory && !passed.has(l.interviewLevelId));
      if (next) nextLevel = { name: next.interviewLevel.levelName, retry: lastResult.get(next.interviewLevelId) === 'Re-interview', mandatory: true };
    } else {
      // No process: the active levels are the rounds. The master can hold two rows for one
      // round (L2 and LEVEL_2) and passing either passes the round — even an inactive one.
      const passedRounds = new Set([...passed].map((id) => levelById.get(id)?.sequenceNo));
      const next = activeLevels.find((l) => !passedRounds.has(l.sequenceNo));
      if (next) {
        const siblingRetry = allLevels.some((l) => l.sequenceNo === next.sequenceNo && lastResult.get(l.id) === 'Re-interview');
        nextLevel = { name: next.levelName, retry: siblingRetry, mandatory: next.mandatory };
      }
    }

    const offer = offerMap.get(c.id) ?? null;
    const internship = internshipMap.get(c.id) ?? null;
    const appliedAsIntern = isInternType(employmentTypes.get(c.id));
    const internTrack =
      internship?.status !== 'Converted' && (appliedAsIntern || (internship != null && OPEN_INTERNSHIP_STATUSES.includes(internship.status)));
    const letters = internLetters.get(c.id);
    const records = docMap.get(c.id) ?? [];
    const gateFor = (stage: 'BEFORE_OFFER' | 'BEFORE_JOINING') =>
      toDocFacts(gateFromRecords(docTypes, records, c, offer?.employmentType ?? (internTrack ? (employmentTypes.get(c.id) ?? 'Intern') : null), stage));
    const joining = joiningMap.get(c.id) ?? null;
    const appt = apptMap.get(c.id) ?? null;

    out.set(
      c.id,
      computeFlow({
        candidateId: c.id,
        statusCode: c.currentStatus?.statusCode ?? null,
        statusName: c.currentStatus?.statusName ?? null,
        converted: c.convertedEmployeeId != null,
        lastCallOutcome: callMap.get(c.id)?.callOutcome ?? null,
        openInterview: open && {
          id: open.id,
          levelName: open.interviewLevel.levelName,
          scheduledDate: open.scheduledDate,
          startTime: open.startTime,
          interviewerId: open.interviewerId,
          interviewerName: `${open.interviewer.firstName} ${open.interviewer.lastName}`.trim(),
        },
        pendingOverrideId,
        nextLevel,
        offer: offer && { id: offer.id, offerNo: offer.offerNo, status: offer.status, acceptedAt: offer.acceptedAt },
        appointment: appt && { apptNo: appt.apptNo, status: appt.status },
        joining: joining && { id: joining.id, approvalStatus: joining.approvalStatus, joiningStatus: joining.joiningStatus },
        checklistPending: checklistCount.get(c.id) ?? 0,
        docsBeforeOffer: gateFor('BEFORE_OFFER'),
        docsBeforeJoining: gateFor('BEFORE_JOINING'),
        intern: {
          track: internTrack,
          internship: internship && {
            id: internship.id,
            internId: internship.internId,
            status: internship.status,
            acceptanceIssued: !!letters?.acceptance,
            completionIssued: !!letters?.completion,
          },
        },
      }),
    );
  }
  return out;
}

/**
 * The flows, with `canAct` filled in for the signed-in user:
 *   HR actions       anyone whose role can work the module
 *   Evaluate         the assigned interviewer (Super Admin always)
 *   Selection,       anyone who can work the module and whose approval queue shows
 *   Override         the step (never the person who raised it)
 *   Approve Joining  the employees named in the Joining Approval Matrix, or anyone
 *                    who can work the module when no rule applies
 */
export async function loadFlowsForActor(request: NextRequest, candidates: FlowCandidate[]): Promise<Map<number, CandidateFlow>> {
  const flows = await loadFlows(candidates);
  const [role, actor] = await Promise.all([recruitmentRole(request), getActor(request)]);
  const work = CAN[role].work;
  const all = [...flows.values()];

  const needsQueue = all.some((f) => f.approval && f.approval.entityType !== 'Joining');
  const queue = needsQueue ? await listPendingApprovals(actor).catch(() => []) : [];
  const inQueue = new Set(queue.map((p) => `${p.entityType}:${p.entityId}`));

  const needsMatrix = all.some((f) => f.approval?.entityType === 'Joining');
  const joiningRules = needsMatrix
    ? await prisma.joiningApprovalMatrix.findMany({ where: { isActive: true, deletedAt: null }, select: { departmentId: true, approverId: true } })
    : [];
  const deptOf = new Map(candidates.map((c) => [c.id, c.departmentId]));

  for (const [id, f] of flows) {
    if (!f.action) continue;
    if (f.action.owner === 'hr') {
      f.canAct = work;
    } else if (f.action.owner === 'interviewer') {
      f.canAct = actor.isSuperAdmin || (actor.employeeId !== null && actor.employeeId === f.interviewerEmployeeId);
    } else if (f.approval?.entityType === 'Joining') {
      const rules = joiningRules.filter((r) => r.departmentId == null || r.departmentId === deptOf.get(id));
      f.canAct = actor.isSuperAdmin || (rules.length > 0 ? rules.some((r) => r.approverId === actor.employeeId) : work);
      // An Admin needs no joining approval: the next thing for them is the conversion itself.
      if (CAN[role].skipApprovals) {
        f.canAct = true;
        f.action = { ...f.action, label: 'Convert to Employee' };
        f.statusText = 'Checklist complete';
        f.waitingOn = null;
      }
    } else if (f.approval) {
      f.canAct = work && inQueue.has(`${f.approval.entityType}:${f.approval.entityId}`);
    }
  }
  return flows;
}
