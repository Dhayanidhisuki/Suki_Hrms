import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));

import { typeAppliesTo } from '@/lib/platform/document/applicability';

const profile = { department: ['HR', 'Human Resources'], designation: ['MGR', 'Manager'], employmentType: ['PERM', 'Permanent'] };

describe('typeAppliesTo', () => {
  it('applies to everyone when nothing is restricted', () => {
    expect(typeAppliesTo({}, profile)).toBe(true);
    expect(typeAppliesTo({ applicableDepartment: '  ' }, profile)).toBe(true);
  });
  it('matches names or codes, ignoring case', () => {
    expect(typeAppliesTo({ applicableDepartment: 'finance, human resources' }, profile)).toBe(true);
    expect(typeAppliesTo({ applicableDesignation: 'mgr' }, profile)).toBe(true);
  });
  it('requires every restriction to match', () => {
    expect(typeAppliesTo({ applicableDepartment: 'Finance' }, profile)).toBe(false);
    expect(typeAppliesTo({ applicableDepartment: 'HR', applicableEmploymentType: 'Contract' }, profile)).toBe(false);
  });
  it('never hides a type when the profile is unknown', () => {
    expect(typeAppliesTo({ applicableDepartment: 'Finance' }, null)).toBe(true);
  });
});
