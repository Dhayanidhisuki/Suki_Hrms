/**
 * Lesson tests on online courses — the database side of courseTest.ts.
 *
 *   A VIDEO lesson with a test group: the test opens once the required watch %
 *   is reached; the lesson is done when that % is reached AND the test is
 *   passed (Online Learning BRD FR-8, FR-9). A QUIZ lesson with a test group
 *   is done when the test is passed. A legacy QUIZ (inline questions) keeps the
 *   old flow in the module route.
 *
 *   Attempts: `attemptsAllowed` in total, including the first (decided 27 Nov).
 *   After the last failed attempt the next lesson stays locked; HR / the
 *   manager orders a retest (phase 4).
 */

import { prisma } from '@/lib/prisma';
import {
  bankQuestion, buildPaper, cleanDraftAnswers, gradePaper, registerExit, learnerPaper, mayShowAnswers, parseSettingsJson, resolveSettings,
  type BankQuestion, type GradeResult, type PaperItem, type TestSettings,
} from './courseTest';
import { moduleLock, refreshEnrollment } from './courses';
import { notifyTestReviewDue } from './courseNotify';
import { addLearningSeconds } from './courseRepeat';

/** Seconds after the deadline a submit is still taken as sent (network, clock skew). */
const SUBMIT_GRACE_SECONDS = 60;

export async function companyTestDefaults(companyId: number): Promise<Partial<TestSettings>> {
  const row = await prisma.onlineCourseSetting.findUnique({ where: { companyId } }).catch(() => null);
  return (row ?? {}) as Partial<TestSettings>;
}

/** The settings a module uses: company defaults ← lesson overrides; a video's own watch % wins. */
export function moduleSettings(company: Partial<TestSettings>, mod: { requiredWatchPct: number | null; testSettingsJson: string | null }): TestSettings {
  const s = resolveSettings(company, parseSettingsJson(mod.testSettingsJson));
  if (mod.requiredWatchPct) s.requiredWatchPct = mod.requiredWatchPct;
  return s;
}

type Mod = { id: number; courseId: number; contentType: string; title: string; requiredWatchPct: number | null; testGroupId: number | null; testSettingsJson: string | null };

export interface TestContext {
  enrollment: { id: number; courseId: number; employeeId: number; status: string; companyId: number };
  mod: Mod;
  settings: TestSettings;
  lock: string | null;
  watchPct: number;
  /** Current retest round — attempts and "passed" count within it. */
  round: number;
  passed: boolean;
}

/** Loads what every test call needs, scoped to the signed-in employee. */
export async function loadTestContext(companyId: number, employeeId: number, enrollmentId: number, moduleId: number): Promise<TestContext | { error: string; status: number }> {
  const enrollment = await prisma.courseEnrollment.findFirst({
    where: { id: enrollmentId, companyId, employeeId, status: { not: 'CANCELLED' } },
    select: { id: true, courseId: true, employeeId: true, status: true, companyId: true },
  });
  if (!enrollment) return { error: 'Enrolment not found', status: 404 };
  const mod = await prisma.courseModule.findFirst({
    where: { id: moduleId, courseId: enrollment.courseId },
    select: { id: true, courseId: true, contentType: true, title: true, requiredWatchPct: true, testGroupId: true, testSettingsJson: true },
  });
  if (!mod || !mod.testGroupId) return { error: 'This lesson has no test', status: 404 };
  const [company, lock, progress, pass] = await Promise.all([
    companyTestDefaults(companyId),
    moduleLock(enrollmentId, enrollment.courseId, moduleId),
    prisma.courseModuleProgress.findUnique({ where: { enrollmentId_moduleId: { enrollmentId, moduleId } }, select: { watchPct: true, retestRound: true } }),
    prisma.courseTestAttempt.findMany({ where: { enrollmentId, moduleId, result: 'PASS' }, select: { round: true } }),
  ]);
  const round = progress?.retestRound ?? 0;
  return {
    enrollment, mod, settings: moduleSettings(company, mod), lock, watchPct: Number(progress?.watchPct ?? 0),
    round, passed: pass.some((p) => p.round === round),
  };
}

