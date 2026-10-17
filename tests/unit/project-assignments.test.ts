import { describe, it, expect } from 'vitest';
import { periodsOverlap, maxCommittedPercent, assignmentStatus } from '@/lib/project-assignments';
import { projectSideAssignmentSchema } from '@/lib/validations/project-assignment';

const d = (s: string) => new Date(`${s}T00:00:00.000Z`);

describe('periodsOverlap', () => {
  it('detects shared days, inclusive of boundaries', () => {
    expect(periodsOverlap({ from: d('2026-01-01'), to: d('2026-01-31') }, { from: d('2026-01-31'), to: d('2026-02-28') })).toBe(true);
    expect(periodsOverlap({ from: d('2026-01-01'), to: d('2026-01-31') }, { from: d('2026-02-01'), to: d('2026-02-28') })).toBe(false);
  });

  it('treats a null end as open-ended', () => {
    expect(periodsOverlap({ from: d('2026-01-01'), to: null }, { from: d('2030-01-01'), to: d('2030-01-02') })).toBe(true);
    expect(periodsOverlap({ from: d('2026-06-01'), to: null }, { from: d('2026-01-01'), to: d('2026-05-31') })).toBe(false);
  });
});

describe('maxCommittedPercent', () => {
  it('allows two non-overlapping 60% rows', () => {
    const peak = maxCommittedPercent(
      { from: d('2026-07-01'), to: d('2026-12-31'), percent: 60 },
      [{ from: d('2026-01-01'), to: d('2026-06-30'), percent: 60 }]
    );
    expect(peak).toBe(60);
  });

  it('adds overlapping rows', () => {
    const peak = maxCommittedPercent(
      { from: d('2026-03-01'), to: d('2026-09-30'), percent: 50 },
      [{ from: d('2026-01-01'), to: d('2026-06-30'), percent: 60 }]
    );
    expect(peak).toBe(110);
  });

  it('finds the busiest day when several rows start inside the candidate', () => {
    // 40 (candidate) + 30 (Jan–Dec) + 40 (from Jun) = 110 from June, only 70 before.
    const peak = maxCommittedPercent(
      { from: d('2026-01-01'), to: null, percent: 40 },
      [
        { from: d('2026-01-01'), to: d('2026-12-31'), percent: 30 },
        { from: d('2026-06-01'), to: null, percent: 40 },
      ]
    );
    expect(peak).toBe(110);
  });

  it('does not count rows that end before the candidate starts', () => {
    const peak = maxCommittedPercent(
      { from: d('2026-01-01'), to: null, percent: 100 },
      [{ from: d('2025-01-01'), to: d('2025-12-31'), percent: 100 }]
    );
    expect(peak).toBe(100);
  });
});

describe('assignmentStatus', () => {
  const today = d('2026-10-17');
  it('classifies upcoming / active / ended', () => {
    expect(assignmentStatus(d('2026-11-01'), null, today)).toBe('upcoming');
    expect(assignmentStatus(d('2026-01-01'), null, today)).toBe('active');
    expect(assignmentStatus(d('2026-01-01'), d('2026-10-17'), today)).toBe('active');
    expect(assignmentStatus(d('2026-01-01'), d('2026-10-16'), today)).toBe('ended');
  });
});

describe('projectSideAssignmentSchema', () => {
  it('accepts a minimal body and nulls empty optionals', () => {
    const r = projectSideAssignmentSchema.safeParse({ employeeId: '7', contributionPercent: '50', effectiveFrom: '2026-01-01', effectiveTo: '', batchName: '' });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.employeeId).toBe(7);
      expect(r.data.contributionPercent).toBe(50);
      expect(r.data.effectiveTo).toBeNull();
      expect(r.data.batchName).toBeNull();
    }
  });

  it('rejects 0%, >100%, and an end before the start', () => {
    expect(projectSideAssignmentSchema.safeParse({ employeeId: 1, contributionPercent: 0, effectiveFrom: '2026-01-01' }).success).toBe(false);
    expect(projectSideAssignmentSchema.safeParse({ employeeId: 1, contributionPercent: 101, effectiveFrom: '2026-01-01' }).success).toBe(false);
    expect(projectSideAssignmentSchema.safeParse({ employeeId: 1, contributionPercent: 10, effectiveFrom: '2026-02-01', effectiveTo: '2026-01-01' }).success).toBe(false);
  });
});
