import { describe, expect, it } from 'vitest';
import { toIsoDate } from '@/lib/employee-bulk-import';

describe('employee bulk import — toIsoDate', () => {
  it('keeps YYYY-MM-DD as-is', () => {
    expect(toIsoDate('2012-01-21')).toBe('2012-01-21');
  });

  it('reads DD/MM/YYYY day-first, including days above 12', () => {
    expect(toIsoDate('21/01/2012')).toBe('2012-01-21');
    expect(toIsoDate('17/08/2012')).toBe('2012-08-17');
  });

  it('never swaps day and month when the day is 12 or below', () => {
    expect(toIsoDate('05/02/1992')).toBe('1992-02-05');
    expect(toIsoDate('02/07/2012')).toBe('2012-07-02');
  });

  it('accepts dash and dot separators and single-digit parts', () => {
    expect(toIsoDate('21-01-2012')).toBe('2012-01-21');
    expect(toIsoDate('21.01.2012')).toBe('2012-01-21');
    expect(toIsoDate('5/2/1992')).toBe('1992-02-05');
  });

  it('rejects impossible dates instead of rolling them over', () => {
    expect(toIsoDate('31/02/2012')).toBeNull();
    expect(toIsoDate('15/13/2012')).toBeNull();
  });

  it('returns null for blank', () => {
    expect(toIsoDate('')).toBeNull();
    expect(toIsoDate(null)).toBeNull();
  });
});
