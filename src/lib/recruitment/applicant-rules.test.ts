import { describe, expect, it } from 'vitest';
import { candidateCreateSchema } from '@/lib/validations/recruitment';
import * as XLSX from 'xlsx';
import { normaliseHeaderRow, parseDateText, readApplicantRows } from './applicant-bulk';
import { gateFromRecords } from './document-rules';

const applicant = (over: Record<string, unknown> = {}) => ({
  firstName: 'Asha', lastName: 'Rao', mobile: '9876543210', email: 'asha@example.com', experienceType: 'Fresher', ...over,
});

describe('applicant rules', () => {
  it('mobile must be exactly 10 digits', () => {
    expect(candidateCreateSchema.safeParse(applicant()).success).toBe(true);
    for (const mobile of ['987654321', '98765432101', '98765abcde', '']) {
      expect(candidateCreateSchema.safeParse(applicant({ mobile })).success).toBe(false);
    }
  });

  it('Aadhaar is optional, exactly 12 digits, and stored without spaces', () => {
    const parsed = candidateCreateSchema.safeParse(applicant({ aadhaar: '1234 5678 9012' }));
    expect(parsed.success && parsed.data.aadhaar).toBe('123456789012');
    expect(candidateCreateSchema.safeParse(applicant({ aadhaar: '' })).success).toBe(true);
    expect(candidateCreateSchema.safeParse(applicant({ aadhaar: '1234 5678 901' })).success).toBe(false);
    expect(candidateCreateSchema.safeParse(applicant({ aadhaar: '1234 5678 90123' })).success).toBe(false);
  });

  it('Fresher or Experienced is required', () => {
    expect(candidateCreateSchema.safeParse(applicant({ experienceType: undefined })).success).toBe(false);
    expect(candidateCreateSchema.safeParse(applicant({ experienceType: 'Student' })).success).toBe(false);
    expect(candidateCreateSchema.safeParse(applicant({ experienceType: 'Experienced' })).success).toBe(true);
  });
});

describe('bulk template', () => {
  it('reads dates as yyyy-mm-dd or dd-mm-yyyy and refuses impossible ones', () => {
    expect(parseDateText('1998-05-21')).toBe('1998-05-21');
    expect(parseDateText('21-05-1998')).toBe('1998-05-21');
    expect(parseDateText('21/5/1998')).toBe('1998-05-21');
    expect(parseDateText('31-02-1998')).toBeNull();
    expect(parseDateText('next week')).toBeNull();
  });

  it('matches headers with or without the star', () => {
    const row = normaliseHeaderRow({ 'First Name *': ' Asha ', 'mobile': 9876543210 });
    expect(row.firstName).toBe('Asha');
    expect(row.mobile).toBe('9876543210');
    expect(row.aadhaar).toBe('');
  });
});

describe('reading an uploaded Excel file', () => {
  const book = (cells: Record<string, XLSX.CellObject>) => {
    const sheet: XLSX.WorkSheet = { '!ref': 'A1:C3', A1: { t: 's', v: 'Mobile *' }, B1: { t: 's', v: 'Aadhaar' }, C1: { t: 's', v: 'Date of Birth' }, ...cells };
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, sheet, 'Applicants');
    return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  };

  it('keeps long numbers whole', () => {
    const [row] = readApplicantRows(book({ A2: { t: 'n', v: 9876543210 }, B2: { t: 'n', v: 123456789012 } }));
    expect(row['Mobile *']).toBe('9876543210');
    expect(row.Aadhaar).toBe('123456789012');
    expect(row.__row).toBe(2);
  });

  it('a real Excel date stays on the same day', () => {
    // 35936 is 21 May 1998 in Excel.
    const [row] = readApplicantRows(book({ A2: { t: 's', v: 'x' }, C2: { t: 'n', v: 35936, z: 'dd-mm-yyyy' } }));
    expect(row['Date of Birth']).toBe('1998-05-21');
  });

  it('drops blank rows', () => {
    expect(readApplicantRows(book({ A2: { t: 's', v: '' }, A3: { t: 's', v: '9876543210' } }))).toHaveLength(1);
  });
});

describe('documents per stage', () => {
  const type = (id: number, over: Record<string, unknown> = {}) => ({
    id, documentCode: `D${id}`, documentName: `Doc ${id}`, mandatory: true, expiryRequired: false,
    departmentId: null, designationId: null, employmentType: null, requiredStage: null, applicableTo: null, ...over,
  });
  const candidate = { departmentId: 1, designationId: 2, experienceType: 'Fresher' };

  it('a mandatory document with no stage is due before the offer', () => {
    const g = gateFromRecords([type(1)], [], candidate, null, 'BEFORE_OFFER');
    expect(g.missing).toEqual(['Doc 1']);
    expect(gateFromRecords([type(1)], [], candidate, null, 'BEFORE_JOINING').required).toHaveLength(0);
  });

  it('each stage checks only its own documents', () => {
    const types = [type(1, { requiredStage: 'BEFORE_OFFER' }), type(2, { requiredStage: 'BEFORE_JOINING' })];
    expect(gateFromRecords(types, [{ documentTypeId: 1, status: 'Verified' }], candidate, null, 'BEFORE_OFFER').ok).toBe(true);
    expect(gateFromRecords(types, [{ documentTypeId: 1, status: 'Verified' }], candidate, null, 'BEFORE_JOINING').missing).toEqual(['Doc 2']);
  });

  it('only Verified counts', () => {
    const g = gateFromRecords([type(1)], [{ documentTypeId: 1, status: 'Uploaded' }], candidate, null, 'BEFORE_OFFER');
    expect(g.ok).toBe(false);
    expect(g.notVerified).toEqual(['Doc 1']);
  });

  it('a not-mandatory document holds nothing up', () => {
    expect(gateFromRecords([type(1, { mandatory: false })], [], candidate, null, 'BEFORE_OFFER').ok).toBe(true);
  });

  it('Experienced-only documents are not asked of a fresher', () => {
    const types = [type(1, { applicableTo: 'Experienced' })];
    expect(gateFromRecords(types, [], candidate, null, 'BEFORE_OFFER').required).toHaveLength(0);
    expect(gateFromRecords(types, [], { ...candidate, experienceType: 'Experienced' }, null, 'BEFORE_OFFER').required).toHaveLength(1);
  });

  it('old candidates with no answer are asked only for documents that apply to everyone', () => {
    const types = [type(1, { applicableTo: 'Fresher' }), type(2)];
    const g = gateFromRecords(types, [], { departmentId: 1, designationId: 2, experienceType: null }, null, 'BEFORE_OFFER');
    expect(g.required.map((r) => r.documentCode)).toEqual(['D2']);
  });
});
