/**
 * Learning → appraisal (2026-12-12): the Learning score part, the 5-part blend,
 * overdue mandatory training at finalisation, the skill level certificate and
 * the dated Document Templates lookup for certificates.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  certificateSetting: { findUnique: vi.fn() },
  skill: { findFirst: vi.fn() },
  skillLevel: { findFirst: vi.fn() },
  trainingCertificate: { findFirst: vi.fn(), findMany: vi.fn(), create: vi.fn() },
  trainingHistory: { create: vi.fn() },
  employeeGoalSet: { findFirst: vi.fn() },
  courseEnrollment: { findMany: vi.fn() },
  trainingNomination: { findMany: vi.fn() },
}));
const resolve = vi.hoisted(() => vi.fn(async () => null));
vi.mock('@/lib/prisma', () => ({ prisma: db }));
vi.mock('@/lib/document-templates', () => ({ resolveDocumentTemplate: resolve }));

import { learningScoreOf, parseLearningRule, DEFAULT_LEARNING_RULE, overdueTrainingCheck, type LearningFacts } from '@/lib/performance/learningScore';
import { blendParts } from '@/lib/performance/finalize';
import { overdueItems } from '@/lib/learning/performanceLink';
import { issueSkillLevelCertificate, skillLevelTitle } from '@/lib/learning/certificateConfig';
import { fillDocumentTemplate } from '@/lib/document-template-fill';

const facts: LearningFacts = {
  from: '2026-04-01', to: '2027-03-31', coursesDue: 4, onTimePct: 75, tests: [{ name: 'Safety', scorePct: 80 }, { name: 'Welding', scorePct: 90 }],
  skillsRequired: 5, skillsMet: 4, coursesCompleted: 3, certificatesInPeriod: 1,
};

beforeEach(() => vi.clearAllMocks());

describe('learning score', () => {
  it('weights on-time courses, tests and skills 50 / 30 / 20', () => {
    // 75×50 + 85×30 + 80×20 = 3750 + 2550 + 1600 = 7900 / 100
    expect(learningScoreOf(facts, DEFAULT_LEARNING_RULE).score).toBe(79);
  });

  it('leaves out a piece with nothing to measure and re-weights the rest', () => {
    const r = learningScoreOf({ ...facts, coursesDue: 0, onTimePct: null }, DEFAULT_LEARNING_RULE);
    // (85×30 + 80×20) / 50
    expect(r.score).toBe(83);
    expect(r.lines.find((l) => l.key === 'ON_TIME')?.score).toBeNull();
  });

  it('is null when nothing can be measured', () => {
    expect(learningScoreOf({ ...facts, coursesDue: 0, onTimePct: null, tests: [], skillsRequired: 0, skillsMet: 0 }, DEFAULT_LEARNING_RULE).score).toBeNull();
  });

  it('counts a due course with no on-time figure as 0', () => {
    expect(learningScoreOf({ ...facts, onTimePct: null, tests: [], skillsRequired: 0 }, DEFAULT_LEARNING_RULE).score).toBe(0);
  });

  it('parses the cycle rule, falling back to the defaults', () => {
    expect(parseLearningRule(null)).toEqual(DEFAULT_LEARNING_RULE);
    expect(parseLearningRule('not json')).toEqual(DEFAULT_LEARNING_RULE);
    expect(parseLearningRule({ onTimeWeight: 70, testWeight: -1, finalizeCheck: 'block' })).toEqual({ onTimeWeight: 70, testWeight: 30, skillsWeight: 20, finalizeCheck: 'BLOCK' });
    expect(parseLearningRule('{"finalizeCheck":"maybe"}').finalizeCheck).toBe('WARN');
  });
});

describe('five-part blend', () => {
  it('adds the learning part by its weight', () => {
    // 80×55 + 60×15 + 90×10 + 70×10 + 50×10 = 4400 + 900 + 900 + 700 + 500 = 7400
    expect(blendParts([
      { score: 80, weightPct: 55 }, { score: 60, weightPct: 15 }, { score: 90, weightPct: 10 }, { score: 70, weightPct: 10 }, { score: 50, weightPct: 10 },
    ])).toBe(74);
  });

  it('drops a learning part with no score', () => {
    expect(blendParts([{ score: 80, weightPct: 90 }, { score: null, weightPct: 0 }, { score: null, weightPct: 0 }, { score: null, weightPct: 0 }, { score: null, weightPct: 10 }])).toBe(80);
  });
});

describe('overdue mandatory training', () => {
  const today = new Date('2026-12-12T10:00:00Z');
  const d = (s: string) => new Date(`${s}T00:00:00Z`);

  it('lists mandatory courses past due and not done', () => {
    const out = overdueItems([
      { title: 'Fire safety', isMandatory: true, status: 'IN_PROGRESS', dueDate: d('2026-12-01') },
      { title: 'Due today', isMandatory: true, status: 'ENROLLED', dueDate: d('2026-12-12') },
      { title: 'Done', isMandatory: true, status: 'COMPLETED', dueDate: d('2026-11-01') },
      { title: 'Optional', isMandatory: false, status: 'ENROLLED', dueDate: d('2026-11-01') },
    ], [], today);
    expect(out.map((o) => o.title)).toEqual(['Fire safety']);
  });

  it('lists mandatory classroom sessions missed or not attended', () => {
    const out = overdueItems([], [
      { title: 'Forklift', status: 'APPROVED', scheduleStatus: 'SCHEDULED', scheduledDate: d('2026-12-05'), attendance: null },
      { title: 'Absent', status: 'APPROVED', scheduleStatus: 'COMPLETED', scheduledDate: d('2026-11-20'), attendance: 'ABSENT' },
      { title: 'Attended', status: 'APPROVED', scheduleStatus: 'COMPLETED', scheduledDate: d('2026-11-20'), attendance: 'PRESENT' },
      { title: 'Rejected', status: 'REJECTED', scheduleStatus: 'SCHEDULED', scheduledDate: d('2026-11-01'), attendance: null },
      { title: 'Next week', status: 'APPROVED', scheduleStatus: 'SCHEDULED', scheduledDate: d('2026-12-19'), attendance: null },
    ], today);
    expect(out).toEqual([
      { kind: 'CLASSROOM', title: 'Absent', dueDate: '2026-11-20', status: 'Not attended' },
      { kind: 'CLASSROOM', title: 'Forklift', dueDate: '2026-12-05', status: 'Overdue' },
    ]);
  });

  const overdueCourse = [{ status: 'ENROLLED', dueDate: d('2020-01-01'), course: { title: 'Fire safety', isMandatory: true } }];
  const setWith = (rule: object | null) => db.employeeGoalSet.findFirst.mockResolvedValue({ employeeId: 7, cycle: { learningRuleJson: rule ? JSON.stringify(rule) : null } });

  it('WARN refuses until acknowledged', async () => {
    setWith(null);
    db.courseEnrollment.findMany.mockResolvedValue(overdueCourse);
    db.trainingNomination.findMany.mockResolvedValue([]);
    const r = await overdueTrainingCheck(1, 10, false);
    expect(r?.finalizeCheck).toBe('WARN');
    expect(r?.overdueTraining).toHaveLength(1);
    expect(await overdueTrainingCheck(1, 10, true)).toBeNull();
  });

  it('BLOCK refuses even when acknowledged; OFF never checks', async () => {
    setWith({ finalizeCheck: 'BLOCK' });
    db.courseEnrollment.findMany.mockResolvedValue(overdueCourse);
    db.trainingNomination.findMany.mockResolvedValue([]);
    expect((await overdueTrainingCheck(1, 10, true))?.finalizeCheck).toBe('BLOCK');
    setWith({ finalizeCheck: 'OFF' });
    db.courseEnrollment.findMany.mockClear();
    expect(await overdueTrainingCheck(1, 10, false)).toBeNull();
    expect(db.courseEnrollment.findMany).not.toHaveBeenCalled();
  });

  it('goes on when nothing is overdue', async () => {
    setWith({ finalizeCheck: 'BLOCK' });
    db.courseEnrollment.findMany.mockResolvedValue([]);
    db.trainingNomination.findMany.mockResolvedValue([]);
    expect(await overdueTrainingCheck(1, 10, false)).toBeNull();
  });
});

describe('skill level certificate', () => {
  beforeEach(() => {
    db.skill.findFirst.mockResolvedValue({ name: 'Welding', validityMonths: 24 });
    db.skillLevel.findFirst.mockResolvedValue({ levelNumber: 3, name: 'Skilled' });
    db.trainingCertificate.findMany.mockResolvedValue([]);
    db.trainingCertificate.create.mockResolvedValue({ id: 55 });
  });

  it('is off unless the company switches it on', async () => {
    db.certificateSetting.findUnique.mockResolvedValue({ skillLevelCertificate: false });
    expect(await issueSkillLevelCertificate(1, 7, 2, 3)).toBeNull();
    expect(db.trainingCertificate.create).not.toHaveBeenCalled();
  });

  it('issues once per employee, skill and level', async () => {
    db.certificateSetting.findUnique.mockResolvedValue({ skillLevelCertificate: true, numberFormat: 'CERT{SEQ4}', validityMonths: null });
    db.trainingCertificate.findFirst.mockResolvedValue(null);
    expect(await issueSkillLevelCertificate(1, 7, 2, 3, { now: new Date(2026, 11, 12) })).toBe(55);
    const data = db.trainingCertificate.create.mock.calls[0][0].data;
    expect(data).toMatchObject({ companyId: 1, employeeId: 7, skillId: 2, skillLevelId: 3 });
    expect(data.expiryDate?.toISOString().slice(0, 10)).toBe('2028-12-12');
    expect(db.trainingHistory.create.mock.calls[0][0].data).toMatchObject({ programName: 'Welding – L3 Skilled', method: 'SKILL LEVEL' });

    db.trainingCertificate.findFirst.mockResolvedValue({ id: 55 });
    db.trainingCertificate.create.mockClear();
    expect(await issueSkillLevelCertificate(1, 7, 2, 3)).toBeNull();
    expect(db.trainingCertificate.create).not.toHaveBeenCalled();
  });

  it('names the certificate after skill and level', () => {
    expect(skillLevelTitle('CNC', { levelNumber: 5, name: 'Expert' })).toBe('CNC – L5 Expert');
  });
});

describe('certificate from Document Templates', () => {
  it('looks up the template version active on the issue date', async () => {
    const asOf = new Date('2025-06-30T23:59:59Z');
    expect(await fillDocumentTemplate(1, 'TRAINING_CERTIFICATE', {}, { asOf })).toBeNull();
    expect(resolve).toHaveBeenCalledWith(1, 'TRAINING_CERTIFICATE', asOf);
  });

  it('uses today when no date is given', async () => {
    await fillDocumentTemplate(1, 'TRAINING_CERTIFICATE', {});
    const calls = resolve.mock.calls as unknown as Array<[number, string, Date]>;
    expect(Math.abs(calls[0][2].getTime() - Date.now())).toBeLessThan(5000);
  });
});
