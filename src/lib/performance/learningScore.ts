/**
 * Appraisal evidence — the Learning score part (2026-12-12).
 *
 * From the Learning module, for an employee over the appraisal period:
 *
 *   on-time courses   of the online courses due in the period, the % finished
 *                     by their due date (the learning KPI, onTimeCompletionPct)
 *   test scores       average of the period's test results: classroom
 *                     assessments (best attempt each) and the final test of
 *                     courses completed in the period
 *   skills met        % of the skills the job needs that are at the required
 *                     level and not expired (as of today)
 *
 * The part is the weighted average of the pieces that have data (rule weights,
 * default 50 / 30 / 20); a piece with nothing to measure drops out and the rest
 * are re-weighted. Nothing at all → null, so the part leaves the blend, like
 * Attendance & Conduct.
 *
 * The cycle's rule (PerformanceCycle.learningRuleJson) also says what happens
 * when HR finalises an appraisal while mandatory training is overdue:
 * OFF, WARN (confirm to go on) or BLOCK.
 */

import { prisma } from '@/lib/prisma';
import { learningSummaries } from '@/lib/learning/learningSummary';
import { overdueMandatoryTraining, type OverdueTraining } from '@/lib/learning/performanceLink';

export type FinalizeCheck = 'OFF' | 'WARN' | 'BLOCK';
export const FINALIZE_CHECKS: FinalizeCheck[] = ['OFF', 'WARN', 'BLOCK'];

export interface LearningRule {
  onTimeWeight: number;
  testWeight: number;
  skillsWeight: number;
  finalizeCheck: FinalizeCheck;
}

export const DEFAULT_LEARNING_RULE: LearningRule = { onTimeWeight: 50, testWeight: 30, skillsWeight: 20, finalizeCheck: 'WARN' };

const num = (v: unknown, fallback: number, max = 100) => {
  const n = Number(v);
  return v !== null && v !== '' && Number.isFinite(n) && n >= 0 && n <= max ? n : fallback;
};

/** The cycle's rule, with any missing or bad value taken from the defaults. */
export function parseLearningRule(json: string | null | undefined | object): LearningRule {
  let raw: Record<string, unknown> = {};
  if (json && typeof json === 'object') raw = json as Record<string, unknown>;
  else if (typeof json === 'string' && json.trim()) {
    try { raw = JSON.parse(json) as Record<string, unknown>; } catch { raw = {}; }
  }
  const d = DEFAULT_LEARNING_RULE;
  const check = String(raw.finalizeCheck ?? '').toUpperCase() as FinalizeCheck;
  return {
    onTimeWeight: num(raw.onTimeWeight, d.onTimeWeight),
    testWeight: num(raw.testWeight, d.testWeight),
    skillsWeight: num(raw.skillsWeight, d.skillsWeight),
    finalizeCheck: FINALIZE_CHECKS.includes(check) ? check : d.finalizeCheck,
  };
}

export interface LearningFacts {
  from: string; // yyyy-mm-dd
  to: string;
  coursesDue: number;
  /** % of coursesDue finished on time; null when none were due. */
  onTimePct: number | null;
  tests: Array<{ name: string; scorePct: number }>;
  skillsRequired: number;
  skillsMet: number;
  coursesCompleted: number;
  certificatesInPeriod: number;
}

export interface LearningLine { key: 'ON_TIME' | 'TESTS' | 'SKILLS'; label: string; detail: string; score: number | null; weight: number }
export interface LearningScore { score: number | null; lines: LearningLine[] }

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Pure: facts + rule → part score (0–100) and one line per piece. Null when nothing could be measured. */
export function learningScoreOf(f: LearningFacts, rule: LearningRule): LearningScore {
  const testAvg = f.tests.length ? round2(f.tests.reduce((s, t) => s + t.scorePct, 0) / f.tests.length) : null;
  const skillsPct = f.skillsRequired ? round2((f.skillsMet / f.skillsRequired) * 100) : null;
  const lines: LearningLine[] = [
    { key: 'ON_TIME', label: 'Courses finished on time', detail: f.coursesDue ? `${f.onTimePct ?? 0}% of ${f.coursesDue} course(s) due` : 'no course due in the period', score: f.coursesDue ? f.onTimePct ?? 0 : null, weight: rule.onTimeWeight },
    { key: 'TESTS', label: 'Test scores', detail: f.tests.length ? `average ${testAvg}% over ${f.tests.length} test(s)` : 'no test in the period', score: testAvg, weight: rule.testWeight },
    { key: 'SKILLS', label: 'Skills at the required level', detail: f.skillsRequired ? `${f.skillsMet} of ${f.skillsRequired} skill(s)` : 'no skill requirement for the job', score: skillsPct, weight: rule.skillsWeight },
  ];
  let total = 0;
  let weight = 0;
  for (const l of lines) {
    if (l.score == null || !(l.weight > 0)) continue;
    total += l.score * l.weight;
    weight += l.weight;
  }
  return { score: weight > 0 ? round2(Math.min(100, Math.max(0, total / weight))) : null, lines };
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);