async function groupQuestions(companyId: number, groupId: number, ids?: number[]): Promise<Map<number, BankQuestion>> {
  const rows = await prisma.questionBank.findMany({
    // A frozen paper may name questions retired since (sheet replaced) — read them by id.
    where: ids ? { companyId, id: { in: ids } } : { companyId, groupId, deletedAt: null, isActive: true },
    select: { id: true, question: true, options: true, correctAnswer: true, maxScore: true, negativeMarks: true, explanation: true },
  });
  const out = new Map<number, BankQuestion>();
  for (const r of rows) { const q = bankQuestion(r); if (q) out.set(q.id, q); }
  return out;
}

export function parsePaper(raw: string): PaperItem[] {
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.filter((p) => Number.isInteger(p?.id) && Array.isArray(p?.options)) : [];
  } catch {
    return [];
  }
}

/** Status for the lesson screen: settings, history, any attempt in progress, and whether a new one can start. */
export async function testStatus(ctx: TestContext) {
  const attempts = await prisma.courseTestAttempt.findMany({
    where: { enrollmentId: ctx.enrollment.id, moduleId: ctx.mod.id },
    orderBy: { attemptNumber: 'asc' },
    select: { id: true, attemptNumber: true, round: true, result: true, scorePct: true, marksObtained: true, totalMarks: true, submittedAt: true, startedAt: true, deadlineAt: true, autoSubmitted: true, reviewStatus: true },
  });
  const retest = ctx.round > 0
    ? await prisma.courseRetest.findFirst({ where: { enrollmentId: ctx.enrollment.id, moduleId: ctx.mod.id, round: ctx.round }, orderBy: { id: 'desc' }, select: { reason: true, createdAt: true } })
    : null;
  const questionCount = ctx.settings.questionsMode === 'RANDOM' && ctx.settings.randomCount
    ? Math.min(ctx.settings.randomCount, await prisma.questionBank.count({ where: { companyId: ctx.enrollment.companyId, groupId: ctx.mod.testGroupId!, deletedAt: null, isActive: true } }))
    : await prisma.questionBank.count({ where: { companyId: ctx.enrollment.companyId, groupId: ctx.mod.testGroupId!, deletedAt: null, isActive: true } });
  const finished = attempts.filter((a) => a.result !== 'IN_PROGRESS');
  const open = attempts.find((a) => a.result === 'IN_PROGRESS') ?? null;
  const used = attempts.filter((a) => a.round === ctx.round).length;
  const left = Math.max(0, ctx.settings.attemptsAllowed - used);
  let blocked: string | null = null;
  if (ctx.lock) blocked = ctx.lock;
  else if (ctx.passed) blocked = 'Test passed';
  else if (ctx.mod.contentType === 'VIDEO' && ctx.watchPct < ctx.settings.requiredWatchPct) blocked = `Watch at least ${ctx.settings.requiredWatchPct}% of the video first`;
  else if (!open && left === 0) blocked = 'No attempts left — HR, an admin or your manager will review and tell you about a retest';
  else if (!open && questionCount === 0) blocked = 'This test has no questions yet — please tell HR or an admin';
  return {
    questionCount,
    passMarkPct: ctx.settings.passMarkPct,
    attemptsAllowed: ctx.settings.attemptsAllowed,
    attemptsUsed: used,
    attemptsLeft: open ? left + 1 : left,
    timeLimitMinutes: ctx.settings.timeLimitMinutes,
    screenExitLimit: ctx.settings.screenExitLimit,
    passed: ctx.passed,
    canStart: !blocked || (!!open && !ctx.lock),
    blocked: open && !ctx.lock ? null : blocked,
    inProgressAttemptId: open?.id ?? null,
    /** Set when HR, an admin or the manager ordered a retest that is still open. */
    retest: retest && !ctx.passed ? { reason: retest.reason, orderedAt: retest.createdAt } : null,
    history: finished.map((a) => ({
      attemptNumber: a.attemptNumber, round: a.round, result: a.result, scorePct: Number(a.scorePct),
      marksObtained: Number(a.marksObtained), totalMarks: Number(a.totalMarks), submittedAt: a.submittedAt, autoSubmitted: a.autoSubmitted,
      reviewStatus: a.reviewStatus,
    })),
  };
}

