/**
 * Online course lesson tests (Online Learning BRD §3–4, FR-16–18, FR-22, FR-41).
 *
 *   Settings: the company defaults (OnlineCourseSetting, Masters → Learning →
 *   Online Course Settings), each overridable per lesson.
 *   Paper: all questions or a random number, questions and options shuffled —
 *   "all / none of the above" stays the last option. The paper is frozen on the
 *   attempt so a resumed or reviewed attempt shows exactly what was asked.
 *   Scoring: a correct answer adds its marks, a wrong one subtracts its
 *   negative marks, unanswered scores zero. With several correct options, only
 *   the exact set is correct. A total below zero counts as zero.
 *     score % = marks obtained ÷ total marks, compared with the pass mark.
 *
 * Pure functions — no database — unit tested in tests/unit/learning-course-test.test.ts.
 */

export type ShowAnswers = 'NEVER' | 'AFTER_PASS' | 'AFTER_EACH';

export interface TestSettings {
  requiredWatchPct: number;
  questionsMode: 'ALL' | 'RANDOM';
  randomCount: number | null;
  shuffle: boolean;
  passMarkPct: number;
  attemptsAllowed: number;
  timeLimitMinutes: number | null;
  screenExitLimit: number;
  showAnswers: ShowAnswers;
}

/** Confirmed with the client on 27 Nov 2026. */
export const DEFAULT_TEST_SETTINGS: TestSettings = {
  requiredWatchPct: 90,
  questionsMode: 'ALL',
  randomCount: null,
  shuffle: true,
  passMarkPct: 70,
  attemptsAllowed: 3,
  timeLimitMinutes: null,
  screenExitLimit: 3,
  showAnswers: 'AFTER_PASS',
};

const SHOW: ShowAnswers[] = ['NEVER', 'AFTER_PASS', 'AFTER_EACH'];
const intIn = (v: unknown, lo: number, hi: number): number | null => {
  if (v === '' || v == null) return null;
  const n = Number(v);
  return Number.isInteger(n) && n >= lo && n <= hi ? n : null;
};

/**
 * Cleans a partial settings object (from the master form, a lesson override or
 * stored JSON). Unknown or out-of-range values are dropped, not guessed.
 * `null` for randomCount / timeLimitMinutes is kept (it means "none").
 */
export function cleanSettings(raw: unknown): Partial<TestSettings> {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out: Partial<TestSettings> = {};
  const watch = intIn(r.requiredWatchPct, 1, 100); if (watch != null) out.requiredWatchPct = watch;
  if (r.questionsMode === 'ALL' || r.questionsMode === 'RANDOM') out.questionsMode = r.questionsMode;
  if ('randomCount' in r) out.randomCount = intIn(r.randomCount, 1, 500);
  if (typeof r.shuffle === 'boolean') out.shuffle = r.shuffle;
  const pass = intIn(r.passMarkPct, 1, 100); if (pass != null) out.passMarkPct = pass;
  const att = intIn(r.attemptsAllowed, 1, 20); if (att != null) out.attemptsAllowed = att;
  if ('timeLimitMinutes' in r) out.timeLimitMinutes = intIn(r.timeLimitMinutes, 1, 600);
  const exits = intIn(r.screenExitLimit, 1, 20); if (exits != null) out.screenExitLimit = exits;
  if (typeof r.showAnswers === 'string' && (SHOW as string[]).includes(r.showAnswers)) out.showAnswers = r.showAnswers as ShowAnswers;
  return out;
}

export function parseSettingsJson(raw: string | null | undefined): Partial<TestSettings> {
  if (!raw) return {};
  try { return cleanSettings(JSON.parse(raw)); } catch { return {}; }
}

/** Company defaults ← lesson overrides. */
export function resolveSettings(company: Partial<TestSettings> | null | undefined, lesson: Partial<TestSettings> | null | undefined): TestSettings {
  const s = { ...DEFAULT_TEST_SETTINGS, ...cleanSettings(company ?? {}), ...cleanSettings(lesson ?? {}) };
  if (s.questionsMode === 'RANDOM' && !s.randomCount) s.questionsMode = 'ALL';
  return s;
}

/* ── Questions ─────────────────────────────────────────────────────────── */

