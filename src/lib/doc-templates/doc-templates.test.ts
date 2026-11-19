/**
 * Editable document templates — content model, variants, rendering and the
 * PDF import, with no database (a branding object is passed in directly).
 */

import { describe, expect, it } from 'vitest';
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {
  EMPTY_RULES, LETTER_DOC_TYPES, defaultContent, parseBody, parseContent, parseInline, pickVariant, placeholderSource,
  placeholdersIn, type DocSection, type LetterContent,
} from './content';
import { applyRefPrefix, type DocBrand } from './branding';
import { pdfSafe, renderLetterContent } from './render';
import { flattenLists, importPdf } from './import';
import { salaryRowsFrom } from './templates';

const BRAND: DocBrand = {
  companyId: 1, configured: true, name: 'Sample Industries Pvt Ltd', address: '12 Main Road, Chennai - 600001', phone: '044 2222 3333',
  email: 'hr@sample.test', website: 'www.sample.test', cin: 'U00000TN2020PTC000000', accentColor: '#1F3673', logo: null, showLogo: true,
  signatoryName: 'R. Priya', signatoryTitle: 'HR Manager', signature: null, seal: null,
  footerNote: 'This is a computer-generated document.', showFooter: true, refPrefix: 'SAMPLE/HR', letterhead: null,
};

const VALUES: Record<string, string> = {
  'company.name': 'Sample Industries Pvt Ltd', 'person.name': 'Arun Kumar', 'person.titledName': 'Mr. Arun Kumar', 'person.code': 'EMP042',
  'person.designation': 'Driver', 'person.department': 'Transport', 'person.joinDate': '15 December 2026', 'letter.ctc': 'Rs. 3,60,000',
  'letter.probation': '6 months', 'person.noticePeriod': '1 month (30 days)', 'letter.reportingManager': 'Priya R', 'letter.workLocation': 'Chennai',
  'letter.validUntil': '30 November 2026', 'letter.effectiveDate': '01 January 2027', 'letter.previousDesignation': 'Helper',
  'person.hisHer': 'his', 'person.himHer': 'him', 'person.heSheLower': 'he', 'person.relationPrefix': 'S/O', 'person.fatherName': 'Kumar S',
  'letter.lastWorkingDay': '31 March 2027', 'letter.purpose': 'a bank loan', 'letter.misconduct': 'late attendance', 'letter.absencePeriod': 'November 2026',
  'letter.explanationDeadline': '21 November 2026', 'letter.transferLocation': 'Hosur', 'letter.previousDepartment': 'Stores',
  'letter.internshipPeriod': 'Dec 2026 – Feb 2027', 'intern.college': 'Anna University', 'letter.previousCtc': 'Rs. 3,00,000', 'letter.incrementPercent': '20%',
};

async function pdfText(bytes: Uint8Array): Promise<string> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes), verbosity: 0, isEvalSupported: false }).promise;
  let out = '';
  for (let p = 1; p <= doc.numPages; p++) {
    const c = await (await doc.getPage(p)).getTextContent();
    out += c.items.map((i) => ('str' in i ? i.str : '')).join(' ') + '\n';
  }
  return out.replace(/\s+/g, ' ');
}

describe('body markup', () => {
  it('reads bold, italic and placeholders', () => {
    const r = parseInline('Dear **{{Employee Name}}**, *welcome* to 5 * 3 teams');
    expect(r.map((x) => [x.text, x.bold, x.italic, x.placeholder ?? null])).toEqual([
      ['Dear ', false, false, null],
      ['Employee Name', true, false, 'Employee Name'],
      [', ', false, false, null],
      ['welcome', false, true, null],
      [' to 5 * 3 teams', false, false, null],
    ]);
  });
  it('splits paragraphs, lists and locked blocks', () => {
    const b = parseBody('One\ntwo\n\n- a\n- b\n1. x\n[[SALARY_TABLE]]\nThree');
    expect(b.map((x) => x.type)).toEqual(['p', 'ul', 'ol', 'block', 'p']);
    expect(placeholdersIn('{{A}} and {{ B }} and {{A}}')).toEqual(['A', 'B']);
  });
  it('maps friendly names and codes to sources', () => {
    expect(placeholderSource('Employee Name')).toBe('person.name');
    expect(placeholderSource('notice period')).toBe('person.noticePeriod');
    expect(placeholderSource('person.grade')).toBe('person.grade');
    expect(placeholderSource('Something Else')).toBeNull();
  });
});

