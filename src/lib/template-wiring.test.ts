/**
 * Template fixes of 2026-11-10: a template whose file was missing at first
 * read must not be stuck with an empty field list, the Email Template
 * attachment must reach the mail, and a template-master body must replace
 * the built-in letter text. Prisma and file storage are mocked.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({ documentTemplateFile: { update: vi.fn(async () => ({})) } }));
const readStoredFile = vi.hoisted(() => vi.fn());

vi.mock('@/lib/prisma', () => ({ prisma: db }));
vi.mock('@/lib/file-storage', () => ({ readStoredFile }));

import { templateFieldsOf } from '@/lib/letters/letter-template-fill';
import { templateAttachment } from '@/lib/recruitment/mailer';
import { generateLetterPdf } from '@/lib/letters/generate-letter';

beforeEach(() => vi.clearAllMocks());

describe('templateFieldsOf', () => {
  const row = { id: 7, filePath: 'document-templates/1/x.pdf' };

  it('keeps a saved non-empty field list without reading the file', async () => {
    const saved = JSON.stringify({ v: 1, fields: [{ key: 'name', label: 'Name', source: 'person.name', editable: true }] });
    const out = await templateFieldsOf({ ...row, fieldsJson: saved });
    expect(out.fields).toHaveLength(1);
    expect(readStoredFile).not.toHaveBeenCalled();
  });

  it('does not store an empty list when the file is missing', async () => {
    readStoredFile.mockRejectedValue(new Error('File not found'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const out = await templateFieldsOf({ ...row, fieldsJson: null });
    expect(out.fields).toEqual([]);
    expect(db.documentTemplateFile.update).not.toHaveBeenCalled();
  });

  it('re-reads a template that was stored with no fields', async () => {
    readStoredFile.mockRejectedValue(new Error('File not found'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await templateFieldsOf({ ...row, fieldsJson: JSON.stringify({ v: 1, fields: [] }) });
    expect(readStoredFile).toHaveBeenCalledWith(row.filePath);
  });
});

describe('templateAttachment', () => {
  it('turns a web link into a line, never fetching it', async () => {
    expect(await templateAttachment('https://example.com/policy.pdf')).toEqual({ link: 'https://example.com/policy.pdf' });
    expect(readStoredFile).not.toHaveBeenCalled();
  });

  it('attaches a file stored by the app', async () => {
    readStoredFile.mockResolvedValue(Buffer.from('%PDF-1.4'));
    const out = await templateAttachment('/api/uploads/templates/handbook.pdf');
    expect(readStoredFile).toHaveBeenCalledWith('templates/handbook.pdf');
    expect(out?.file).toMatchObject({ filename: 'handbook.pdf', contentType: 'application/pdf' });
  });

  it('skips an unreadable file and an empty value', async () => {
    readStoredFile.mockRejectedValue(new Error('gone'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await templateAttachment('uploads/missing.pdf')).toBeNull();
    expect(await templateAttachment('  ')).toBeNull();
  });

  it('does not read outside public/', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await templateAttachment('/../../etc/passwd')).toBeNull();
  });
});

describe('generateLetterPdf customBody', () => {
  it('renders with a template body instead of the built-in text', async () => {
    const fields = { companyName: 'Acme', personName: 'Asha Rao', designation: 'Engineer' };
    const builtIn = await generateLetterPdf('APPOINTMENT LETTER', 'APT/1', fields, 'APPOINTMENT_LETTER');
    const custom = await generateLetterPdf('APPOINTMENT LETTER', 'APT/1', fields, 'APPOINTMENT_LETTER', 'Dear Asha Rao,\n\nWelcome aboard.');
    expect(custom.length).toBeGreaterThan(500);
    expect(Buffer.from(custom).equals(Buffer.from(builtIn))).toBe(false);
  });
});

import { PDFDocument, StandardFonts } from 'pdf-lib';
import { detectTemplateFields } from '@/lib/letters/letter-template-fill';
import { manualFallbackValue } from '@/lib/document-placeholder-sources';
import { fillTemplatePdf, scanTemplate } from '@/lib/document-placeholders';

describe('manualFallbackValue', () => {
  it('fills F&F sign-off and status fields mapped before their sources existed', () => {
    const data = { 'fnf.salaryStatus': 'SALARY PAID', 'fnf.preparedBy': 'Asha Rao (01-11-2026)', 'fnf.approval1': 'Ravi K', 'fnf.incentiveActual': '1,200.00' };
    expect(manualFallbackValue({ key: 'salary_status', label: 'salaryStatus' }, data)).toBe('SALARY PAID');
    expect(manualFallbackValue({ key: 'prepared_by', label: 'preparedBy' }, data)).toBe('Asha Rao (01-11-2026)');
    expect(manualFallbackValue({ key: 'approval1', label: 'approval1' }, data)).toBe('Ravi K');
    expect(manualFallbackValue({ key: 'incentive_period', label: 'incentivePeriod' }, data)).toBe('1,200.00');
  });

  it('fills No Due department statuses', () => {
    const data = { 'nodue.itStatus': 'CLEARED', 'nodue.itRemark': 'Laptop returned' };
    expect(manualFallbackValue({ key: 'it_status', label: 'itStatus' }, data)).toBe('CLEARED');
    expect(manualFallbackValue({ key: 'it_remarks_sign', label: 'itRemarksSign' }, data)).toBe('Laptop returned');
  });

  it('leaves a field manual when the document has no such data', () => {
    expect(manualFallbackValue({ key: 'company_cin', label: 'companyCIN' }, { 'company.name': 'Acme' })).toBeUndefined();
    // Known source, but not one this document supplies.
    expect(manualFallbackValue({ key: 'absence_month', label: 'absenceMonth' }, { 'letter.ref': 'X' })).toBeUndefined();
  });
});

describe('Incentive Register template', () => {
  it('detects the {{inc_N_…}} employee row and the header placeholders', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([842, 595]);
    const font = await doc.embedFont(StandardFonts.Helvetica);
    page.drawText('{{Incentive Month}}', { x: 40, y: 540, size: 11, font });
    page.drawText('{{Total PMS Net}}', { x: 400, y: 540, size: 11, font });
    page.drawText('{{inc_N_code}}', { x: 40, y: 480, size: 8, font });
    page.drawText('{{inc_N_name}}', { x: 160, y: 480, size: 8, font });
    page.drawText('{{inc_N_18}}', { x: 600, y: 480, size: 8, font });
    const { fields } = await detectTemplateFields(new Uint8Array(await doc.save()));
    const table = fields.find((f) => f.source === 'incentive.rows');
    expect(table?.table?.rows).toHaveLength(1);
    const row = table!.table!.rows[0];
    expect(row).toHaveLength(22);
    expect([row[1], row[2], row[17]].every(Boolean)).toBe(true);
    expect(fields.find((f) => f.label === 'Incentive Month')?.source).toBe('incentive.month');
    expect(fields.find((f) => f.label === 'Total PMS Net')?.source).toBe('incentive.total');
  });

  it('prints every employee into the row, continuing past the design', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([842, 595]);
    const font = await doc.embedFont(StandardFonts.Helvetica);
    page.drawText('{{Incentive Month}}', { x: 40, y: 540, size: 11, font });
    page.drawText('{{inc_N_code}}', { x: 40, y: 480, size: 8, font });
    page.drawText('{{inc_N_name}}', { x: 160, y: 480, size: 8, font });
    page.drawText('{{inc_N_net}}', { x: 600, y: 480, size: 8, font });
    const bytes = new Uint8Array(await doc.save());
    const { fields } = await detectTemplateFields(bytes);
    const rows = Array.from({ length: 30 }, (_, i) => Array.from({ length: 22 }, (_, c) => (c === 1 ? `E${100 + i}` : c === 2 ? `Person ${i}` : c === 17 ? `${i}.00` : '')));
    const values: Record<string, string> = {};
    for (const f of fields) values[f.key] = f.source === 'incentive.rows' ? JSON.stringify(rows) : f.source === 'incentive.month' ? 'October 2026' : '';
    const out = await fillTemplatePdf(bytes, fields, values, null);
    const text = (await scanTemplate(out)).lines.map((l) => l.text).join('\n');
    expect(text).toContain('October 2026');
    expect(text).toContain('E100');
    expect(text).toContain('E129');
  });
});

import { autoSourceFor } from '@/lib/document-placeholder-sources';

describe('document-aware auto-mapping', () => {
  it('maps the same words to each document’s own data', () => {
    expect(autoSourceFor('Generated Date', 'PROMOTION')).toBe('letter.date');
    expect(autoSourceFor('certificateReference', 'OFFER_LETTER')).toBe('letter.ref');
    expect(autoSourceFor('certificateReference', 'NO_DUE_FORM')).toBe('nodue.ref');
    expect(autoSourceFor('fatherName', 'PAYSLIP')).toBe('payslip.father');
    expect(autoSourceFor('fatherName', 'BONAFIDE')).toBe('person.fatherName');
    expect(autoSourceFor('email', 'GATE_PASS')).toBe('pass.email');
    expect(autoSourceFor('Address', 'VISITOR_PASS')).toBe('pass.address');
    expect(autoSourceFor('month', 'FNF_STATEMENT')).toBe('fnf.month');
    expect(autoSourceFor('month', 'BANK_LETTER')).toBe('bank.month');
    expect(autoSourceFor('clBalance', 'PAYSLIP')).toBe('payslip.clBalance');
  });

  it('keeps a field manual when the document has no such data', () => {
    expect(autoSourceFor('College', 'INTERNSHIP_COMPLETION')).toBe('intern.college'); // the internship record
    expect(autoSourceFor('College', 'PAYSLIP')).toBe('manual');
    expect(autoSourceFor('uanNumber', 'PROMOTION')).toBe('manual');
  });
});

describe('split placeholders, prefix and column gaps', () => {
  async function sample() {
    const doc = await PDFDocument.create();
    const page = doc.addPage([600, 400]);
    const font = await doc.embedFont(StandardFonts.Helvetica);
    page.drawText('Monthly {{Amount}} gross', { x: 40, y: 340, size: 11, font });
    page.drawText('Annual {{Amount}} CTC', { x: 40, y: 310, size: 11, font });
    // Two columns ~2× the font size apart: close enough to scan as one line (as in the offer design).
    page.drawText('{{amount}}', { x: 40, y: 260, size: 11, font });
    page.drawText('Id & Address Proof', { x: 40 + font.widthOfTextAtSize('{{amount}}', 11) + 22, y: 260, size: 11, font });
    return new Uint8Array(await doc.save());
  }

  it('fills one placeholder with different values per line, with a prefix', async () => {
    const bytes = await sample();
    const scan = await scanTemplate(bytes);
    const id = (t: string) => scan.lines.find((l) => l.text.startsWith(t))!.id;
    const fields = [
      { key: 'm', label: 'Monthly', source: 'salary.monthlyCtc', editable: true, placeholder: 'amount', lineIds: [id('Monthly')], prefix: 'Rs. ' },
      { key: 'y', label: 'Annual', source: 'salary.annualCtc', editable: true, placeholder: 'amount', lineIds: [id('Annual')], prefix: 'Rs. ' },
      { key: 'x', label: 'Cell', source: 'fixed', editable: false, placeholder: 'amount', lineIds: [id('{{amount}}')] },
    ];
    const out = await fillTemplatePdf(bytes, fields as never, { m: '25,000', y: '3,00,000', x: '99' }, null);
    const text = (await scanTemplate(out)).lines.map((l) => l.text).join('\n');
    expect(text).toContain('Rs. 25,000');
    expect(text).toContain('Rs. 3,00,000');
  });

  it('leaves the other column of a joined line as the design drew it', async () => {
    const bytes = await sample();
    const scan = await scanTemplate(bytes);
    const line = scan.lines.find((l) => l.text.includes('Proof'))!;
    expect(line.text).toContain('{{amount}}'); // the scan joins the two columns into one line
    const fields = [{ key: 'x', label: 'Cell', source: 'salary.basicMonthly', editable: true, placeholder: 'amount', lineIds: [line.id] }];
    const designX = line.glyphs.find((g) => g.ch === 'P')!.x;
    const out = await fillTemplatePdf(bytes, fields as never, { x: '12,500' }, null);
    const after = (await scanTemplate(out)).lines;
    expect(after.map((l) => l.text).join('\n')).toContain('12,500');
    // Not reprinted next to the value: every "Proof" on the page is still at the design's x.
    const xs = after.flatMap((l) => l.glyphs.filter((g, i) => g.ch === 'P' && l.text.slice(i, i + 5) === 'Proof').map((g) => g.x));
    expect(xs.length).toBeGreaterThan(0);
    expect(xs.every((x) => Math.abs(x - designX) < 1)).toBe(true);
  });
});