export interface BankQuestion {
  id: number;
  question: string;
  options: string[];
  /** Option texts that are correct (one, or several). */
  correct: string[];
  marks: number;
  negativeMarks: number;
  explanation: string | null;
}

const LAST_OPTION = /^\s*(all|none|both)\s+of\s+(the\s+)?(above|these)\s*\.?\s*$/i;
export const isAllOfTheAbove = (text: string) => LAST_OPTION.test(text);

/** QuestionBank.options (JSON array) + correctAnswer (an option text or a JSON array of them). */
export function bankQuestion(row: { id: number; question: string; options: string | null; correctAnswer: string | null; maxScore: number; negativeMarks?: unknown; explanation?: string | null }): BankQuestion | null {
  let options: string[] = [];
  try { const v = JSON.parse(row.options ?? '[]'); if (Array.isArray(v)) options = v.map(String); } catch { /* not a list */ }
  if (options.length < 2) return null;
  let correct: string[] = [];
  const ca = (row.correctAnswer ?? '').trim();
  if (ca.startsWith('[')) {
    try { const v = JSON.parse(ca); if (Array.isArray(v)) correct = v.map(String); } catch { /* fall through */ }
  } else if (ca) correct = [ca];
  correct = correct.filter((c) => options.includes(c));
  if (!correct.length) return null;
  return {
    id: row.id,
    question: row.question,
    options,
    correct,
    marks: Math.max(0, Number(row.maxScore) || 0),
    negativeMarks: Math.max(0, Number(row.negativeMarks ?? 0) || 0),
    explanation: row.explanation ?? null,
  };
}

/** A paper entry: the question, and its options as indices into the original option list, in display order. */
export interface PaperItem { id: number; options: number[] }

