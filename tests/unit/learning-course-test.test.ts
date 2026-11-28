import { describe, expect, it } from 'vitest';
import {
  bankQuestion, buildPaper, cleanDraftAnswers, gradePaper, registerExit, mayShowAnswers, parseQuestionSheet, resolveSettings, sheetQuestionToBank,
  DEFAULT_TEST_SETTINGS, type BankQuestion,
} from '@/lib/learning/courseTest';

const q = (id: number, correct: string[], marks = 2, neg = 0.5): BankQuestion => ({
  id, question: `Q${id}`, options: ['A', 'B', 'C', 'D'], correct, marks, negativeMarks: neg, explanation: null,
});
const plain = { ...DEFAULT_TEST_SETTINGS, shuffle: false };

describe('scoring (FR-16–18)', () => {
  it('BRD example: 10 × 2 marks, 0.5 negative, 7 right 2 wrong 1 skipped → 13/20 = 65 %, fail at 70 %', () => {
    const qs = Array.from({ length: 10 }, (_, i) => q(i + 1, ['A']));
    const byId = new Map(qs.map((x) => [x.id, x]));
    const paper = buildPaper(qs, plain);
    const answers: Record<string, number[]> = {};
    for (let i = 1; i <= 7; i++) answers[i] = [0];
    answers[8] = [1]; answers[9] = [2];
    const g = gradePaper(paper, byId, answers, 70);
    expect(g.marksObtained).toBe(13);
    expect(g.totalMarks).toBe(20);
    expect(g.scorePct).toBe(65);
    expect(g.passed).toBe(false);
    expect(g.items.find((x) => x.questionId === 10)?.outcome).toBe('UNANSWERED');
  });

  it('several correct options: only the exact set is right', () => {
    const qs = [q(1, ['A', 'B'])];
    const byId = new Map(qs.map((x) => [x.id, x]));
    const paper = buildPaper(qs, plain);
    expect(gradePaper(paper, byId, { 1: [0, 1] }, 70).items[0]!.outcome).toBe('CORRECT');
    expect(gradePaper(paper, byId, { 1: [0] }, 70).items[0]!.outcome).toBe('WRONG');
    expect(gradePaper(paper, byId, { 1: [0, 1, 2] }, 70).items[0]!.outcome).toBe('WRONG');
  });

  it('a total below zero counts as zero', () => {
    const qs = [q(1, ['A'], 1, 1), q(2, ['A'], 1, 1)];
    const g = gradePaper(buildPaper(qs, plain), new Map(qs.map((x) => [x.id, x])), { 1: [1], 2: [1] }, 70);
    expect(g.marksObtained).toBe(0);
  });

  it('answers follow the shuffled display order', () => {
    const qs = [q(1, ['A'])];
    const byId = new Map(qs.map((x) => [x.id, x]));
    const paper = [{ id: 1, options: [3, 2, 1, 0] }]; // D C B A shown
    expect(gradePaper(paper, byId, { 1: [3] }, 70).items[0]!.outcome).toBe('CORRECT');
    expect(gradePaper(paper, byId, { 1: [0] }, 70).items[0]!.outcome).toBe('WRONG');
  });
});

describe('paper', () => {
  it('random count picks that many', () => {
    const qs = Array.from({ length: 20 }, (_, i) => q(i + 1, ['A']));
    const p = buildPaper(qs, { ...DEFAULT_TEST_SETTINGS, questionsMode: 'RANDOM', randomCount: 5 });
    expect(p).toHaveLength(5);
    expect(new Set(p.map((x) => x.id)).size).toBe(5);
  });

  it('"all of the above" stays last when shuffling', () => {
    const one: BankQuestion = { ...q(1, ['All of the above']), options: ['Water', 'Foam', 'CO2', 'All of the above'] };
    for (let i = 0; i < 20; i++) {
      const p = buildPaper([one], DEFAULT_TEST_SETTINGS);
      expect(p[0]!.options[3]).toBe(3);
    }
  });
});

describe('settings', () => {
  it('lesson overrides company, company overrides defaults', () => {
    const s = resolveSettings({ passMarkPct: 60, attemptsAllowed: 2 }, { passMarkPct: 80 });
    expect(s.passMarkPct).toBe(80);
    expect(s.attemptsAllowed).toBe(2);
    expect(s.requiredWatchPct).toBe(90);
  });
  it('random without a count falls back to all', () => {
    expect(resolveSettings({ questionsMode: 'RANDOM' }, null).questionsMode).toBe('ALL');
  });
  it('show answers', () => {
    expect(mayShowAnswers(DEFAULT_TEST_SETTINGS, false)).toBe(false);
    expect(mayShowAnswers(DEFAULT_TEST_SETTINGS, true)).toBe(true);
    expect(mayShowAnswers({ ...DEFAULT_TEST_SETTINGS, showAnswers: 'NEVER' }, true)).toBe(false);
  });
});

