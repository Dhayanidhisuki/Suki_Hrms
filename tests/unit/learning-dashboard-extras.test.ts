import { describe, expect, it } from 'vitest';
import { skillSummary } from '@/lib/learning/dashboardExtras';

const row = (employeeId: number, skillId: number, cur: number, req: number, extra: Partial<{ levelAchievedAt: Date | null; expiredAt: Date | null; validityMonths: number | null }> = {}) => ({
  employeeId, skillId, currentLevel: cur, requiredLevel: req, gap: req - cur,
  levelAchievedAt: null, expiredAt: null, validityMonths: null, ...extra,
});

describe('skillSummary', () => {
  const now = new Date('2026-11-28T10:00:00');

  it('is zero for no rows', () => {
    expect(skillSummary([], now)).toEqual({ skillPairs: 0, skillsMetPct: 0, skillGapsOpen: 0, skillsSinglePerson: 0, skillLevelsExpired: 0, skillLevelsExpiringSoon: 0 });
  });

  it('counts met %, gaps and skills only one person meets', () => {
    const s = skillSummary([row(1, 10, 2, 2), row(2, 10, 1, 2), row(1, 20, 3, 2), row(2, 20, 2, 2), row(3, 30, 0, 1)], now);
    expect(s.skillPairs).toBe(5);
    expect(s.skillsMetPct).toBe(60);
    expect(s.skillGapsOpen).toBe(2);
    expect(s.skillsSinglePerson).toBe(1); // skill 10 (skill 20 has two, skill 30 none)
  });

  it('flags expired and expiring-within-30-days levels', () => {
    const s = skillSummary([
      row(1, 10, 2, 2, { expiredAt: new Date('2026-11-01') }),
      row(2, 10, 2, 2, { levelAchievedAt: new Date('2025-12-10'), validityMonths: 12 }), // ends 10 Dec 2026
      row(3, 10, 2, 2, { levelAchievedAt: new Date('2026-06-01'), validityMonths: 12 }), // ends Jun 2027
    ], now);
    expect(s.skillLevelsExpired).toBe(1);
    expect(s.skillLevelsExpiringSoon).toBe(1);
  });
});
