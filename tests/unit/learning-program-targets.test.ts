import { describe, expect, it } from 'vitest';
import { programTargets } from '@/lib/learning/programTargets';

// A classroom program linked to both a skill and a competency must raise both
// (2026-11-29: it raised only the competency, so the skill's score bands and
// practical sign-off never ran).
describe('programTargets', () => {
  it('returns the skill first, then the competency, when both are linked', () => {
    expect(programTargets({ skillId: 2, competencyId: 7 })).toEqual([
      { itemType: 'SKILL', itemId: 2 },
      { itemType: 'COMPETENCY', itemId: 7 },
    ]);
  });

  it('returns only what is linked', () => {
    expect(programTargets({ skillId: 2, competencyId: null })).toEqual([{ itemType: 'SKILL', itemId: 2 }]);
    expect(programTargets({ skillId: null, competencyId: 7 })).toEqual([{ itemType: 'COMPETENCY', itemId: 7 }]);
  });

  it('returns nothing for a program with no links or no program', () => {
    expect(programTargets({ skillId: null, competencyId: null })).toEqual([]);
    expect(programTargets(null)).toEqual([]);
    expect(programTargets(undefined)).toEqual([]);
  });
});