describe('question sheet (FR-3, FR-4, FR-41)', () => {
  const H = ['Question', 'Option A', 'Option B', 'Option C', 'Option D', 'Correct', 'Marks', 'Negative marks', 'Explanation'];
  it('reads the BRD sample rows', () => {
    const { questions, errors } = parseQuestionSheet([
      H,
      ['Which extinguisher is used for an electrical fire?', 'Water', 'CO2', 'Foam', 'Wet chemical', 'B', 2, 0.5, 'Water and foam conduct electricity'],
      ['Which of these should not be used on an electrical fire?', 'Water', 'Foam', 'CO2', 'Dry powder', 'A,B', 2, 0.5, 'Both conduct electricity'],
    ]);
    expect(errors).toEqual([]);
    expect(questions[0]!.correct).toEqual(['CO2']);
    expect(questions[1]!.correct).toEqual(['Water', 'Foam']);
    expect(sheetQuestionToBank(questions[1]!).questionType).toBe('MULTI_SELECT');
    // Round-trips into the Question Bank shape.
    const back = bankQuestion({ id: 1, ...sheetQuestionToBank(questions[1]!) });
    expect(back?.correct).toEqual(['Water', 'Foam']);
  });

  it('reports every bad row and keeps row numbers', () => {
    const { errors } = parseQuestionSheet([
      H,
      ['', 'a', 'b', '', '', 'A', 1, 0, ''],
      ['Q2', 'a', '', 'c', '', 'A', 1, 0, ''],
      ['Q3', 'a', 'b', '', '', 'C', 1, 0, ''],
      ['Q4', 'a', 'b', '', '', 'A', 1.5, 3, ''],
      ['Q4', 'a', 'b', '', '', 'A', 1, 0, ''],
    ]);
    expect(errors.map((e) => e.row)).toEqual([2, 3, 4, 5, 6]);
    expect(errors[0]!.message).toMatch(/Question is empty/);
    expect(errors[1]!.message).toMatch(/Option B is empty/);
    expect(errors[2]!.message).toMatch(/"C" is not a filled option/);
    expect(errors[3]!.message).toMatch(/whole number/);
    expect(errors[4]!.message).toMatch(/Same question as row 5/);
  });

  it('rejects a sheet without the template headers', () => {
    expect(parseQuestionSheet([['foo', 'bar']]).errors[0]!.row).toBe(1);
  });
});

describe('protected test screen (FR-12, FR-13)', () => {
  const t = (s: number) => new Date(Date.UTC(2026, 10, 27, 10, 0, s));
  it('counts exits and reaches the limit on the third', () => {
    let st = { exits: 0, logJson: null as string | null };
    const r1 = registerExit(st, 'TAB_HIDDEN', t(0), 3); st = { exits: r1.exits, logJson: r1.logJson };
    const r2 = registerExit(st, 'FULLSCREEN_EXIT', t(10), 3); st = { exits: r2.exits, logJson: r2.logJson };
    const r3 = registerExit(st, 'WINDOW_BLUR', t(20), 3);
    expect([r1.exits, r2.exits, r3.exits]).toEqual([1, 2, 3]);
    expect(r2.limitReached).toBe(false);
    expect(r3.limitReached).toBe(true);
  });
  it('a second signal within 2 s of the last is logged but not counted', () => {
    const r1 = registerExit({ exits: 0, logJson: null }, 'TAB_HIDDEN', t(0), 3);
    const r2 = registerExit({ exits: r1.exits, logJson: r1.logJson }, 'WINDOW_BLUR', new Date(t(0).getTime() + 500), 3);
    expect(r2.counted).toBe(false);
    expect(r2.exits).toBe(1);
    expect(JSON.parse(r2.logJson)).toHaveLength(2);
  });
  it('"no full screen on this device" is recorded, not counted', () => {
    const r = registerExit({ exits: 0, logJson: null }, 'NO_FULLSCREEN', t(0), 3);
    expect(r.counted).toBe(false);
    expect(r.exits).toBe(0);
  });
  it('cleans saved answers', () => {
    expect(cleanDraftAnswers({ 12: [0, 2, 2, 'x', -1], abc: [1], 13: 'no' })).toEqual({ 12: [0, 2] });
  });
});

describe('final test module (FR-25)', () => {
  it('must be last and needs a question group', async () => {
    const { parseModules } = await import('@/lib/learning/courseInput');
    const fin = { title: 'Final', contentType: 'FINAL_TEST', testGroupId: 5 };
    const vid = { title: 'Video 1', contentType: 'VIDEO', url: 'https://youtu.be/dQw4w9WgXcQ' };
    expect('data' in parseModules([vid, fin])).toBe(true);
    expect(parseModules([fin, vid])).toEqual({ error: 'The final test must be the last module' });
    expect(parseModules([vid, { ...fin, testGroupId: '' }])).toMatchObject({ error: expect.stringMatching(/question group/) });
  });
});

describe('repeating courses (FR-42)', () => {
  it('plays the repeat video from round 2 when HR set one', async () => {
    const { lessonVideoUrl } = await import('@/lib/learning/courseRepeat');
    expect(lessonVideoUrl({ url: 'a.mp4', repeatUrl: 'b.mp4' }, 1)).toBe('a.mp4');
    expect(lessonVideoUrl({ url: 'a.mp4', repeatUrl: 'b.mp4' }, 2)).toBe('b.mp4');
    expect(lessonVideoUrl({ url: 'a.mp4', repeatUrl: null }, 3)).toBe('a.mp4');
  });
  it('learning time is logged on the India-time day', async () => {
    const { istDay } = await import('@/lib/learning/courseRepeat');
    // 20:00 UTC on 27 Nov is 01:30 on 28 Nov in India.
    expect(istDay(new Date('2026-11-27T20:00:00Z')).toISOString().slice(0, 10)).toBe('2026-11-28');
  });
});
