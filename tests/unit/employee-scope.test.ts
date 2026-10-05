import { describe, it, expect } from 'vitest';
import { parseScopeValues, isUnrestricted, isCompanyWideRole } from '@/lib/employee/scope';

describe('data scope — helpers (§20)', () => {
  it('parses the stored comma list, trimming blanks', () => {
    expect(parseScopeValues('DEP-PRD, DEP-QLY ,,')).toEqual(['DEP-PRD', 'DEP-QLY']);
    expect(parseScopeValues(null)).toEqual([]);
    expect(parseScopeValues('')).toEqual([]);
  });

  it('GLOBAL or COMPANY anywhere in the assignments means unrestricted', () => {
    expect(isUnrestricted([{ scopeType: 'DEPARTMENT', scopeValues: 'X', treeDepth: null }])).toBe(false);
    expect(isUnrestricted([{ scopeType: 'DEPARTMENT', scopeValues: 'X', treeDepth: null }, { scopeType: 'COMPANY', scopeValues: null, treeDepth: null }])).toBe(true);
    expect(isUnrestricted([{ scopeType: 'GLOBAL', scopeValues: null, treeDepth: null }])).toBe(true);
    expect(isUnrestricted([])).toBe(false);
  });

  it('Company Admin and HR Admin are company-wide by role; every other role is not', () => {
    expect(isCompanyWideRole('company-admin')).toBe(true);
    expect(isCompanyWideRole('hr-admin')).toBe(true);
    expect(isCompanyWideRole('hr-viewer')).toBe(false);
    expect(isCompanyWideRole('employee')).toBe(false);
    expect(isCompanyWideRole(null)).toBe(false);
    expect(isCompanyWideRole('')).toBe(false);
  });
});