describe('variants', () => {
  const section: DocSection = {
    id: 'role', heading: 'Role', showHeading: true, body: 'default', variants: [
      { id: 'g', label: 'Grade E2', rules: { ...EMPTY_RULES, gradeIds: [2] }, body: 'grade' },
      { id: 'd', label: 'Driver', rules: { ...EMPTY_RULES, designationIds: [7] }, body: 'driver' },
      { id: 'dd', label: 'Driver in Transport', rules: { ...EMPTY_RULES, designationIds: [7], departmentIds: [3] }, body: 'driver-transport' },
      { id: 'none', label: 'No rules', rules: EMPTY_RULES, body: 'never' },
    ],
  };
  it('picks the most specific match', () => {
    expect(pickVariant(section, { designationId: 7, departmentId: 3, gradeId: 2 })?.id).toBe('dd');
    expect(pickVariant(section, { designationId: 7, departmentId: 9, gradeId: 2 })?.id).toBe('d');
    expect(pickVariant(section, { designationId: 1, gradeId: 2 })?.id).toBe('g');
    expect(pickVariant(section, { designationId: 1 })).toBeNull();
  });
  it('round-trips through parseContent', () => {
    const c = parseContent(JSON.stringify({ ...(defaultContent('OFFER_LETTER') as LetterContent), sections: [section] })) as LetterContent;
    expect(c.sections[0].variants).toHaveLength(4);
    expect(c.sections[0].variants[2].rules.departmentIds).toEqual([3]);
  });
});

describe('reference prefix', () => {
  it('replaces the first segment only when the company set one', () => {
    expect(applyRefPrefix('KAPLHR/Appt', 'SUKI/HR')).toBe('SUKI/HR/Appt');
    expect(applyRefPrefix('HRM/OFL', 'ACME/')).toBe('ACME/OFL');
    expect(applyRefPrefix('KAPLHR/Appt', '')).toBe('KAPLHR/Appt');
  });
});

