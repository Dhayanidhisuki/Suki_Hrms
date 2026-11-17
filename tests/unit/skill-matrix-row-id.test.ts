import { describe, expect, it } from 'vitest';
import { skillMatrixRowId } from '@/lib/learning/skillMatrixRowId';

describe('skillMatrixRowId', () => {
  it('no longer collides on the pairs the old formula mixed up', () => {
    // Pairs seen in the demo data, all equal under emp×1M+competency / emp×2M+skill.
    const pairs: Array<[[number, number], [number, number]]> = [
      [[2, 8], [1, 8]],
      [[4, 8], [2, 8]],
      [[20, 4], [10, 4]],
      [[18, 4], [9, 4]],
      [[22, 9], [11, 9]],
      [[24, 9], [12, 9]],
    ];
    for (const [[compEmp, compId], [skillEmp, skillId]] of pairs) {
      expect(skillMatrixRowId(compEmp, 'COMPETENCY', compId)).not.toBe(skillMatrixRowId(skillEmp, 'SKILL', skillId));
    }
  });

  it('is unique across every employee × kind × item in a realistic range', () => {
    const seen = new Set<number>();
    for (let emp = 1; emp <= 300; emp++) {
      for (const kind of ['COMPETENCY', 'SKILL'] as const) {
        for (let item = 1; item <= 60; item++) seen.add(skillMatrixRowId(emp, kind, item));
      }
    }
    expect(seen.size).toBe(300 * 2 * 60);
  });

  it('stays a safe integer for large ids', () => {
    expect(Number.isSafeInteger(skillMatrixRowId(400_000_000, 'SKILL', 9_999_999))).toBe(true);
  });
});
