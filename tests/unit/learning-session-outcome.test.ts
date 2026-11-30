/**
 * What a classroom session's test and evaluation lead to (rules of 30 Nov 2026).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  trainingSchedule: { findFirst: vi.fn() },
  trainingProgram: { findFirst: vi.fn() },
  assessmentAttempt: { findMany: vi.fn() },
  trainingEffectiveness: { findMany: vi.fn() },
  trainingNeedRequest: { findFirst: vi.fn(), create: vi.fn() },
  employeeSkillLevel: { findFirst: vi.fn() },
  employeeCompetency: { findFirst: vi.fn() },
}));
const shared = vi.hoisted(() => ({
  auditLearning: vi.fn(),
  notifyLearning: vi.fn(),
  resolveTnaIfGapClosed: vi.fn(),
  promoteOnEffectiveness: vi.fn(),
  callerEmployeeId: vi.fn(),
}));

vi.mock('@/lib/prisma', () => ({ prisma: db }));
vi.mock('@/lib/learning/shared', () => shared);
vi.mock('@/lib/learning/skillFlow', () => ({ applyTrainingResult: vi.fn() }));

import { applyManagerEvaluation, managerAverage, sessionDecision, withoutManagerRatings } from '@/lib/learning/sessionOutcome';

const attempt = (result: string, scorePercent = 50, promotedAtSubmit = false) => ({ result, scorePercent, promotedAtSubmit, promoteToLevelId: null });
const actor = { userId: 5, employeeId: null, source: 'user' as const, ipAddress: null };
const record = (rating: number) => ({ id: 1, employeeId: 20, trainingScheduleId: 7, applicationOfLearning: rating, behavioralChange: rating });

beforeEach(() => {
  vi.clearAllMocks();
  shared.callerEmployeeId.mockResolvedValue(99);
  db.trainingSchedule.findFirst.mockResolvedValue({ trainingProgramId: 3, scheduledDate: null });
  db.trainingProgram.findFirst.mockResolvedValue({ id: 3, name: 'Welding', skillId: 4, competencyId: null, toLevelId: 2 });
  db.assessmentAttempt.findMany.mockResolvedValue([]);
  db.trainingEffectiveness.findMany.mockResolvedValue([]);
  db.trainingNeedRequest.findFirst.mockResolvedValue(null);
  db.trainingNeedRequest.create.mockResolvedValue({ id: 11 });
  db.employeeSkillLevel.findFirst.mockResolvedValue(null);
});

describe('session test results', () => {
  it('raises after a pass, with the best score', () => {
    expect(sessionDecision([attempt('FAIL', 40), attempt('PASS', 80), attempt('PASS', 90)])).toMatchObject({ kind: 'RAISE', score: 90 });
  });
  it('asks for retraining only when tried and never passed', () => {
    expect(sessionDecision([attempt('FAIL')]).kind).toBe('RETRAIN');
    expect(sessionDecision([attempt('GRADING_PENDING')]).kind).toBe('NO_TEST');
  });
  it('changes nothing without a test, and does not raise twice', () => {
    expect(sessionDecision([]).kind).toBe('NO_TEST');
    expect(sessionDecision([attempt('PASS', 80, true)]).kind).toBe('ALREADY_RAISED');
  });
});

describe('manager evaluation', () => {
  it('averages only the manager section and strips it from a trainee', () => {
    expect(managerAverage({ applicationOfLearning: 5, behavioralChange: 3, skillImprovement: null })).toBe(4);
    expect(managerAverage({})).toBeNull();
    expect(withoutManagerRatings({ applicationOfLearning: 5, remarks: 'ok' } as { applicationOfLearning?: number; remarks: string })).toEqual({ remarks: 'ok' });
  });

  it('does nothing for a self-evaluation', async () => {
    shared.callerEmployeeId.mockResolvedValue(20);
    await applyManagerEvaluation({ companyId: 1, actor, record: record(5) });
    await applyManagerEvaluation({ companyId: 1, actor, record: record(1) });
    expect(shared.promoteOnEffectiveness).not.toHaveBeenCalled();
    expect(db.trainingNeedRequest.create).not.toHaveBeenCalled();
  });

  it('raises a retraining need for approval when the average is below 3', async () => {
    await applyManagerEvaluation({ companyId: 1, actor, record: record(2) });
    expect(db.trainingNeedRequest.create.mock.calls[0][0].data).toMatchObject({ source: 'RETRAINING', status: 'SUBMITTED', trainingProgramId: 3, skillId: 4, employeeId: 20 });
  });

  it('does not add a second open retraining need', async () => {
    db.trainingNeedRequest.findFirst.mockResolvedValue({ id: 8 });
    await applyManagerEvaluation({ companyId: 1, actor, record: record(2) });
    expect(db.trainingNeedRequest.create).not.toHaveBeenCalled();
  });

  it('raises the level once for a strong evaluation', async () => {
    await applyManagerEvaluation({ companyId: 1, actor, record: record(4) });
    expect(shared.promoteOnEffectiveness).toHaveBeenCalledTimes(1);

    await applyManagerEvaluation({ companyId: 1, actor, record: record(5), previous: { applicationOfLearning: 4 } });
    db.trainingEffectiveness.findMany.mockResolvedValue([{ applicationOfLearning: 5 }]);
    await applyManagerEvaluation({ companyId: 1, actor, record: record(5) });
    expect(shared.promoteOnEffectiveness).toHaveBeenCalledTimes(1);
  });

  it('leaves the level to the session test when that already passed', async () => {
    db.assessmentAttempt.findMany.mockResolvedValue([{ result: 'PASS', scorePercent: 80, submittedAt: new Date(), assessment: { trainingScheduleId: 7, promoteOnPass: false, promoteToLevelId: null } }]);
    await applyManagerEvaluation({ companyId: 1, actor, record: record(5) });
    expect(shared.promoteOnEffectiveness).not.toHaveBeenCalled();
  });
});
