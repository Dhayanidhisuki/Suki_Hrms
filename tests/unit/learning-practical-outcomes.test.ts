import { beforeEach, describe, expect, it, vi } from 'vitest';

// External and on-the-job training must leave history and raise the level
// (2026-12-01: completing either changed nothing).
const db = vi.hoisted(() => ({
  externalTraining: { findFirst: vi.fn() },
  externalTrainingParticipant: { findMany: vi.fn() },
  ojtAssignment: { findFirst: vi.fn() },
  trainingProgram: { findFirst: vi.fn() },
  trainingHistory: { findFirst: vi.fn(), create: vi.fn() },
  competency: { findFirst: vi.fn() },
  employeeSkillLevel: { findFirst: vi.fn() },
  employeeCompetency: { findFirst: vi.fn(), upsert: vi.fn() },
  skillLevel: { findFirst: vi.fn() },
}));
const applyTrainingResult = vi.hoisted(() => vi.fn());
vi.mock('@/lib/prisma', () => ({ prisma: db }));
vi.mock('@/lib/learning/skillFlow', () => ({ applyTrainingResult }));
vi.mock('@/lib/learning/shared', () => ({ auditLearning: vi.fn(), resolveTnaIfGapClosed: vi.fn() }));

import { applyExternalCompletion, applyOjtCompletion, raiseFromTraining } from '@/lib/learning/practicalOutcomes';

const actor = { userId: 1, employeeId: null, source: 'user' as const, ipAddress: null };

beforeEach(() => {
  vi.clearAllMocks();
  db.trainingHistory.findFirst.mockResolvedValue(null);
  db.employeeSkillLevel.findFirst.mockResolvedValue(null);
  db.employeeCompetency.findFirst.mockResolvedValue(null);
  applyTrainingResult.mockResolvedValue({ action: 'RAISED', levelId: 3 });
});

describe('raiseFromTraining', () => {
  const base = { companyId: 1, actor, employeeId: 5, sourceId: 9, sourceTitle: 'x' };

  it('never lowers a level already held', async () => {
    db.employeeSkillLevel.findFirst.mockResolvedValue({ currentLevel: { levelNumber: 4 } });
    db.skillLevel.findFirst.mockResolvedValue({ id: 2, levelNumber: 2 });
    await expect(raiseFromTraining({ ...base, item: { itemType: 'SKILL', itemId: 7 }, toLevelId: 2 })).resolves.toBe('NONE');
    expect(applyTrainingResult).not.toHaveBeenCalled();
  });

  it('passes on a practical sign-off instead of raising', async () => {
    db.skillLevel.findFirst.mockResolvedValue({ id: 3, levelNumber: 3 });
    applyTrainingResult.mockResolvedValue({ action: 'SIGN_OFF', levelId: 3 });
    await expect(raiseFromTraining({ ...base, item: { itemType: 'SKILL', itemId: 7 }, toLevelId: 3 })).resolves.toBe('SIGN_OFF');
  });
});

describe('applyExternalCompletion', () => {
  beforeEach(() => {
    db.externalTraining.findFirst.mockResolvedValue({ id: 4, title: 'Forklift', status: 'COMPLETED', trainingProgramId: null, startDate: null });
    db.externalTrainingParticipant.findMany.mockResolvedValue([{ employeeId: 5 }, { employeeId: 6 }]);
  });

  it('writes one history row per completed participant, keyed by the record', async () => {
    await expect(applyExternalCompletion(1, actor, 4)).resolves.toBe(2);
    expect(db.trainingHistory.create.mock.calls[0][0].data).toMatchObject({ employeeId: 5, programName: 'External: Forklift (#4)', method: 'EXTERNAL' });
    // No linked program: no level changes.
    expect(applyTrainingResult).not.toHaveBeenCalled();
  });

  it('does nothing the second time, or before completion', async () => {
    db.trainingHistory.findFirst.mockResolvedValue({ id: 1 });
    await expect(applyExternalCompletion(1, actor, 4)).resolves.toBe(0);
    db.externalTraining.findFirst.mockResolvedValue({ id: 4, title: 'Forklift', status: 'APPROVED' });
    await expect(applyExternalCompletion(1, actor, 4)).resolves.toBe(0);
    expect(db.trainingHistory.create).not.toHaveBeenCalled();
  });
});

describe('applyOjtCompletion', () => {
  it('records history and raises the competency one level when no program names a level', async () => {
    db.ojtAssignment.findFirst.mockResolvedValue({ id: 8, employeeId: 5, status: 'COMPLETED', trainingProgramId: null, competencyId: 2, skillsCovered: null, endDate: null, signOffDate: null });
    db.competency.findFirst.mockResolvedValue({ name: 'CNC setting' });
    db.skillLevel.findFirst.mockResolvedValue({ id: 11, levelNumber: 1 });
    await expect(applyOjtCompletion(1, actor, 8)).resolves.toBe(true);
    expect(db.trainingHistory.create.mock.calls[0][0].data.programName).toBe('OJT: CNC setting (#8)');
    expect(db.employeeCompetency.upsert.mock.calls[0][0].update).toEqual({ currentLevelId: 11 });
  });
});