/** Starts an attempt, or resumes the one in progress (same paper, same deadline). */
export async function startOrResume(ctx: TestContext): Promise<{ error: string; status: number } | { attempt: { id: number; attemptNumber: number; deadlineAt: Date | null; startedAt: Date; screenExits: number; draftAnswersJson: string | null }; questions: ReturnType<typeof learnerPaper>; settings: TestSettings }> {
  if (ctx.lock) return { error: ctx.lock, status: 409 };
  if (ctx.passed) return { error: 'This test is already passed', status: 409 };
  if (ctx.mod.contentType === 'VIDEO' && ctx.watchPct < ctx.settings.requiredWatchPct) {
    return { error: `Watch at least ${ctx.settings.requiredWatchPct}% of the video first`, status: 409 };
  }
  const companyId = ctx.enrollment.companyId;
  let open = await prisma.courseTestAttempt.findFirst({ where: { enrollmentId: ctx.enrollment.id, moduleId: ctx.mod.id, result: 'IN_PROGRESS' } });
  if (open && open.deadlineAt && Date.now() > open.deadlineAt.getTime() + SUBMIT_GRACE_SECONDS * 1000) {
    // Time ran out while away — close it with what was saved (nothing) and count it.
    await submitAttempt(ctx, open.id, null, { auto: true, flagReason: 'Time ran out while away from the test' });
    open = null;
  }
  if (open) {
    const paper = parsePaper(open.questionsJson);
    const byId = await groupQuestions(companyId, ctx.mod.testGroupId!, paper.map((p) => p.id));
    return { attempt: open, questions: learnerPaper(paper, byId), settings: JSON.parse(open.settingsJson) as TestSettings };
  }
  const [used, last] = await Promise.all([
    prisma.courseTestAttempt.count({ where: { enrollmentId: ctx.enrollment.id, moduleId: ctx.mod.id, round: ctx.round } }),
    prisma.courseTestAttempt.findFirst({ where: { enrollmentId: ctx.enrollment.id, moduleId: ctx.mod.id }, orderBy: { attemptNumber: 'desc' }, select: { attemptNumber: true } }),
  ]);
  if (used >= ctx.settings.attemptsAllowed) return { error: 'No attempts left — HR, an admin or your manager will review and tell you about a retest', status: 409 };
  const byId = await groupQuestions(companyId, ctx.mod.testGroupId!);
  if (!byId.size) return { error: 'This test has no questions yet — please tell HR or an admin', status: 409 };
  const paper = buildPaper([...byId.values()], ctx.settings);
  const now = new Date();
  const attempt = await prisma.courseTestAttempt.create({
    data: {
      companyId, enrollmentId: ctx.enrollment.id, moduleId: ctx.mod.id, employeeId: ctx.enrollment.employeeId,
      attemptNumber: (last?.attemptNumber ?? 0) + 1, round: ctx.round, questionsJson: JSON.stringify(paper), passMarkPct: ctx.settings.passMarkPct,
      settingsJson: JSON.stringify(ctx.settings), watchPctAtStart: ctx.watchPct, startedAt: now,
      deadlineAt: ctx.settings.timeLimitMinutes ? new Date(now.getTime() + ctx.settings.timeLimitMinutes * 60_000) : null,
    },
  });
  if (ctx.enrollment.status === 'ENROLLED') {
    await prisma.courseEnrollment.update({ where: { id: ctx.enrollment.id }, data: { status: 'IN_PROGRESS', startedAt: now } });
  }
  return { attempt, questions: learnerPaper(paper, byId), settings: ctx.settings };
}