describe('rendering', () => {
  const outDir = path.join(os.tmpdir(), 'hrms-doc-templates');
  mkdirSync(outDir, { recursive: true });

  it.each(LETTER_DOC_TYPES)('renders the ready-made %s with every value filled', async (docType) => {
    const content = defaultContent(docType) as LetterContent;
    const r = await renderLetterContent({
      content, docType, brand: BRAND, values: VALUES, match: {}, referenceNo: 'SAMPLE/HR/X/2026/0001',
      letterDate: '14 November 2026', companyName: BRAND.name, mode: 'issue',
      data: {
        salaryRows: salaryRowsFrom({ 'offer.salaryTable': JSON.stringify([['Basic', 'Rs. 15,000', 'Rs. 1,80,000']]), 'offer.monthlyCtc': 'Rs. 30,000', 'offer.annualCtc': 'Rs. 3,60,000' }),
        documentList: ['Aadhaar card', 'PAN card'], roles: ['Drive the company vehicle safely.'],
      },
    });
    writeFileSync(path.join(outDir, `${docType}.pdf`), r.pdf);
    const text = await pdfText(r.pdf);
    expect(text).toContain(BRAND.name);
    expect(text).toContain('SAMPLE/HR/X/2026/0001');
    expect(r.missing).toEqual([]);
    expect(text).not.toMatch(/\{\{|\[\[/);
  });

  it('shows missing values in a preview and flows onto more pages', async () => {
    const content = defaultContent('OFFER_LETTER') as LetterContent;
    content.sections.push({ id: 'long', heading: 'Long', showHeading: true, body: Array.from({ length: 60 }, (_, i) => `Clause ${i + 1}: {{Grade}} applies.`).join('\n\n'), variants: [] });
    const r = await renderLetterContent({
      content, docType: 'OFFER_LETTER', brand: BRAND, values: { 'person.name': 'Arun' }, match: {}, letterDate: '14 November 2026',
      companyName: BRAND.name, mode: 'preview',
    });
    expect(r.missing).toContain('Grade');
    const text = await pdfText(r.pdf);
    expect(text).toContain('[Grade]');
    expect(text).toMatch(/Page 1 of [2-9]/);
  });

  it('uses the variant the person matches', async () => {
    const content = defaultContent('OFFER_LETTER') as LetterContent;
    content.sections[1].variants = [{ id: 'drv', label: 'Driver', rules: { ...EMPTY_RULES, designationIds: [7] }, body: 'You will hold a valid heavy vehicle licence.' }];
    const r = await renderLetterContent({
      content, docType: 'OFFER_LETTER', brand: BRAND, values: VALUES, match: { designationId: 7 }, letterDate: '14 November 2026',
      companyName: BRAND.name, mode: 'issue',
    });
    expect(r.variants.find((v) => v.sectionId === 'role')?.variant).toBe('Driver');
    expect(await pdfText(r.pdf)).toContain('heavy vehicle licence');
    // The register copy is the wording that printed, placeholders filled, no markup or blocks.
    expect(r.text).toContain('heavy vehicle licence');
    expect(r.text).not.toMatch(/\{\{|\[\[|\*\*/);
  });

  it('returns the printed wording as plain text for the register', async () => {
    const content = defaultContent('CONFIRMATION') as LetterContent;
    content.greeting = 'Dear {{Employee Name}},';
    content.sections = [{ id: 'body', heading: 'Confirmation', showHeading: false, body: 'You are **confirmed**.\n\nA line added for this letter only.\n\n[[SIGNATURE]]', variants: [] }];
    const r = await renderLetterContent({
      content, docType: 'CONFIRMATION', brand: BRAND, values: VALUES, match: {}, letterDate: '16 November 2026',
      companyName: BRAND.name, mode: 'issue',
    });
    expect(r.text).toBe('Dear Arun Kumar,\n\nYou are confirmed.\n\nA line added for this letter only.');
  });

  it('keeps ₹ printable', () => {
    expect(pdfSafe('₹ 3,60,000')).toBe('Rs. 3,60,000');
  });
});

describe('import', () => {
  it('reads a letter PDF back into sections', async () => {
    const content = defaultContent('CONFIRMATION') as LetterContent;
    const r = await renderLetterContent({
      content, docType: 'CONFIRMATION', brand: BRAND, values: VALUES, match: {}, referenceNo: 'R/1', letterDate: '14 November 2026',
      companyName: BRAND.name, mode: 'issue',
    });
    const imported = await importPdf('CONFIRMATION', r.pdf);
    expect(imported.content.title).toBe('Confirmation Letter');
    expect(imported.content.greeting).toMatch(/^Dear Arun Kumar/);
    const body = imported.content.sections.map((s) => s.body).join('\n');
    expect(body).toContain('We are pleased to confirm your services');
    expect(body).not.toContain('12 Main Road'); // letterhead left out
  });
});

describe('review fixes', () => {
  it('never fails on characters Helvetica cannot draw, and wraps a long footer note', async () => {
    const brand: DocBrand = {
      ...BRAND,
      name: 'சுகி Soft → Pvt Ltd',
      signatoryName: 'ப்ரியா R',
      footerNote: `Registered office ₹ note — ${'long text '.repeat(40)}`,
    };
    const r = await renderLetterContent({
      content: { ...(defaultContent('CONFIRMATION') as LetterContent), title: 'Confirmation → Letter' },
      docType: 'CONFIRMATION', brand, values: { ...VALUES, 'person.name': 'அருண் Kumar' }, match: {},
      letterDate: '14 November 2026', companyName: BRAND.name, mode: 'issue',
    });
    const text = await pdfText(r.pdf);
    expect(text).toContain('Soft Pvt Ltd');
    expect(text).toContain('Rs. note');
  });

  it('keeps a salary sentence as text when importing a PDF', async () => {
    const content = defaultContent('INCREMENT_LETTER') as LetterContent;
    content.sections[0].body = 'Your annual CTC of Rs 6,00,000 is effective 01.04.2026 for the year.';
    const r = await renderLetterContent({ content, docType: 'INCREMENT_LETTER', brand: BRAND, values: VALUES, match: {}, letterDate: '14 November 2026', companyName: BRAND.name, mode: 'issue' });
    const imported = await importPdf('INCREMENT_LETTER', r.pdf);
    expect(imported.salaryTable).toBe(false);
    expect(imported.content.sections.map((s) => s.body).join(' ')).toContain('annual CTC of Rs 6,00,000');
  });

  it('flattens nested Word lists without losing items', () => {
    const html = '<p>Intro</p><ul><li>One<ul><li>One-a</li></ul></li><li>Two</li></ul><ol><li>First</li><li>Second</li></ol>';
    const out = flattenLists(html);
    const paras = [...out.matchAll(/<p>([\s\S]*?)<\/p>/g)].map((m) => m[1].trim());
    expect(paras).toEqual(['Intro', '- One', '- One-a', '- Two', '1. First', '2. Second']);
  });
});

describe('footer on a long letter', () => {
  it('renders page numbers with a long footer note and writes a sample', async () => {
    const content = defaultContent('OFFER_LETTER') as LetterContent;
    content.sections.push({ id: 'more', heading: 'More terms', showHeading: true, body: Array.from({ length: 30 }, (_, i) => `- Term ${i + 1} applies to everyone.`).join('\n'), variants: [] });
    const r = await renderLetterContent({
      content, docType: 'OFFER_LETTER', brand: { ...BRAND, footerNote: `This is a computer-generated document. ${'Registered office details and more text. '.repeat(6)}` },
      values: VALUES, match: {}, letterDate: '14 November 2026', companyName: BRAND.name, mode: 'issue',
    });
    writeFileSync(path.join(os.tmpdir(), 'hrms-doc-templates', 'LONG_FOOTER.pdf'), r.pdf);
    expect(await pdfText(r.pdf)).toMatch(/Page 2 of \d/);
  });
});
