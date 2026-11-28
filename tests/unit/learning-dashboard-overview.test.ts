import { describe, expect, it } from 'vitest';
import {
  activitySeries, completionsPerWeek, courseProgressRows, designationSkillLevels, rollingWindows,
} from '@/lib/learning/dashboardExtras';

const now = new Date('2026-11-28T10:00:00');

describe('designationSkillLevels', () => {
  const r = (employeeId: number, currentLevel: number, currentLevelId: number | null = currentLevel ? currentLevel : null) => ({ employeeId, currentLevel, currentLevelId });

  it('is empty for no rows', () => {
    expect(designationSkillLevels([], new Map())).toEqual([]);
  });

  it('buckets levels per designation and counts distinct people', () => {
    const des = new Map([[1, 'Operator'], [2, 'Operator'], [3, 'Supervisor']]);
    const out = designationSkillLevels([r(1, 1), r(1, 2), r(2, 0), r(2, 3), r(2, 5), r(3, 4), r(3, 4)], des);
    expect(out).toEqual([
      { designation: 'Operator', people: 2, pairs: 5, l1: 1, l2: 1, l3: 1, l4: 1, notRated: 1 },
      { designation: 'Supervisor', people: 1, pairs: 2, l1: 0, l2: 0, l3: 0, l4: 2, notRated: 0 },
    ]);
  });

  it('treats a missing level as not rated and an unknown designation as "No designation"', () => {
    const out = designationSkillLevels([r(9, 2, null)], new Map());
    expect(out[0]).toMatchObject({ designation: 'No designation', notRated: 1, l2: 0 });
  });

  it('sorts by people, then name', () => {
    const des = new Map([[1, 'B'], [2, 'A'], [3, 'C'], [4, 'C']]);
    expect(designationSkillLevels([r(1, 1), r(2, 1), r(3, 1), r(4, 1)], des).map((d) => d.designation)).toEqual(['C', 'A', 'B']);
  });
});

describe('rollingWindows', () => {
  it('builds daily windows ending today, oldest first', () => {
    const w = rollingWindows(now, 1, 7);
    expect(w).toHaveLength(7);
    expect(w[6]).toEqual({ start: '2026-11-28', end: '2026-11-28', label: '28 Nov' });
    expect(w[0].start).toBe('2026-11-22');
  });

  it('builds 7-day windows labelled by their first day', () => {
    const w = rollingWindows(now, 7, 2);
    expect(w).toEqual([
      { start: '2026-11-15', end: '2026-11-21', label: '15 Nov' },
      { start: '2026-11-22', end: '2026-11-28', label: '22 Nov' },
    ]);
  });
});

describe('activitySeries', () => {
  it('splits online seconds and classroom hours into day / week / month buckets', () => {
    const s = activitySeries(
      [{ key: '2026-11-28', seconds: 5400 }, { key: '2026-11-20', seconds: 3600 }, { key: '2026-07-10', seconds: 7200 }, { key: '2026-05-01', seconds: 99999 }],
      [{ key: '2026-11-27', hours: 6 }, { key: '2026-10-05', hours: 4 }],
      now,
    );
    expect(s.day).toHaveLength(7);
    expect(s.day[6]).toEqual({ label: '28 Nov', online: 1.5, classroom: 0 });
    expect(s.day[5]).toEqual({ label: '27 Nov', online: 0, classroom: 6 });
    expect(s.week).toHaveLength(8);
    expect(s.week[7]).toMatchObject({ online: 1.5, classroom: 6 });
    expect(s.week[6]).toMatchObject({ online: 1, classroom: 0 });
    expect(s.month.map((m) => m.label)).toEqual(['Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov']);
    expect(s.month[5]).toMatchObject({ online: 2.5, classroom: 6 });
    expect(s.month[4]).toMatchObject({ online: 0, classroom: 4 });
    expect(s.month[1]).toMatchObject({ online: 2, classroom: 0 });
    // May is outside the six months.
    expect(s.month.reduce((n, m) => n + m.online, 0)).toBe(4.5);
  });
});

describe('completionsPerWeek', () => {
  it('counts completions in the last four rolling weeks', () => {
    const d = (s: string) => new Date(s);
    expect(completionsPerWeek([d('2026-11-28T09:00:00'), d('2026-11-22T00:30:00'), d('2026-11-21T23:00:00'), d('2026-11-01T12:00:00'), d('2026-10-01T12:00:00')], now))
      .toEqual([1, 0, 1, 2]);
  });
});

describe('courseProgressRows', () => {
  it('keeps courses with learners, top by learners, rounded progress', () => {
    const courses = [{ id: 1, title: 'Safety' }, { id: 2, title: 'Lathe' }, { id: 3, title: 'Unused' }, { id: 4, title: 'Quality' }];
    const stats = [{ courseId: 1, learners: 5, avgProgress: 62.4 }, { courseId: 2, learners: 9, avgProgress: 10.5 }, { courseId: 4, learners: 5, avgProgress: 80 }, { courseId: 99, learners: 50, avgProgress: 1 }];
    expect(courseProgressRows(courses, stats, 2)).toEqual([
      { courseId: 2, title: 'Lathe', learners: 9, avgProgressPct: 11 },
      { courseId: 4, title: 'Quality', learners: 5, avgProgressPct: 80 },
    ]);
    expect(courseProgressRows(courses, stats).map((c) => c.courseId)).toEqual([2, 4, 1]);
  });
});