export interface SubmitOutcome {
  attemptNumber: number;
  result: 'PASS' | 'FAIL';
  grade: GradeResult;
  passMarkPct: number;
  attemptsLeft: number;
  lessonCompleted: boolean;
  courseCompleted: boolean;
  /** Present only when the settings allow showing answers after this attempt. */
  answers: Array<{ questionId: number; question: string; correctOptions: string[]; picked: string[]; correctPositions: number[]; explanation: string | null; outcome: string }> | null;
}

/**
 * Grades and closes an attempt. `answers` null = use the answers saved while the
 * test was open (auto-submit). An auto-submit is flagged for HR with its reason.
 */
export async function submitAttempt(ctx: TestContext, attemptId: number, answers: unknown, opts: { auto?: boolean; flagReason?: string } = {}): Promise<SubmitOutcome | { error: string; status: number }> {
  const attempt = await prisma.courseTestAttempt.findFirst({ where: { id: attemptId, enrollmentId: ctx.enrollment.id, moduleId: ctx.mod.id } });
  if (!attempt) return { error: 'Attempt not found', status: 404 };
  if (attempt.result !== 'IN_PROGRESS') return { error: 'This attempt is already submitted', status: 409 };
  const now = new Date();
  const late = attempt.deadlineAt && now.getTime() > attempt.deadlineAt.getTime() + SUBMIT_GRACE_SECONDS * 1000;
  const settings = { ...ctx.settings, ...(JSON.parse(attempt.settingsJson) as TestSettings) };
  const paper = parsePaper(attempt.questionsJson);
  const byId = await groupQuestions(ctx.enrollment.companyId, ctx.mod.testGroupId!, paper.map((p) => p.id));
  // Too late, or submitted for the learner: grade what was saved while the test was open.
  const draft = cleanDraftAnswers(attempt.draftAnswersJson ? JSON.parse(attempt.draftAnswersJson) : {});
  const grade = gradePaper(paper, byId, late || answers == null ? draft : answers, attempt.passMarkPct);
  const flagReason = opts.flagReason ?? (late ? 'Submitted after the time limit' : null);
  const result = grade.passed ? 'PASS' : 'FAIL';

  // Only one submit wins (double click, two tabs): the update is conditional on IN_PROGRESS.
  const closed = await prisma.courseTestAttempt.updateMany({
    where: { id: attempt.id, result: 'IN_PROGRESS' },
    data: {
      answersJson: JSON.stringify(grade.items), marksObtained: grade.marksObtained, totalMarks: grade.totalMarks,
      scorePct: grade.scorePct, result, submittedAt: now, autoSubmitted: !!opts.auto || !!late,
      ...(flagReason ? { flaggedForReview: true, flagReason: flagReason.slice(0, 200) } : {}),
    },
  });
  if (!closed.count) return { error: 'This attempt is already submitted', status: 409 };

  // Lesson progress: attempts, best score, and completion when the lesson's rule is met.
  const prior = await prisma.courseModuleProgress.findUnique({ where: { enrollmentId_moduleId: { enrollmentId: ctx.enrollment.id, moduleId: ctx.mod.id } } });
  const watchOk = ctx.mod.contentType !== 'VIDEO' || Number(prior?.watchPct ?? 0) >= settings.requiredWatchPct;
  const completing = grade.passed && watchOk && !prior?.completedAt;
  const best = prior?.score == null || grade.scorePct > Number(prior.score) ? grade.scorePct : Number(prior.score);
  await prisma.courseModuleProgress.upsert({
    where: { enrollmentId_moduleId: { enrollmentId: ctx.enrollment.id, moduleId: ctx.mod.id } },
    create: { enrollmentId: ctx.enrollment.id, moduleId: ctx.mod.id, attempts: 1, score: grade.scorePct, completedAt: completing ? now : null },
    update: { attempts: { increment: 1 }, score: best, ...(completing ? { completedAt: now } : {}) },
  });
  const before = ctx.enrollment.status;
  const updated = completing ? await refreshEnrollment(ctx.enrollment.id) : null;

  const usedInRound = await prisma.courseTestAttempt.count({ where: { enrollmentId: ctx.enrollment.id, moduleId: ctx.mod.id, round: attempt.round, result: { not: 'IN_PROGRESS' } } });
  const left = Math.max(0, settings.attemptsAllowed - usedInRound);
  // Time in the test counts as learning time (capped, in case the tab sat open).
  void addLearningSeconds(ctx.enrollment.companyId, ctx.enrollment.employeeId, Math.min((now.getTime() - attempt.startedAt.getTime()) / 1000, 3 * 3600), now);
  // Every result goes to HR and the reporting manager for review (FR-19, FR-35).
  notifyTestReviewDue(ctx.enrollment.companyId, ctx.enrollment.employeeId, attempt.id);
  const show = mayShowAnswers(settings, grade.passed);
  return {
    attemptNumber: attempt.attemptNumber,
    result,
    grade,
    passMarkPct: attempt.passMarkPct,
    attemptsLeft: grade.passed ? 0 : left,
    lessonCompleted: completing || !!prior?.completedAt,
    courseCompleted: !!updated && updated.status === 'COMPLETED' && before !== 'COMPLETED',
    answers: show
      ? paper.flatMap((p) => {
          const q = byId.get(p.id);
          if (!q) return [];
          const item = grade.items.find((i) => i.questionId === q.id);
          return [{
            questionId: q.id,
            question: q.question,
            correctOptions: q.correct,
            picked: item?.picked ?? [],
            correctPositions: p.options.map((oi, pos) => (q.correct.includes(q.options[oi]!) ? pos : -1)).filter((x) => x >= 0),
            explanation: q.explanation,
            outcome: item?.outcome ?? 'UNANSWERED',
          }];
        })
      : null,
  };
}