function shuffled<T>(list: T[], rand: () => number): T[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

export function buildPaper(questions: BankQuestion[], s: TestSettings, rand: () => number = Math.random): PaperItem[] {
  let picked = questions;
  if (s.questionsMode === 'RANDOM' && s.randomCount && s.randomCount < questions.length) {
    picked = shuffled(questions, rand).slice(0, s.randomCount);
  }
  if (s.shuffle) picked = shuffled(picked, rand);
  return picked.map((q) => {
    const idx = q.options.map((_, i) => i);
    if (!s.shuffle) return { id: q.id, options: idx };
    const last = idx.filter((i) => isAllOfTheAbove(q.options[i]!));
    const rest = idx.filter((i) => !isAllOfTheAbove(q.options[i]!));
    return { id: q.id, options: [...shuffled(rest, rand), ...last] };
  });
}

/** What the learner sees — no answers. */
export function learnerPaper(paper: PaperItem[], byId: Map<number, BankQuestion>) {
  return paper.flatMap((p) => {
    const q = byId.get(p.id);
    if (!q) return [];
    return [{ id: q.id, question: q.question, options: p.options.map((i) => q.options[i]!), multiple: q.correct.length > 1, marks: q.marks, negativeMarks: q.negativeMarks }];
  });
}

export interface GradedItem {
  questionId: number;
  /** Option texts the learner picked. */
  picked: string[];
  outcome: 'CORRECT' | 'WRONG' | 'UNANSWERED';
  marks: number;
}

export interface GradeResult {
  items: GradedItem[];
  marksObtained: number;
  totalMarks: number;
  scorePct: number;
  passed: boolean;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Grades a paper. `answers` maps question id → the display positions picked
 * (as shown in the paper). Anything not on the paper is ignored.
 */
export function gradePaper(paper: PaperItem[], byId: Map<number, BankQuestion>, answers: unknown, passMarkPct: number): GradeResult {
  const given = (answers && typeof answers === 'object' ? answers : {}) as Record<string, unknown>;
  const items: GradedItem[] = [];
  let obtained = 0;
  let total = 0;
  for (const p of paper) {
    const q = byId.get(p.id);
    if (!q) continue;
    total += q.marks;
    const raw = given[String(q.id)];
    const positions = (Array.isArray(raw) ? raw : raw == null ? [] : [raw])
      .map(Number)
      .filter((n) => Number.isInteger(n) && n >= 0 && n < p.options.length);
    const picked = [...new Set(positions.map((pos) => q.options[p.options[pos]!]!))];
    let outcome: GradedItem['outcome'] = 'UNANSWERED';
    let marks = 0;
    if (picked.length) {
      const exact = picked.length === q.correct.length && picked.every((t) => q.correct.includes(t));
      outcome = exact ? 'CORRECT' : 'WRONG';
      marks = exact ? q.marks : -q.negativeMarks;
    }
    obtained += marks;
    items.push({ questionId: q.id, picked, outcome, marks });
  }
  const marksObtained = round2(Math.max(0, obtained));
  const totalMarks = round2(total);
  const scorePct = totalMarks > 0 ? round2((marksObtained / totalMarks) * 100) : 0;
  return { items, marksObtained, totalMarks, scorePct, passed: scorePct >= passMarkPct };
}

/** Whether correct answers may be shown after this attempt. */
export function mayShowAnswers(s: TestSettings, passed: boolean): boolean {
  return s.showAnswers === 'AFTER_EACH' || (s.showAnswers === 'AFTER_PASS' && passed);
}

/* ── Question sheet (FR-3, FR-4) ───────────────────────────────────────── */

export const SHEET_HEADERS = ['Question', 'Option A', 'Option B', 'Option C', 'Option D', 'Correct', 'Marks', 'Negative marks', 'Explanation'] as const;
const OPTION_LETTERS = 'ABCDEFGH';

export interface SheetQuestion {
  row: number;
  question: string;
  options: string[];
  correct: string[];
  marks: number;
  negativeMarks: number;
  explanation: string | null;
}
export interface SheetError { row: number; message: string }

const norm = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim();
const key = (v: unknown) => norm(v).toLowerCase().replace(/[^a-z]/g, '');

/**
 * Reads the question sheet (first row = headers, as in the template; extra
 * "Option E" … "Option H" columns are allowed). Every row is checked; the
 * caller saves nothing while `errors` is non-empty.
 */
export function parseQuestionSheet(rows: unknown[][]): { questions: SheetQuestion[]; errors: SheetError[] } {
  const errors: SheetError[] = [];
  const questions: SheetQuestion[] = [];
  const header = (rows[0] ?? []).map(key);
  const col = (name: string) => header.indexOf(key(name));
  const qCol = col('Question');
  const cCol = col('Correct');
  const optCols: Array<{ letter: string; at: number }> = [];
  for (const letter of OPTION_LETTERS) {
    const at = col(`Option ${letter}`);
    if (at >= 0) optCols.push({ letter, at });
  }
  if (qCol < 0 || cCol < 0 || optCols.length < 2) {
    errors.push({ row: 1, message: 'Header row must have Question, Option A, Option B … and Correct — download the template' });
    return { questions, errors };
  }
  const mCol = col('Marks');
  const nCol = col('Negative marks');
  const eCol = col('Explanation');
  const seen = new Map<string, number>();

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r] ?? [];
    const rowNo = r + 1;
    if (row.every((c) => !norm(c))) continue;
    const problems: string[] = [];
    const question = norm(row[qCol]).slice(0, 1000);
    if (!question) problems.push('Question is empty');

    // Options keep their letters; a gap (A, B, blank C, D) is an error so the letters in Correct stay meaningful.
    const present = optCols.map((o) => ({ letter: o.letter, text: norm(row[o.at]).slice(0, 500) }));
    let lastFilled = -1;
    present.forEach((o, i) => { if (o.text) lastFilled = i; });
    const used = present.slice(0, lastFilled + 1);
    if (used.some((o) => !o.text)) problems.push(`Option ${used.find((o) => !o.text)!.letter} is empty but a later option is filled`);
    if (used.length < 2) problems.push('Needs at least two options');
    const texts = used.map((o) => o.text);
    // Exact match: in technical questions case matters (<Card /> vs <card />).
    if (new Set(texts).size !== texts.length) problems.push('Two options have the same text');

    const letters = norm(row[cCol]).toUpperCase().replace(/\bAND\b/g, ',').split(/[^A-Z]+/).filter(Boolean);
    const correct: string[] = [];
    if (!letters.length) problems.push('Correct is empty — give the option letter(s), e.g. B or A,B');
    for (const l of letters) {
      const o = used.find((x) => x.letter === l);
      if (!o || !o.text) problems.push(`Correct "${l}" is not a filled option`);
      else if (!correct.includes(o.text)) correct.push(o.text);
    }

    const marksRaw = mCol >= 0 ? norm(row[mCol]) : '';
    const marks = marksRaw === '' ? 1 : Number(marksRaw);
    if (!Number.isInteger(marks) || marks < 1 || marks > 100) problems.push('Marks must be a whole number from 1 to 100');
    const negRaw = nCol >= 0 ? norm(row[nCol]) : '';
    const negativeMarks = negRaw === '' ? 0 : Number(negRaw);
    if (!Number.isFinite(negativeMarks) || negativeMarks < 0 || Math.round(negativeMarks * 100) !== negativeMarks * 100) problems.push('Negative marks must be 0 or more, up to 2 decimals');
    else if (Number.isInteger(marks) && negativeMarks > marks) problems.push('Negative marks cannot be more than the marks');

    const dupOf = question ? seen.get(question.toLowerCase()) : undefined;
    if (dupOf) problems.push(`Same question as row ${dupOf}`);
    if (question) seen.set(question.toLowerCase(), rowNo);

    if (problems.length) {
      errors.push({ row: rowNo, message: problems.join('; ') });
      continue;
    }
    questions.push({ row: rowNo, question, options: texts, correct, marks, negativeMarks, explanation: eCol >= 0 ? norm(row[eCol]).slice(0, 1000) || null : null });
  }
  if (!questions.length && !errors.length) errors.push({ row: 2, message: 'The sheet has no questions' });
  return { questions, errors };
}

