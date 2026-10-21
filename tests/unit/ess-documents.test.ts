import { describe, expect, it } from 'vitest';
import { essStatusLabel, isIssuedByHr, visibleEssDocuments } from '@/lib/essDocuments';

const doc = (uploadMode: string, verificationStatus: string, id = 1) => ({ id, uploadMode, verificationStatus });

describe('visibleEssDocuments', () => {
  it('keeps earlier copies of HR-filed documents (letters, payslips)', () => {
    const rows = [doc('HR_ONLY', 'Verified', 3), doc('HR_ONLY', 'Superseded', 2), doc('HR_ONLY', 'Superseded', 1)];
    expect(visibleEssDocuments(rows).map((d) => d.id)).toEqual([3, 2, 1]);
  });

  it('hides a document the employee uploaded and later replaced', () => {
    const rows = [doc('EMPLOYEE', 'Verified', 2), doc('EMPLOYEE', 'Superseded', 1)];
    expect(visibleEssDocuments(rows).map((d) => d.id)).toEqual([2]);
  });

  it('leaves every other status alone', () => {
    const rows = [doc('EMPLOYEE', 'Uploaded'), doc('EMPLOYEE', 'Rejected'), doc('EMPLOYEE', 'Withdrawn')];
    expect(visibleEssDocuments(rows)).toHaveLength(3);
  });

  it('treats a row with no uploadMode as employee-uploaded', () => {
    expect(visibleEssDocuments([{ verificationStatus: 'Superseded' }])).toEqual([]);
  });
});

describe('labels', () => {
  it('calls a superseded copy "Earlier copy" and leaves other statuses as they are', () => {
    expect(essStatusLabel('Superseded')).toBe('Earlier copy');
    expect(essStatusLabel('Verified')).toBe('Verified');
  });

  it('identifies HR-filed documents', () => {
    expect(isIssuedByHr({ uploadMode: 'HR_ONLY' })).toBe(true);
    expect(isIssuedByHr({ uploadMode: 'EMPLOYEE' })).toBe(false);
    expect(isIssuedByHr({})).toBe(false);
  });
});
