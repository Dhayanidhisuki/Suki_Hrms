import { describe, expect, it } from 'vitest';
import {
  AADHAAR_RE,
  diffForLog,
  ESS_ACTIVITY,
  findBlockedFields,
  HR_CONTROLLED_FIELDS,
  IFSC_RE,
  maskSensitive,
  onlyPresent,
  PAN_RE,
} from '@/lib/essSelfEditFields';

describe('findBlockedFields', () => {
  it('rejects every HR-controlled field the brief names', () => {
    for (const f of [
      'employeeCode', 'oldEmployeeCode', 'companyId', 'unitId', 'departmentId', 'designationId',
      'gradeId', 'reportingManagerId', 'joinDate', 'status', 'ctc', 'monthlyCtc', 'shiftMasterId',
    ]) {
      expect(HR_CONTROLLED_FIELDS).toContain(f);
      expect(findBlockedFields({ [f]: 'x' })).toEqual([f]);
    }
  });

  it('rejects an employeeId or verification status smuggled in by the client', () => {
    expect(findBlockedFields({ employeeId: 9, verificationStatus: 'verified' })).toEqual(['employeeId', 'verificationStatus']);
  });

  it('lets ordinary self-service fields through', () => {
    expect(findBlockedFields({ firstName: 'A', personalEmail: 'a@b.co', panNumber: 'ABCDE1234F', accountNumber: '123456' })).toEqual([]);
  });

  it('is safe on non-object bodies', () => {
    expect(findBlockedFields(null)).toEqual([]);
    expect(findBlockedFields([])).toEqual([]);
    expect(findBlockedFields('status')).toEqual([]);
  });
});

describe('onlyPresent', () => {
  it('drops keys the client never sent (so zod defaults cannot overwrite them)', () => {
    const parsed = { gender: 'Male', physicallyChallenged: false, internationalWorker: false };
    expect(onlyPresent(parsed, { gender: 'Male' })).toEqual({ gender: 'Male' });
  });

  it('keeps explicit false and null', () => {
    expect(onlyPresent({ a: false, b: null, c: 1 }, { a: false, b: null })).toEqual({ a: false, b: null });
  });
});

describe('maskSensitive', () => {
  it('keeps only the last four characters', () => {
    expect(maskSensitive('ABCDE1234F')).toBe('******234F');
    expect(maskSensitive('123456789012')).toBe('********9012');
  });
  it('fully masks short values and returns null for empty', () => {
    expect(maskSensitive('123')).toBe('***');
    expect(maskSensitive('')).toBeNull();
    expect(maskSensitive(null)).toBeNull();
    expect(maskSensitive(undefined)).toBeNull();
  });
});

describe('diffForLog', () => {
  it('records old and new only for changed fields', () => {
    const d = diffForLog({ bankName: 'SBI', branchName: 'Main' }, { bankName: 'HDFC', branchName: 'Main' });
    expect(d.changed).toEqual(['bankName']);
    expect(d.oldValue).toEqual({ bankName: 'SBI' });
    expect(d.newValue).toEqual({ bankName: 'HDFC' });
  });

  it('never puts a full sensitive value in the log', () => {
    const d = diffForLog({ panNumber: 'ABCDE1234F' }, { panNumber: 'ZZZZZ9999Z' }, ['panNumber']);
    expect(JSON.stringify(d)).not.toContain('ABCDE1234F');
    expect(JSON.stringify(d)).not.toContain('ZZZZZ9999Z');
    expect(d.oldValue.panNumber).toBe('******234F');
    expect(d.newValue.panNumber).toBe('******999Z');
  });

  it('treats empty string, null and undefined as unchanged, and compares dates by value', () => {
    expect(diffForLog({ a: null }, { a: '' }).changed).toEqual([]);
    expect(diffForLog({}, { a: undefined }).changed).toEqual([]);
    expect(diffForLog({ d: new Date('2020-01-01') }, { d: new Date('2020-01-01') }).changed).toEqual([]);
    expect(diffForLog({ d: new Date('2020-01-01') }, { d: new Date('2021-01-01') }).changed).toEqual(['d']);
  });

  it('handles a missing before record (first-time create)', () => {
    const d = diffForLog(null, { bankName: 'SBI' });
    expect(d.changed).toEqual(['bankName']);
    expect(d.oldValue).toEqual({ bankName: null });
  });
});

describe('formats and activity names', () => {
  it('validates PAN, Aadhaar and IFSC', () => {
    expect(PAN_RE.test('ABCDE1234F')).toBe(true);
    expect(PAN_RE.test('abcde1234f')).toBe(false);
    expect(AADHAAR_RE.test('123456789012')).toBe(true);
    expect(AADHAAR_RE.test('12345678901')).toBe(false);
    expect(IFSC_RE.test('SBIN0001234')).toBe(true);
    expect(IFSC_RE.test('SBIN1001234')).toBe(false);
  });

  it('uses ess_-prefixed activity types HR can filter on, within the 50-char column', () => {
    expect(ESS_ACTIVITY.bank).toBe('ess_bank_updated');
    expect(ESS_ACTIVITY.kyc).toBe('ess_kyc_updated');
    expect(ESS_ACTIVITY.record('experience', 'updated')).toBe('ess_experience_updated');
    expect(ESS_ACTIVITY.record('dependents', 'deleted').length).toBeLessThanOrEqual(50);
  });
});
