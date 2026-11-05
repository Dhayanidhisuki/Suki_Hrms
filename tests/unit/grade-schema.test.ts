import { describe, expect, it } from 'vitest';
import { gradeSchema } from '@/lib/validations/master';

const base = { code: 'G1', name: 'Trainee', isActive: true };

describe('gradeSchema designations', () => {
  it('rejects an empty designation list, which would clear the mapping', () => {
    expect(gradeSchema.safeParse({ ...base, designationIds: [] }).success).toBe(false);
  });

  it('accepts one or several designations', () => {
    expect(gradeSchema.safeParse({ ...base, designationIds: [1] }).success).toBe(true);
    expect(gradeSchema.safeParse({ ...base, designationIds: [1, 2] }).success).toBe(true);
  });

  it('still accepts a legacy single designationId', () => {
    expect(gradeSchema.safeParse({ ...base, designationId: 1 }).success).toBe(true);
  });
});
