import { describe, expect, it } from 'vitest';
import { cleanLinks, linkFor, onTimeCompletionPct } from '@/lib/learning/performanceLink';

describe('cleanLinks', () => {
  const skills = new Set([2, 3]);
  const levels = new Set([4, 5]);

  it('keeps valid rows and trims codes', () => {
    const r = cleanLinks([{ sourceType: 'kpi', sourceCode: ' KPI-DEFECT ', skillId: 2, levelId: 5 }], skills, levels);
    expect(r).toEqual({ links: [{ sourceType: 'KPI', sourceCode: 'KPI-DEFECT', skillId: 2, levelId: 5 }] });
  });

  it('rejects an unknown type, missing code, skill or level', () => {
    expect(cleanLinks([{ sourceType: 'X', sourceCode: 'A', skillId: 2, levelId: 5 }], skills, levels)).toHaveProperty('error');
    expect(cleanLinks([{ sourceType: 'KPI', sourceCode: '', skillId: 2, levelId: 5 }], skills, levels)).toHaveProperty('error');
    expect(cleanLinks([{ sourceType: 'KPI', sourceCode: 'A', skillId: 9, levelId: 5 }], skills, levels)).toHaveProperty('error');
    expect(cleanLinks([{ sourceType: 'KPI', sourceCode: 'A', skillId: 2, levelId: 9 }], skills, levels)).toHaveProperty('error');
  });

  it('rejects the same item twice (case-insensitive) but allows a KPI and a competency with one code', () => {
    expect(cleanLinks([
      { sourceType: 'KPI', sourceCode: 'Q1', skillId: 2, levelId: 5 },
      { sourceType: 'KPI', sourceCode: 'q1', skillId: 3, levelId: 4 },
    ], skills, levels)).toHaveProperty('error');
    expect(cleanLinks([
      { sourceType: 'KPI', sourceCode: 'Q1', skillId: 2, levelId: 5 },
      { sourceType: 'COMPETENCY', sourceCode: 'Q1', skillId: 3, levelId: 4 },
    ], skills, levels)).not.toHaveProperty('error');
  });

  it('needs a list', () => {
    expect(cleanLinks({}, skills, levels)).toHaveProperty('error');
  });
});

describe('linkFor', () => {
  const links = [{ sourceType: 'KPI', sourceCode: 'KPI-DEFECT' }, { sourceType: 'COMPETENCY', sourceCode: 'TEAM' }];
  it('matches by type and code without case', () => {
    expect(linkFor(links, 'KPI', 'kpi-defect')).toBe(links[0]);
    expect(linkFor(links, 'COMPETENCY', 'team ')).toBe(links[1]);
    expect(linkFor(links, 'KPI', 'TEAM')).toBeNull();
  });
});

describe('onTimeCompletionPct', () => {
  const from = new Date('2026-01-01');
  const to = new Date('2026-12-31');
  it('is null when nothing was due in the period', () => {
    expect(onTimeCompletionPct([{ dueDate: null, completedAt: null }, { dueDate: new Date('2025-05-01'), completedAt: null }], from, to)).toBeNull();
  });
  it('counts a course finished on the due day as on time', () => {
    const pct = onTimeCompletionPct([
      { dueDate: new Date('2026-03-10T00:00:00'), completedAt: new Date('2026-03-10T18:00:00') },
      { dueDate: new Date('2026-04-10'), completedAt: new Date('2026-04-12') },
      { dueDate: new Date('2026-05-10'), completedAt: null },
      { dueDate: new Date('2026-06-10'), completedAt: new Date('2026-06-01') },
    ], from, to);
    expect(pct).toBe(50);
  });
});
