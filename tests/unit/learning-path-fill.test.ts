import { describe, expect, it } from 'vitest';
import { fillFromSkill, gapsText, levelStepText, type FillCourse } from '@/lib/learning/pathFill';

// Level ids deliberately differ from level numbers.
const levels = [
  { id: 11, levelNumber: 1 }, { id: 12, levelNumber: 2 }, { id: 13, levelNumber: 3 },
  { id: 14, levelNumber: 4 }, { id: 15, levelNumber: 5 },
];
const REACT = 2;
const NEXT = 3;
const course = (id: number, title: string, skillId: number | null, from: number | null, to: number | null, status = 'PUBLISHED'): FillCourse =>
  ({ id, title, status, skillId, skillFromLevelId: from, skillLevelOnCompletionId: to });

const courses = [
  course(8, 'React 19 - Beyond the Basics', REACT, 12, 13),
  course(1, 'React Fundamentals', REACT, 11, 12),
  course(9, 'Next.js App Router', NEXT, 12, 13),
  course(20, 'React Advanced (draft)', REACT, 13, 14, 'DRAFT'),
  course(21, 'General safety', null, null, null),
];

describe('fillFromSkill', () => {
  it('orders a skill\'s courses by the level they reach', () => {
    expect(fillFromSkill(courses, levels, REACT, 3).courseIds).toEqual([1, 8]);
  });

  it('stops at the target level', () => {
    expect(fillFromSkill(courses, levels, REACT, 2).courseIds).toEqual([1]);
  });

  it('skips draft courses and other skills', () => {
    const r = fillFromSkill(courses, levels, REACT, 5);
    expect(r.courseIds).toEqual([1, 8]);
    expect(r.gaps).toEqual([{ from: 1, to: 1 }, { from: 4, to: 5 }]);
  });

  it('reports a missing first step when the first course starts above Any', () => {
    expect(fillFromSkill(courses, levels, NEXT, 3)).toEqual({ courseIds: [9], gaps: [{ from: 1, to: 2 }] });
  });

  it('treats "Any level" as a start from nothing', () => {
    const r = fillFromSkill([course(30, 'Git basics', 7, null, 11), course(31, 'Git teams', 7, 11, 12)], levels, 7, 2);
    expect(r).toEqual({ courseIds: [30, 31], gaps: [] });
  });

  it('keeps two courses that reach the same level, lower start first', () => {
    const r = fillFromSkill([course(41, 'B', 5, 11, 13), course(40, 'A', 5, null, 13)], levels, 5, 3);
    expect(r.courseIds).toEqual([40, 41]);
    expect(r.gaps).toEqual([]);
  });

  it('returns the whole range as a gap when the skill has no course', () => {
    expect(fillFromSkill(courses, levels, 99, 3)).toEqual({ courseIds: [], gaps: [{ from: 1, to: 3 }] });
  });
});

describe('labels', () => {
  it('formats a level step', () => {
    expect(levelStepText(null, 1)).toBe('Any → L1');
    expect(levelStepText(2, 3)).toBe('L2 → L3');
    expect(levelStepText(1, null)).toBeNull();
  });

  it('formats gaps', () => {
    expect(gapsText([])).toBe('');
    expect(gapsText([{ from: 1, to: 1 }])).toBe('Level 1');
    expect(gapsText([{ from: 1, to: 2 }])).toBe('Levels 1–2');
    expect(gapsText([{ from: 1, to: 1 }, { from: 4, to: 5 }])).toBe('Levels 1, 4–5');
  });
});