/** The facts for one employee over a period, from the Learning module. */
export async function learningFacts(companyId: number, employeeId: number, from: Date, to: Date): Promise<LearningFacts> {
  const [summary] = await learningSummaries(companyId, [employeeId], from, to, { detail: true });
  const inPeriod = (d: Date | string | null) => !!d && new Date(d) >= from && new Date(d) <= to;
  const due = summary.courses.filter((c) => inPeriod(c.dueDate));
  // Best attempt per classroom assessment, plus the final test of each course completed in the period.
  const best = new Map<string, number>();
  for (const t of summary.tests) best.set(t.assessment, Math.max(best.get(t.assessment) ?? 0, Number(t.scorePct)));
  const tests = [
    ...[...best.entries()].map(([name, scorePct]) => ({ name, scorePct })),
    ...summary.courses.filter((c) => c.finalScore != null && inPeriod(c.completedAt)).map((c) => ({ name: c.title, scorePct: Number(c.finalScore) })),
  ];
  return {
    from: ymd(from),
    to: ymd(to),
    coursesDue: due.length,
    onTimePct: summary.learningKpi,
    tests,
    skillsRequired: summary.skills.length,
    skillsMet: summary.skills.filter((s) => s.gap <= 0 && !s.expired).length,
    coursesCompleted: summary.courses.filter((c) => inPeriod(c.completedAt)).length,
    certificatesInPeriod: summary.certificates.filter((c) => inPeriod(c.issueDate)).length,
  };
}

/** Facts + score for a goal set over its cycle period, with the cycle's rule. */
export async function learningForGoalSet(companyId: number, goalSetId: number) {
  const set = await prisma.employeeGoalSet.findFirst({
    where: { id: goalSetId, companyId },
    select: { employeeId: true, cycle: { select: { startDate: true, endDate: true, learningRuleJson: true } } },
  });
  if (!set) return null;
  const rule = parseLearningRule(set.cycle.learningRuleJson);
  const to = new Date(set.cycle.endDate);
  to.setUTCHours(23, 59, 59, 999);
  const facts = await learningFacts(companyId, set.employeeId, set.cycle.startDate, to);
  return { rule, facts, ...learningScoreOf(facts, rule) };
}

/**
 * The finalisation check (2026-12-12): mandatory training overdue for the
 * employee, by the cycle's rule. Returns null to go on, else a 409 body:
 *   BLOCK  always refused until the training is done
 *   WARN   refused unless the caller sends acknowledgeOverdueTraining: true
 *   OFF    never checked
 */
export async function overdueTrainingCheck(
  companyId: number, goalSetId: number, acknowledged: boolean,
): Promise<{ error: string; overdueTraining: OverdueTraining[]; finalizeCheck: FinalizeCheck } | null> {
  const set = await prisma.employeeGoalSet.findFirst({
    where: { id: goalSetId, companyId },
    select: { employeeId: true, cycle: { select: { learningRuleJson: true } } },
  });
  if (!set) return null;
  const mode = parseLearningRule(set.cycle.learningRuleJson).finalizeCheck;
  if (mode === 'OFF' || (mode === 'WARN' && acknowledged)) return null;
  const overdue = await overdueMandatoryTraining(companyId, set.employeeId);
  if (!overdue.length) return null;
  return {
    error: mode === 'BLOCK'
      ? `Cannot finalise — ${overdue.length} mandatory training item(s) are overdue for this employee`
      : `${overdue.length} mandatory training item(s) are overdue for this employee — confirm to finalise anyway`,
    overdueTraining: overdue,
    finalizeCheck: mode,
  };
}
