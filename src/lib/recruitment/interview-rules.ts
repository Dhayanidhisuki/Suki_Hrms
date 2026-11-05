/**
 * Interview workflow rules shared by the schedule and evaluate routes
 * (BRD §4.6–4.11, masters §1–§4).
 *
 *  - which levels a candidate must pass (Interview Process for their
 *    department + designation, effective on the date they applied),
 *  - level gating (a level opens only after every earlier mandatory level passed),
 *  - panel eligibility (Interview Panel master),
 *  - Mode rules (Online → link, In-person → Unit, Phone → nothing),
 *  - score calculation with per-criterion minimums, mandatory criteria and
 *    PASS / FAIL / HOLD outcomes,
 *  - who is the signed-in employee.
 */

import type { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';

/* ------------------------------------------------------------------ actor */

export interface Actor {
  userId: number | null;
  employeeId: number | null;
  isSuperAdmin: boolean;
  /** Company Admin or Super Admin: needs no approval in Recruitment (see CAN.skipApprovals). */
  isRecruitmentAdmin?: boolean;
}

/** The signed-in user and the employee record linked to that login (Employee.userId). */
export async function getActor(request: NextRequest): Promise<Actor> {
  const userId = Number(request.headers.get('x-user-id')) || null;
  const isSuperAdmin = request.headers.get('x-is-superadmin') === 'true';
  let employeeId: number | null = null;
  if (userId) {
    const emp = await prisma.employee.findFirst({ where: { userId }, select: { id: true } });
    employeeId = emp?.id ?? null;
  }
  return { userId, employeeId, isSuperAdmin, isRecruitmentAdmin: isSuperAdmin || request.headers.get('x-role-code') === 'company-admin' };
}

/* ---------------------------------------------------------------- process */

export interface ProcessLevelInfo {
  interviewLevelId: number;
  interviewTypeId: number;
  sequence: number;
  mandatory: boolean;
  passScore: number | null;
  levelCode: string;
  levelName: string;
  isActive: boolean;
}

export interface ResolvedProcess {
  id: number;
  processName: string;
  effectiveFrom: Date;
  levels: ProcessLevelInfo[];
}

/**
 * The Interview Process that applies to a candidate: active, matching their
 * department + designation, and the latest one effective on or before the day
 * they applied (BRD §11 — a candidate created before a new version keeps the
 * old one). Returns null when none is configured.
 */
export async function resolveProcess(candidate: {
  departmentId: number | null;
  designationId: number | null;
  createdAt: Date;
}): Promise<ResolvedProcess | null> {
  if (!candidate.departmentId || !candidate.designationId) return null;
  // "Effective from" is a date: a process that starts today covers a candidate who applied earlier today.
  const appliedOn = candidate.createdAt;
  const endOfApplyDay = new Date(Date.UTC(appliedOn.getUTCFullYear(), appliedOn.getUTCMonth(), appliedOn.getUTCDate(), 23, 59, 59, 999));
  const process = await prisma.interviewProcess.findFirst({
    where: {
      departmentId: candidate.departmentId,
      designationId: candidate.designationId,
      isActive: true,
      deletedAt: null,
      effectiveFrom: { lte: endOfApplyDay },
    },
    orderBy: { effectiveFrom: 'desc' },
    include: { levels: { include: { interviewLevel: true }, orderBy: { sequence: 'asc' } } },
  });
  if (!process) return null;
  return {
    id: process.id,
    processName: process.processName,
    effectiveFrom: process.effectiveFrom,
    levels: process.levels.map((l) => ({
      interviewLevelId: l.interviewLevelId,
      interviewTypeId: l.interviewTypeId,
      sequence: l.sequence,
      mandatory: l.mandatory,
      passScore: l.passScore == null ? null : Number(l.passScore),
      levelCode: l.interviewLevel.levelCode,
      levelName: l.interviewLevel.levelName,
      isActive: l.interviewLevel.isActive && l.interviewLevel.deletedAt === null,
    })),
  };
}

export interface LevelProgress {
  /** Latest completed result for the level (Pass / Fail / Hold / Re-interview) or null if never completed. */
  lastResult: string | null;
  passed: boolean;
  /** Completed + currently open schedules at this level. */
  attempts: number;
  hasOpen: boolean;
}

export async function levelProgress(candidateId: number): Promise<Map<number, LevelProgress>> {
  const schedules = await prisma.interviewSchedule.findMany({
    where: { candidateId, status: { not: 'Cancelled' } },
    include: { evaluationSummary: { select: { result: true } } },
    orderBy: [{ scheduledDate: 'asc' }, { id: 'asc' }],
  });
  const out = new Map<number, LevelProgress>();
  for (const s of schedules) {
    const cur = out.get(s.interviewLevelId) ?? { lastResult: null, passed: false, attempts: 0, hasOpen: false };
    cur.attempts += 1;
    if (s.status === 'Completed') {
      cur.lastResult = s.evaluationSummary?.result ?? null;
      if (cur.lastResult === 'Pass') cur.passed = true;
    } else {
      cur.hasOpen = true;
    }
    out.set(s.interviewLevelId, cur);
  }
  return out;
}

/** Mandatory process levels (active) that are still not passed, in sequence order. */
export function remainingMandatory(proc: ResolvedProcess, progress: Map<number, LevelProgress>, ignoreLevelId?: number): ProcessLevelInfo[] {
  return proc.levels.filter((l) => l.mandatory && l.interviewLevelId !== ignoreLevelId && !progress.get(l.interviewLevelId)?.passed);
}

/* ------------------------------------------------------------------ panel */

/**
 * Employees eligible to interview a candidate at a level (Interview Panel
 * master, rows for the candidate's department/designation or global ones).
 * `restricted` is false when the master holds no panel for the level — then
 * any employee may be chosen, so existing set-ups keep working.
 */
export async function eligibleInterviewerIds(
  candidate: { departmentId: number | null; designationId: number | null },
  interviewLevelId: number,
): Promise<{ restricted: boolean; ids: number[] }> {
  const rows = await prisma.interviewPanel.findMany({
    where: {
      interviewLevelId,
      isActive: true,
      deletedAt: null,
      AND: [
        { OR: [{ departmentId: null }, ...(candidate.departmentId ? [{ departmentId: candidate.departmentId }] : [])] },
        { OR: [{ designationId: null }, ...(candidate.designationId ? [{ designationId: candidate.designationId }] : [])] },
      ],
    },
    select: { eligibleInterviewerId: true },
  });
  const ids = [...new Set(rows.map((r) => r.eligibleInterviewerId))];
  return { restricted: rows.length > 0, ids };
}

/* -------------------------------------------------------------- scheduling */

export interface ScheduleInput {
  interviewLevelId: number;
  interviewTypeId: number;
  interviewerId: number;
  mode: string;
  locationOrLink?: string | null;
  unitId?: number | null;
  scheduledDate?: Date | null;
  startTime?: string | null;
  endTime?: string | null;
}

/** The three modes the schedule form offers. */
export const INTERVIEW_MODES = ['Online', 'In-person', 'Phone'] as const;
export type InterviewMode = (typeof INTERVIEW_MODES)[number];

/** An Interview Type's mode ("Physical" in the master) as the Mode to pre-select. */
export function defaultModeForType(typeMode: string | null | undefined): InterviewMode {
  if (typeMode === 'Physical' || typeMode === 'In-person') return 'In-person';
  if (typeMode === 'Phone') return 'Phone';
  return 'Online';
}

/**
 * What the chosen Mode needs: Online a link, In-person a Unit, Phone nothing.
 * The Interview Type's own mode only pre-selects the Mode; it does not decide this
 * (it used to, so an In-person pick on an Online type still demanded a meeting link).
 * Returns the problem, or null.
 */
export function modeProblem(input: { mode: string; locationOrLink?: string | null; unitId?: number | null }): string | null {
  if (!(INTERVIEW_MODES as readonly string[]).includes(input.mode)) return `Mode must be one of ${INTERVIEW_MODES.join(', ')}.`;
  if (input.mode === 'Online' && !(input.locationOrLink ?? '').trim()) return 'This is an online interview — enter the meeting link.';
  if (input.mode === 'In-person' && !input.unitId) return 'This is an in-person interview — choose the Unit.';
  return null;
}

/** Date and time checks: not in the past (India time), End after Start. Returns the problem, or null. */
export function scheduleTimeProblem(input: { scheduledDate?: Date | null; startTime?: string | null; endTime?: string | null }, now = new Date()): string | null {
  const start = input.startTime ?? '';
  if (input.endTime && start && input.endTime <= start) return 'End time must be after the start time.';
  if (!input.scheduledDate) return null;
  const istNow = new Date(now.getTime() + 330 * 60_000).toISOString();
  const today = istNow.slice(0, 10);
  const day = input.scheduledDate.toISOString().slice(0, 10);
  if (day < today) return 'The interview date cannot be in the past.';
  if (day === today && start && start < istNow.slice(11, 16)) return 'The start time has already passed today.';
  return null;
}

export class RuleError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

const CLOSED_STATUS = new Set(['REJECTED', 'WITHDRAWN', 'CANCELLED', 'EMPLOYEE_CREATED', 'JOINED']);

/** Throws RuleError with a user-readable message when the interview must not be scheduled. */
export async function assertCanSchedule(
  candidate: { id: number; departmentId: number | null; designationId: number | null; createdAt: Date; currentStatusCode: string | null },
  input: ScheduleInput,
): Promise<ResolvedProcess | null> {
  if (candidate.currentStatusCode && CLOSED_STATUS.has(candidate.currentStatusCode)) {
    throw new RuleError(`This candidate is ${candidate.currentStatusCode.replace(/_/g, ' ').toLowerCase()} — no further interviews can be scheduled.`, 409);
  }

  const pendingOverride = await prisma.interviewEvaluationSummary.count({
    where: { overrideStatus: 'Pending', schedule: { candidateId: candidate.id } },
  });
  if (pendingOverride > 0) {
    throw new RuleError('An interview-result override for this candidate is awaiting approval — wait for the decision before scheduling the next interview.', 409);
  }

  const [level, type] = await Promise.all([
    prisma.interviewLevel.findFirst({ where: { id: input.interviewLevelId, deletedAt: null } }),
    prisma.interviewType.findFirst({ where: { id: input.interviewTypeId, deletedAt: null } }),
  ]);
  if (!level) throw new RuleError('Interview level not found');
  if (!type) throw new RuleError('Interview type not found');
  if (!level.isActive) throw new RuleError(`Level ${level.levelName} is inactive and cannot be assigned.`);
  if (!type.isActive) throw new RuleError(`Interview type ${type.typeName} is inactive and cannot be assigned.`);

  // Level gating
  const proc = await resolveProcess(candidate);
  const progress = await levelProgress(candidate.id);
  if (proc) {
    const entry = proc.levels.find((l) => l.interviewLevelId === level.id);
    if (!entry) throw new RuleError(`${level.levelName} is not part of the interview process "${proc.processName}" for this candidate.`);
    const blocking = proc.levels.find(
      (l) => l.mandatory && l.sequence < entry.sequence && !progress.get(l.interviewLevelId)?.passed,
    );
    if (blocking) {
      throw new RuleError(`${blocking.levelName} (mandatory) must be passed before ${level.levelName} can be scheduled.`, 409);
    }
  }

  // With no interview process every level is offered, and the master can hold two
  // levels for the same step (same sequence, e.g. L2 and LEVEL_2) — passing or
  // scheduling one of them covers the step.
  if (!proc) {
    const siblings = await prisma.interviewLevel.findMany({
      where: { sequenceNo: level.sequenceNo, id: { not: level.id }, isActive: true, deletedAt: null },
      select: { id: true, levelName: true },
    });
    for (const sib of siblings) {
      const sp = progress.get(sib.id);
      if (sp?.passed) throw new RuleError(`The candidate has already passed step ${level.sequenceNo} (${sib.levelName}).`, 409);
      if (sp?.hasOpen) throw new RuleError(`Step ${level.sequenceNo} already has an interview scheduled (${sib.levelName}).`, 409);
    }
  }

  const prog = progress.get(level.id);
  if (prog?.hasOpen) throw new RuleError(`${level.levelName} already has an interview scheduled for this candidate.`, 409);
  if (prog?.passed) throw new RuleError(`The candidate has already passed ${level.levelName}.`, 409);
  if (prog?.lastResult === 'Fail') throw new RuleError(`The candidate failed ${level.levelName}.`, 409);
  if (prog?.lastResult === 'Re-interview' && !level.allowReinterview) {
    throw new RuleError(`Re-interview is not allowed for ${level.levelName}.`, 409);
  }
  if (level.maxAttempts && (prog?.attempts ?? 0) >= level.maxAttempts) {
    throw new RuleError(`${level.levelName} allows at most ${level.maxAttempts} attempt(s); the limit is reached.`, 409);
  }

  // Panel eligibility
  if (type.interviewerRequired || input.interviewerId) {
    const panel = await eligibleInterviewerIds(candidate, level.id);
    if (panel.restricted && !panel.ids.includes(input.interviewerId)) {
      throw new RuleError(`That interviewer is not on the interview panel for ${level.levelName}. Choose one of the eligible interviewers.`);
    }
  }

  // Mode and time rules
  const problem = modeProblem(input) ?? scheduleTimeProblem(input);
  if (problem) throw new RuleError(problem);
  return proc;
}

/**
 * What to store for the interview's place. Only the chosen Mode's fields are kept, and
 * `locationOrLink` stays the one line emails and the portal print: the link when online,
 * "Unit — spot" when in person. The Unit must be an active one of the signed-in company.
 */
export async function resolveInterviewPlace(
  input: { mode: string; locationOrLink?: string | null; unitId?: number | null; meetingSpot?: string | null },
  request: NextRequest,
): Promise<{ locationOrLink: string | null; unitId: number | null; meetingSpot: string | null } | { error: string }> {
  if (input.mode === 'Online') return { locationOrLink: input.locationOrLink?.trim() || null, unitId: null, meetingSpot: null };
  if (input.mode !== 'In-person') return { locationOrLink: null, unitId: null, meetingSpot: null };

  const companyId = Number(request.headers.get('x-company-id')) || undefined;
  const unit = await prisma.unit.findFirst({ where: { id: input.unitId ?? -1, isActive: true, deletedAt: null, ...(companyId ? { companyId } : {}) }, select: { id: true, name: true } });
  if (!unit) return { error: 'Choose an active Unit from the list.' };
  const spot = input.meetingSpot?.trim() || null;
  return { locationOrLink: spot ? `${unit.name} — ${spot}` : unit.name, unitId: unit.id, meetingSpot: spot };
}

/* ------------------------------------------------------------ snapshot */

export interface ScoreSnapshot {
  capturedAt?: string;
  process?: { id: number; processName: string; effectiveFrom: string } | null;
  level?: {
    id: number; levelCode: string; levelName: string; sequenceNo: number; mandatory: boolean;
    minPassingScore: number | null; maxAttempts: number | null; autoProgressNext: boolean; allowReinterview: boolean;
  };
  type?: { id: number; typeName: string; mode: string; scoreRequired: boolean; remarksRequired: boolean; evaluationRequired: boolean };
  criteria: Array<{
    criteriaId: number; criteriaName?: string; maxScore: number; minScore: number; weightage: number;
    passingScore: number; ratingScale?: string; mandatory?: boolean; remarksRequired?: boolean;
  }>;
}

export function parseSnapshot(raw: string | null | undefined): ScoreSnapshot {
  try {
    const p = JSON.parse(raw ?? '{}');
    return { ...p, criteria: Array.isArray(p.criteria) ? p.criteria : [] };
  } catch {
    return { criteria: [] };
  }
}

/* --------------------------------------------------------------- scoring */

export interface ScoreInput { criteriaId: number; score: number; maxScore: number; remarks?: string | null }

export interface ScoreOutcome {
  totalScore: number;
  weightedPercent: number;
  passingScore: number;
  /** Per-criterion minimums that were not met. */
  belowMinimum: string[];
  /** Pass/Fail purely from the configuration (before any recommendation). */
  computed: 'Pass' | 'Fail';
}

/**
 * Weighted score = Σ(score / max × weightage) / Σ(weightage) × 100, with equal
 * weight when no weightage is configured. FAIL when below the passing score
 * (level minimum, else the score configuration's) or when any criterion with a
 * configured minimum scores below it — even if the overall score passes.
 */
export function computeScore(snapshot: ScoreSnapshot, evals: ScoreInput[]): ScoreOutcome {
  const cfg = new Map(snapshot.criteria.map((c) => [c.criteriaId, c]));
  let totalScore = 0;
  let weighted = 0;
  let totalWeight = 0;
  let ratioSum = 0;
  const belowMinimum: string[] = [];

  for (const ev of evals) {
    const c = cfg.get(ev.criteriaId);
    const max = (c?.maxScore ?? ev.maxScore) || 1;
    const weight = c?.weightage ?? 0;
    totalScore += ev.score;
    weighted += (ev.score / max) * weight;
    totalWeight += weight;
    ratioSum += ev.score / max;
    if (c && c.minScore > 0 && ev.score < c.minScore) belowMinimum.push(c.criteriaName ?? `Criteria ${ev.criteriaId}`);
  }

  const weightedPercent = totalWeight > 0 ? (weighted / totalWeight) * 100 : evals.length ? (ratioSum / evals.length) * 100 : 0;
  const passingScore = snapshot.level?.minPassingScore ?? snapshot.criteria[0]?.passingScore ?? 70;
  const computed = weightedPercent >= passingScore && belowMinimum.length === 0 ? 'Pass' : 'Fail';
  return { totalScore, weightedPercent, passingScore, belowMinimum, computed };
}
