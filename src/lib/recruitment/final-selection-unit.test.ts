import { describe, expect, it } from 'vitest';
import { finalSelectionSchema } from '@/lib/validations/recruitment';

const base = { candidateId: 1, proposedSalary: 300000, joiningDate: '2026-12-01', employmentType: 'Full-Time Employee' };

describe('final selection location', () => {
  it('keeps the chosen unit', () => {
    const parsed = finalSelectionSchema.parse({ ...base, unitId: '10' });
    expect(parsed.unitId).toBe(10);
  });

  it('stays optional', () => {
    expect(finalSelectionSchema.parse(base).unitId).toBeUndefined();
    expect(finalSelectionSchema.parse({ ...base, unitId: '' }).unitId).toBeUndefined();
  });
});