/** QuestionBank column values for a sheet question. */
export function sheetQuestionToBank(q: SheetQuestion) {
  return {
    question: q.question,
    questionType: q.correct.length > 1 ? 'MULTI_SELECT' : 'MCQ',
    options: JSON.stringify(q.options),
    correctAnswer: q.correct.length > 1 ? JSON.stringify(q.correct) : q.correct[0]!,
    maxScore: q.marks,
    negativeMarks: q.negativeMarks,
    explanation: q.explanation,
  };
}

/* ── Protected test screen (FR-11–13) ──────────────────────────────────── */

export const EXIT_REASONS = ['TAB_HIDDEN', 'WINDOW_BLUR', 'FULLSCREEN_EXIT', 'NO_FULLSCREEN'] as const;
export type ExitReason = (typeof EXIT_REASONS)[number];
/** Leaving the screen often fires two signals at once (tab hidden + window blur) — count them once. */
export const EXIT_DEBOUNCE_MS = 2000;

export interface ExitLog { at: string; reason: ExitReason; counted: boolean }

/**
 * Adds one screen-exit signal to an attempt's log. NO_FULLSCREEN (the device
 * cannot go full screen, e.g. an iPhone) is recorded for HR but not counted.
 * A signal within EXIT_DEBOUNCE_MS of the last counted one is logged, not counted.
 */
export function registerExit(
  prev: { exits: number; logJson: string | null },
  reason: unknown,
  now: Date,
  limit: number,
): { exits: number; logJson: string; counted: boolean; limitReached: boolean } {
  let log: ExitLog[] = [];
  try { const v = JSON.parse(prev.logJson ?? '[]'); if (Array.isArray(v)) log = v; } catch { /* start fresh */ }
  const r: ExitReason = (EXIT_REASONS as readonly string[]).includes(String(reason)) ? (reason as ExitReason) : 'WINDOW_BLUR';
  const lastCounted = [...log].reverse().find((e) => e.counted);
  const tooSoon = !!lastCounted && now.getTime() - new Date(lastCounted.at).getTime() < EXIT_DEBOUNCE_MS;
  const counted = r !== 'NO_FULLSCREEN' && !tooSoon;
  const exits = prev.exits + (counted ? 1 : 0);
  // Keep the log bounded; the count is the record that matters.
  const next = [...log, { at: now.toISOString(), reason: r, counted }].slice(-200);
  return { exits, logJson: JSON.stringify(next), counted, limitReached: counted && exits >= limit };
}

/** Saved answers from the client: { questionId: [positions] }, numbers only, bounded. */
export function cleanDraftAnswers(raw: unknown): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>).slice(0, 500)) {
    if (!/^\d+$/.test(k) || !Array.isArray(v)) continue;
    const nums = v.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n < 50).slice(0, 10);
    out[k] = [...new Set(nums)];
  }
  return out;
}
