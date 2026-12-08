/**
 * Appraisal evidence — 360 feedback (2026-12-08).
 *
 * The lead / HR asks 3–5 colleagues (FeedbackRequest) to rate the employee's
 * behaviour on the cycle's questions (1–5 each). The part score is the average
 * of every answer / 5 × 100, and counts only when at least the cycle's
 * feedbackMinResponses requests were submitted — below that the part drops out
 * of the blend (finalize.ts) and the other weights re-normalise.
 *
 * Raters are anonymous to the employee: `feedbackSummary(..., { names: false })`.
 */

import { prisma } from '@/lib/prisma';

export interface FeedbackQuestion { code: string; text: string }

export const DEFAULT_FEEDBACK_QUESTIONS: FeedbackQuestion[] = [
  { code: 'TEAMWORK', text: 'Works well with the team and helps others' },
  { code: 'RESPECT', text: 'Treats colleagues with respect' },
  { code: 'DISCIPLINE', text: 'Follows rules, safety and timings' },
  { code: 'COMMUNICATION', text: 'Communicates clearly and on time' },
  { code: 'RELIABILITY', text: 'Can be relied on to finish what was agreed' },
];

export const RELATIONS = ['PEER', 'JUNIOR', 'SENIOR', 'OTHER_DEPT'] as const;
export type Relation = (typeof RELATIONS)[number];
export const RELATION_LABEL: Record<Relation, string> = { PEER: 'Peer', JUNIOR: 'Junior', SENIOR: 'Senior', OTHER_DEPT: 'Other department' };

/** The cycle's questions, else the default five. Bad rows are dropped. */
export function parseFeedbackQuestions(json: string | null | undefined): FeedbackQuestion[] {
  if (!json) return DEFAULT_FEEDBACK_QUESTIONS;
  try {
    const raw = JSON.parse(json) as unknown;
    if (!Array.isArray(raw)) return DEFAULT_FEEDBACK_QUESTIONS;
    const out = raw
      .map((q) => ({
        code: String((q as FeedbackQuestion).code ?? '').trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_').slice(0, 30),
        text: String((q as FeedbackQuestion).text ?? '').trim().slice(0, 300),
      }))
      .filter((q) => q.code && q.text);
    return out.length ? out : DEFAULT_FEEDBACK_QUESTIONS;
  } catch {
    return DEFAULT_FEEDBACK_QUESTIONS;
  }
}

/** Pure: answers of submitted requests → score 0–100, or null below the minimum responses. */
export function feedbackScore(submitted: Array<{ ratings: number[] }>, minResponses: number): number | null {
  const withAnswers = submitted.filter((s) => s.ratings.length > 0);
  if (withAnswers.length < Math.max(1, minResponses)) return null;
  const all = withAnswers.flatMap((s) => s.ratings).filter((r) => r >= 1 && r <= 5);
  if (!all.length) return null;
  return Number(((all.reduce((a, b) => a + b, 0) / all.length / 5) * 100).toFixed(2));
}

export async function feedbackScoreForGoalSet(companyId: number, goalSetId: number) {
  const set = await prisma.employeeGoalSet.findFirst({
    where: { id: goalSetId, companyId },
    select: { cycle: { select: { feedbackMinResponses: true } } },
  });
  if (!set) return null;
  const reqs = await prisma.feedbackRequest.findMany({
    where: { companyId, goalSetId, status: 'SUBMITTED' },
    select: { answers: { select: { rating: true } } },
  });
  return {
    responses: reqs.length,
    minResponses: set.cycle.feedbackMinResponses,
    score: feedbackScore(reqs.map((r) => ({ ratings: r.answers.map((a) => a.rating) })), set.cycle.feedbackMinResponses),
  };
}

const empName = (e: { firstName: string; lastName: string | null; employeeCode: string | null }) =>
  `${e.firstName} ${e.lastName ?? ''}`.trim() + (e.employeeCode ? ` (${e.employeeCode})` : '');

/**
 * What the appraisal screens show: per question averages, comments, and the
 * request list. With names: false (the employee's own view) rater names,
 * relations and per-request rows are left out.
 */
export async function feedbackSummary(companyId: number, goalSetId: number, opts: { names: boolean }) {
  const set = await prisma.employeeGoalSet.findFirst({
    where: { id: goalSetId, companyId },
    select: { cycle: { select: { feedbackMinResponses: true, feedbackQuestionsJson: true, feedbackWeightPct: true } }, feedbackWeightPct: true },
  });
  if (!set) return null;
  const reqs = await prisma.feedbackRequest.findMany({
    where: { companyId, goalSetId, status: { not: 'CANCELLED' } },
    include: { answers: true },
    orderBy: { createdAt: 'asc' },
  });
  const raters = opts.names && reqs.length
    ? await prisma.employee.findMany({ where: { id: { in: reqs.map((r) => r.raterEmployeeId) } }, select: { id: true, firstName: true, lastName: true, employeeCode: true } })
    : [];
  const raterById = new Map(raters.map((r) => [r.id, r]));
  const submitted = reqs.filter((r) => r.status === 'SUBMITTED');
  const questions = parseFeedbackQuestions(set.cycle.feedbackQuestionsJson);
  const perQuestion = questions.map((q) => {
    const ratings = submitted.flatMap((r) => r.answers.filter((a) => a.questionCode === q.code).map((a) => a.rating));
    return { code: q.code, text: q.text, answers: ratings.length, average: ratings.length ? Number((ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(2)) : null };
  });
  const comments = submitted.flatMap((r) => [
    ...(r.comment ? [r.comment] : []),
    ...r.answers.filter((a) => a.comment).map((a) => `${a.questionText}: ${a.comment}`),
  ]);
  return {
    weightPct: Number(set.feedbackWeightPct ?? set.cycle.feedbackWeightPct ?? 0),
    minResponses: set.cycle.feedbackMinResponses,
    asked: reqs.length,
    responses: submitted.length,
    score: feedbackScore(submitted.map((r) => ({ ratings: r.answers.map((a) => a.rating) })), set.cycle.feedbackMinResponses),
    perQuestion,
    comments,
    requests: opts.names
      ? reqs.map((r) => {
          const e = raterById.get(r.raterEmployeeId);
          return {
            id: r.id, raterEmployeeId: r.raterEmployeeId, rater: e ? empName(e) : `#${r.raterEmployeeId}`,
            relation: r.relation, status: r.status, dueDate: r.dueDate, submittedAt: r.submittedAt, declineReason: r.declineReason,
          };
        })
      : [],
  };
}
