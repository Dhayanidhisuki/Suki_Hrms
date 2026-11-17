/**
 * Daily Attendance Sources filter (2026-11-17): expected source from the
 * employee's recent attendance, and display tags from DailyAttendance.source.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));

import { sourceGroupFor, sourceTags } from '@/lib/attendanceSourceGroups';

describe('sourceGroupFor', () => {
  it('recent device punches → device user, otherwise App / Web', () => {
    expect(sourceGroupFor(true)).toBe('Biometric');
    expect(sourceGroupFor(false)).toBe('App/Web');
  });
});

describe('sourceTags', () => {
  it('maps the feed names', () => {
    expect(sourceTags('biometric')).toEqual(['Biometric']);
    expect(sourceTags('app')).toEqual(['App']);
    expect(sourceTags('hrms')).toEqual(['Web']);
    expect(sourceTags('manual')).toEqual(['Manual']);
  });

  it('splits combined feeds and drops duplicates', () => {
    expect(sourceTags('biometric+app')).toEqual(['Biometric', 'App']);
    expect(sourceTags('hrms+web')).toEqual(['Web']);
  });
});
