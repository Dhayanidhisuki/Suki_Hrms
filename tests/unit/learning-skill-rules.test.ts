import { describe, expect, it } from 'vitest';
import { bandsFor, cleanBands, cleanRoleRules, levelForScore } from '@/lib/learning/skillRules';

const levels = [
  { id: 11, levelNumber: 1, name: 'Learner' },
  { id: 12, levelNumber: 2, name: 'With help' },
  { id: 13, levelNumber: 3, name: 'Alone' },
  { id: 14, levelNumber: 4, name: 'Can train' },
];

describe('score bands', () => {
  const company = [{ skillId: null, minScore: 90, levelId: 14 }, { skillId: null, minScore: 70, levelId: 13 }, { skillId: null, minScore: 50, levelId: 12 }];
  const welding = [{ skillId: 7, minScore: 100, levelId: 14 }, { skillId: 7, minScore: 85, levelId: 13 }];

  it('score → level with the company default', () => {
    const b = bandsFor(company, 3);
    expect(levelForScore(b, 85)).toBe(13);
    expect(levelForScore(b, 90)).toBe(14);
    expect(levelForScore(b, 49.5)).toBeNull();
  });
  it("a skill's own bands replace the default (e.g. safety needs 100%)", () => {
    const b = bandsFor([...company, ...welding], 7);
    expect(levelForScore(b, 95)).toBe(13);
    expect(levelForScore(b, 80)).toBeNull();
  });
  it('checks bands before saving', () => {
    expect(cleanBands([{ minScore: 90, levelId: 14 }, { minScore: 70, levelId: 13 }], levels)).toEqual({ bands: [{ minScore: 90, levelId: 14 }, { minScore: 70, levelId: 13 }] });
    expect(cleanBands([{ minScore: 90, levelId: 12 }, { minScore: 70, levelId: 13 }], levels)).toEqual({ error: 'A higher score must give a higher level' });
    expect(cleanBands([{ minScore: 70, levelId: 13 }, { minScore: 70, levelId: 14 }], levels)).toEqual({ error: 'Two rows have the same score' });
    expect(cleanBands([{ minScore: 120, levelId: 13 }], levels)).toMatchObject({ error: expect.stringMatching(/0–100/) });
    expect(cleanBands([{ minScore: 60, levelId: 99 }], levels)).toMatchObject({ error: expect.stringMatching(/level/) });
  });
});

describe('learning roles', () => {
  it('keeps valid rules, drops duplicates, refuses unknown roles', () => {
    const roles = new Set([6, 7]);
    expect(cleanRoleRules([
      { action: 'ASSIGN', who: 'ROLE', roleId: 7 },
      { action: 'ASSIGN', who: 'ROLE', roleId: 7 },
      { action: 'SIGN_OFF', who: 'REPORTING_MANAGER' },
    ], roles)).toEqual({ rules: [{ action: 'ASSIGN', who: 'ROLE', roleId: 7 }, { action: 'SIGN_OFF', who: 'REPORTING_MANAGER', roleId: null }] });
    expect(cleanRoleRules([{ action: 'ASSIGN', who: 'ROLE', roleId: 99 }], roles)).toEqual({ error: 'Unknown login role' });
    expect(cleanRoleRules([{ action: 'DELETE', who: 'ROLE', roleId: 6 }], roles)).toMatchObject({ error: expect.any(String) });
  });
});

describe('skill expiry', () => {
  it('a level lapses after its validity months', async () => {
    const { expiryDue } = await import('@/lib/learning/skillFlow');
    const reached = new Date('2026-01-15T00:00:00Z');
    expect(expiryDue(reached, 12, new Date('2026-12-01T00:00:00Z'))).toBe(false);
    expect(expiryDue(reached, 12, new Date('2027-01-15T00:00:00Z'))).toBe(true);
  });
});

describe('skill gaps → training', () => {
  it('the most specific role requirement wins', async () => {
    const { requirementsForJob } = await import('@/lib/learning/skillGaps');
    const reqs = [
      { skillId: 2, departmentId: 5, designationId: null, gradeId: null, jobRole: null, requiredLevelId: 11 },
      { skillId: 2, departmentId: 5, designationId: 9, gradeId: null, jobRole: null, requiredLevelId: 13 },
      { skillId: 3, departmentId: 6, designationId: null, gradeId: null, jobRole: null, requiredLevelId: 12 },
    ];
    const got = requirementsForJob(reqs, { departmentId: 5, designationId: 9, gradeId: null, jobTitle: null });
    expect(got).toEqual([reqs[1]]);
  });
  it('picks the next step that starts at or below the current level', async () => {
    const { bestTraining } = await import('@/lib/learning/skillGaps');
    const opts = [
      { id: 'adv', fromLevel: 2, toLevel: 3 },
      { id: 'basics', fromLevel: 1, toLevel: 2 },
      { id: 'any', fromLevel: null, toLevel: 4 },
    ];
    expect(bestTraining(opts, 1)?.id).toBe('basics');
    expect(bestTraining(opts, 2)?.id).toBe('adv');
    expect(bestTraining(opts, 4)).toBeNull();
  });
});
