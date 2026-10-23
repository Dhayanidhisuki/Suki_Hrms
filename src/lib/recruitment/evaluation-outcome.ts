/**
 * What happens to a candidate once an interview result is final — shared by the
 * evaluation submit route and by the override-approval decision, so both move
 * the candidate identically.
 */

import type { Prisma, PrismaClient } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { interviewLevelCode, setCandidateStatus } from './status-transitions';
import { levelProgress, remainingMandatory, resolveProcess } from './interview-rules';
import { triggerRejectionEmail } from './email-automation';
import { EVT, sendRecruitmentEmail } from './mailer';

type Db = PrismaClient | Prisma.TransactionClient;

export type FinalResult = 'Pass' | 'Fail' | 'Hold' | 'Re-interview';

/** Result implied by an interviewer recommendation. */
export function resultForRecommendation(recommendation: string): FinalResult {
  if (recommendation === 'Hold') return 'Hold';
  if (recommendation === 'Re-interview') return 'Re-interview';
  return recommendation === 'Select' || recommendation === 'Next Level' ? 'Pass' : 'Fail';
}

/**
 * Where a candidate who just passed `interviewLevelId` goes next: the following
 * mandatory level of their Interview Process (INTERVIEW_LEVEL_n), or document
 * verification when none is left.
 */
export async function computePassTarget(
  candidate: { id: number; departmentId: number | null; designationId: number | null; createdAt: Date },
  interviewLevelId: number,
  recommendation: string,
): Promise<string> {
  const proc = await resolveProcess(candidate);
  if (proc) {
    const progress = await levelProgress(candidate.id);
    const cur = progress.get(interviewLevelId) ?? { lastResult: null, passed: false, attempts: 0, hasOpen: true };
    progress.set(interviewLevelId, { ...cur, passed: true });
    const left = remainingMandatory(proc, progress);
    if (left.length) {
      const idx = proc.levels.findIndex((l) => l.interviewLevelId === left[0].interviewLevelId);
      return interviewLevelCode(idx + 1);
    }
    return 'DOCUMENT_VERIFICATION';
  }
  if (recommendation === 'Next Level') {
    // No Interview Process: the active levels are the rounds. "Next Level" only means something while a
    // round is left — after the last one the candidate goes to document verification instead of
    // staying at an interview stage with nothing to schedule.
    const levels = await prisma.interviewLevel.findMany({ where: { isActive: true, deletedAt: null }, select: { id: true, sequenceNo: true } });
    const progress = await levelProgress(candidate.id);
    const next = nextRoundNumber(levels, new Set([...progress].filter(([, p]) => p.passed).map(([id]) => id)), interviewLevelId);
    return next === null ? 'DOCUMENT_VERIFICATION' : interviewLevelCode(next);
  }
  return 'DOCUMENT_VERIFICATION';
}

/**
 * 1-based number of the next round still to be done, or null when every round is passed.
 * A round is a sequence number: the master can hold two level rows for one round (e.g. L2 and
 * LEVEL_2), and passing either passes the round.
 */
export function nextRoundNumber(
  levels: { id: number; sequenceNo: number }[],
  passedLevelIds: Set<number>,
  justPassedLevelId: number,
): number | null {
  const rounds = [...new Set(levels.map((l) => l.sequenceNo))].sort((a, b) => a - b);
  const passedRounds = new Set(levels.filter((l) => passedLevelIds.has(l.id) || l.id === justPassedLevelId).map((l) => l.sequenceNo));
  const next = rounds.find((r) => !passedRounds.has(r));
  return next === undefined ? null : rounds.indexOf(next) + 1;
}

export interface OutcomeArgs {
  candidateId: number;
  result: FinalResult;
  passTarget: string;
  levelName: string;
  scoreNote: string;
  actorUserId: number | null;
}

/** Moves the candidate: Pass → next level/documents, Hold → ON_HOLD, Fail → REJECTED, Re-interview → no move. */
export async function applyOutcome(db: Db, a: OutcomeArgs): Promise<void> {
  switch (a.result) {
    case 'Pass':
      await setCandidateStatus(a.candidateId, a.passTarget, {
        action: a.passTarget === 'DOCUMENT_VERIFICATION' ? `Interview passed — ${a.levelName}` : `Cleared ${a.levelName} — next interview level`,
        remarks: a.scoreNote,
        performedById: a.actorUserId,
      }, db);
      break;
    case 'Hold':
      await setCandidateStatus(a.candidateId, 'ON_HOLD', { action: `On hold after ${a.levelName}`, remarks: a.scoreNote, performedById: a.actorUserId }, db);
      break;
    case 'Fail':
      await setCandidateStatus(a.candidateId, 'REJECTED', { action: `Rejected at ${a.levelName}`, remarks: a.scoreNote, performedById: a.actorUserId }, db);
      break;
    default:
      // Re-interview keeps the stage; the next step becomes "Schedule Interview".
      break;
  }
}

/**
 * After an interview result is final: Fail → rejection email, Hold → on-hold
 * email, and a candidate who has cleared every round → "you cleared the rounds".
 * Outside any transaction; never blocks the caller.
 */
export async function notifyOutcome(candidateId: number, result: FinalResult, passTarget: string): Promise<void> {
  try {
    if (result === 'Fail') await sendRejectionIfFailed(candidateId, result);
    else if (result === 'Hold') await sendRecruitmentEmail({ candidateId, event: EVT.ON_HOLD, triggeredBy: 'Auto' });
    else if (result === 'Pass' && passTarget === 'DOCUMENT_VERIFICATION') await sendRecruitmentEmail({ candidateId, event: EVT.INTERVIEW_SELECTED, triggeredBy: 'Auto' });
  } catch { /* email problems must not fail the evaluation */ }
}

/** Rejection email — outside any transaction, never blocks the caller. */
export async function sendRejectionIfFailed(candidateId: number, result: FinalResult): Promise<void> {
  if (result !== 'Fail') return;
  try {
    const c = await prisma.candidate.findUnique({ where: { id: candidateId }, select: { email: true, firstName: true, lastName: true } });
    if (c?.email) await triggerRejectionEmail(candidateId, c.email, `${c.firstName} ${c.lastName}`, null, null);
  } catch { /* email logging failure must not fail the evaluation */ }
}
