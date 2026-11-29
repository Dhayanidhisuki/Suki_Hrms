import { describe, expect, it } from 'vitest';
import { RESOLVABLE_NEED_STATUSES, needItemFilter } from '@/lib/learning/needMatch';

// A closed skill gap must resolve the needs raised for that skill (2026-11-29:
// only competency needs were matched, so skill needs stayed open for ever).
describe('needItemFilter', () => {
  it('matches a skill gap on the need skill', () => {
    expect(needItemFilter('SKILL', 2)).toEqual({ skillId: 2 });
  });

  it('matches a competency gap on the need competency', () => {
    expect(needItemFilter('COMPETENCY', 7)).toEqual({ competencyId: 7 });
  });

  it('only resolves needs that still wait for training', () => {
    expect([...RESOLVABLE_NEED_STATUSES]).toEqual(['SUBMITTED', 'APPROVED', 'PLANNED']);
  });
});
