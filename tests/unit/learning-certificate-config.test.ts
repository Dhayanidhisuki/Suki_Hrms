/**
 * Certificate numbering and template placeholders (Masters → Learning → Certificates).
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));

import { formatCertificateNumber, isValidNumberFormat, nextSequence } from '@/lib/learning/certificateConfig';
import { certificatePlaceholder, fillPlaceholders } from '@/lib/learning/certificatePlaceholders';

describe('certificate numbers', () => {
  it('formats the running number and the year', () => {
    expect(formatCertificateNumber('CERT{SEQ4}', 7, 2026)).toBe('CERT0007');
    expect(formatCertificateNumber('AB/CERT/{YYYY}/{SEQ4}', 12, 2026)).toBe('AB/CERT/2026/0012');
  });

  it('continues from the highest number in the same format and year', () => {
    expect(nextSequence('CERT{SEQ4}', 2026, ['CERT0001', 'CERT0009', 'HR-1', 'CERT12A'])).toBe(10);
    expect(nextSequence('AB/{YYYY}/{SEQ4}', 2027, ['AB/2026/0040', 'AB/2027/0002'])).toBe(3);
    expect(nextSequence('AB/{YYYY}/{SEQ4}', 2028, ['AB/2027/0002'])).toBe(1);
  });

  it('accepts only formats with a running number and safe characters', () => {
    expect(isValidNumberFormat('AB/CERT/{YYYY}/{SEQ4}')).toBe(true);
    expect(isValidNumberFormat('CERT')).toBe(false);
    expect(isValidNumberFormat('CERT {SEQ4}')).toBe(false);
    expect(isValidNumberFormat('X'.repeat(40) + '{SEQ4}')).toBe(false);
  });
});

describe('template placeholders', () => {
  it('matches names however they are typed', () => {
    expect(certificatePlaceholder('Employee Name')).toBe('employeeName');
    expect(certificatePlaceholder('employee_name')).toBe('employeeName');
    expect(certificatePlaceholder('Certificate Number')).toBe('certificateNumber');
    expect(certificatePlaceholder('Salary')).toBeNull();
  });

  it('fills known ones and drops unknown ones', () => {
    expect(fillPlaceholders('Given to {{ Employee Name }} for {{Course}}{{Salary}}.', { employeeName: 'Asha', courseTitle: 'Welding' })).toBe('Given to Asha for Welding.');
  });
});
