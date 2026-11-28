import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));

import { bestScore, istMonthStart, learningStreak, pickMainSkill, secondsThisWeek, skillDots, skillTone } from '@/lib/learning/learningHome';

const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
const row = (skillId: number, name: string, cur: number | null, req: number) => ({
  skillId, skillName: name, currentLevelId: cur == null ? null : 100 + cur, currentLevel: cur ?? 0, currentName: cur == null ? null : `L${cur}`, requiredLevel: req, gap: req - (cur ?? 0),
});

describe('learning streak (India-time days)', () => {
  const today = d('2026-11-28');
  it('counts back from today', () => {
    expect(learningStreak([{ day: d('2026-11-28'), seconds: 60 }, { day: d('2026-11-27'), seconds: 5 }, { day: d('2026-11-26'), seconds: 1 }], today)).toBe(3);
  });
  it('today still empty: the run ending yesterday counts', () => {
    expect(learningStreak([{ day: d('2026-11-27'), seconds: 60 }, { day: d('2026-11-26'), seconds: 60 }], today)).toBe(2);
  });
  it('a gap or a zero-second day ends the run', () => {
    expect(learningStreak([{ day: d('2026-11-28'), seconds: 60 }, { day: d('2026-11-27'), seconds: 0 }, { day: d('2026-11-26'), seconds: 60 }], today)).toBe(1);
    expect(learningStreak([{ day: d('2026-11-25'), seconds: 60 }], today)).toBe(0);
    expect(learningStreak([], today)).toBe(0);
  });
});

describe('seconds this week', () => {
  it('sums Monday to today only', () => {
    // 2026-11-28 is a Saturday; the week starts Monday 2026-11-23.
    const days = [{ day: d('2026-11-22'), seconds: 999 }, { day: d('2026-11-23'), seconds: 600 }, { day: d('2026-11-28'), seconds: 3000 }];
    expect(secondsThisWeek(days, d('2026-11-28'))).toBe(3600);
  });
});

describe('best test score this month', () => {
  it('month starts at 00:00 India time on the 1st', () => {
    expect(istMonthStart(new Date('2026-11-28T10:00:00Z')).toISOString()).toBe('2026-10-31T18:30:00.000Z');
    // 30 Nov 20:00 UTC is already 1 Dec in India.
    expect(istMonthStart(new Date('2026-11-30T20:00:00Z')).toISOString()).toBe('2026-11-30T18:30:00.000Z');
  });
  it('highest submitted score on or after the month start; null when none', () => {
    const from = new Date('2026-10-31T18:30:00Z');
    expect(bestScore([
      { scorePct: 72.5, submittedAt: new Date('2026-11-03T05:00:00Z') },
      { scorePct: '88.00', submittedAt: new Date('2026-11-20T05:00:00Z') },
      { scorePct: 99, submittedAt: new Date('2026-10-30T05:00:00Z') },
      { scorePct: 100, submittedAt: null },
    ], from)).toBe(88);
    expect(bestScore([], from)).toBeNull();
  });
});

describe('skill dots and main skill', () => {
  it('tone matches the Skill Grid: met / 1 short / 2+ short / not rated', () => {
    expect(skillTone({ currentLevelId: 1, gap: 0 })).toBe('met');
    expect(skillTone({ currentLevelId: 1, gap: -1 })).toBe('met');
    expect(skillTone({ currentLevelId: 1, gap: 1 })).toBe('open');
    expect(skillTone({ currentLevelId: 1, gap: 2 })).toBe('critical');
    expect(skillTone({ currentLevelId: null, gap: 3 })).toBe('none');
  });
  it('up to 4 dots, biggest gap first', () => {
    const dots = skillDots([row(1, 'A', 3, 3), row(2, 'B', 1, 3), row(3, 'C', null, 2), row(4, 'D', 2, 3), row(5, 'E', 4, 3)]);
    expect(dots.map((x) => x.name)).toEqual(['B', 'C', 'D', 'A']);
    expect(dots[0]).toMatchObject({ have: 1, need: 3, tone: 'critical' });
    expect(dots[1]).toMatchObject({ have: null, need: 2, tone: 'none' });
  });
  it('main skill: the largest job gap, else the highest level held, else none', () => {
    expect(pickMainSkill([row(1, 'Welding', 2, 3), row(2, 'Lathe', 1, 4)], [])).toMatchObject({ name: 'Lathe', level: 1 });
    expect(pickMainSkill([row(3, 'Not rated', null, 2)], [])).toMatchObject({ name: 'Not rated', level: null });
    expect(pickMainSkill([row(1, 'Welding', 3, 3)], [{ skillId: 9, skillName: 'Forklift', level: 4, levelName: 'Can train' }])).toMatchObject({ name: 'Forklift', level: 4 });
    expect(pickMainSkill([], [{ skillId: 9, skillName: 'Forklift', level: 4, levelName: 'x', expired: true }])).toBeNull();
    expect(pickMainSkill([], [])).toBeNull();
  });
});