/**
 * A signal from the open test screen (FR-12, FR-13): save the answers so far
 * and, for a screen exit, record it — at the limit the test is submitted for
 * the learner and flagged for HR.
 */
export async function recordTestEvent(
  ctx: TestContext,
  attemptId: number,
  body: { kind?: unknown; reason?: unknown; answers?: unknown },
): Promise<{ error: string; status: number } | { screenExits: number; screenExitLimit: number; counted: boolean; submitted: SubmitOutcome | null }> {
  const attempt = await prisma.courseTestAttempt.findFirst({
    where: { id: attemptId, enrollmentId: ctx.enrollment.id, moduleId: ctx.mod.id },
    select: { id: true, result: true, screenExits: true, screenExitsJson: true, settingsJson: true },
  });
  if (!attempt) return { error: 'Attempt not found', status: 404 };
  if (attempt.result !== 'IN_PROGRESS') return { error: 'This attempt is already submitted', status: 409 };
  const limit = (JSON.parse(attempt.settingsJson) as TestSettings).screenExitLimit ?? ctx.settings.screenExitLimit;
  const draft = body.answers !== undefined ? { draftAnswersJson: JSON.stringify(cleanDraftAnswers(body.answers)) } : {};

  if (body.kind !== 'EXIT') {
    await prisma.courseTestAttempt.updateMany({ where: { id: attempt.id, result: 'IN_PROGRESS' }, data: draft });
    return { screenExits: attempt.screenExits, screenExitLimit: limit, counted: false, submitted: null };
  }
  const exit = registerExit({ exits: attempt.screenExits, logJson: attempt.screenExitsJson }, body.reason, new Date(), limit);
  await prisma.courseTestAttempt.updateMany({
    where: { id: attempt.id, result: 'IN_PROGRESS' },
    data: { ...draft, screenExits: exit.exits, screenExitsJson: exit.logJson },
  });
  let submitted: SubmitOutcome | null = null;
  if (exit.limitReached) {
    const out = await submitAttempt(ctx, attempt.id, null, { auto: true, flagReason: `Left the test screen ${exit.exits} times` });
    if (!('error' in out)) submitted = out;
  }
  return { screenExits: exit.exits, screenExitLimit: limit, counted: exit.counted, submitted };
}
