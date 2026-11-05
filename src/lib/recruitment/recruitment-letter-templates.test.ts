/**
 * The Recruitment letter templates in sample-templates/recruitment-letters/ must fill
 * completely from HRMS data: every {{placeholder}} maps to a data source (none is left for
 * someone to type), and the SUKI logo stays in the design. Set LETTER_PREVIEW_DIR to also
 * write each filled letter as a PNG for checking by eye. No database is used.
 */

import { describe, expect, it, vi } from 'vitest';
import path from 'path';
import { mkdir, readFile, writeFile } from 'fs/promises';
import { PDFDocument } from 'pdf-lib';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));

import { detectTemplateFields } from '@/lib/letters/letter-template-fill';
import { fillTemplatePdf, renderTemplatePng } from '@/lib/document-placeholders';
import { LOGO_SOURCE, MANUAL_SOURCE } from '@/lib/document-placeholder-sources';

const DIR = path.join(process.cwd(), 'sample-templates', 'recruitment-letters');
const PREVIEW = process.env.LETTER_PREVIEW_DIR;

const SAMPLE: Record<string, string> = {
  'letter.ref': 'HRM/OFL/2026/0013',
  'letter.date': '05 November 2026',
  'person.name': 'Mr. Arun Kumar Ramaswamy',
  'person.designation': 'Senior Software Engineer',
  'person.department': 'Product Engineering',
  'person.joinDate': '15 November 2026',
  'letter.effectiveDate': '15 November 2026',
  'letter.ctc': 'Rs 3,00,000 / Annum',
  'letter.employmentType': 'Full-Time Employee',
  'letter.probation': '6 months',
  'letter.reportingManager': 'Suresh Kumar',
  'letter.workLocation': 'Chennai',
  'letter.validUntil': '20 November 2026',
  'letter.internshipPeriod': '01 Dec 2026 to 28 Feb 2027',
};

describe.each(['offer-letter', 'joining-letter', 'internship-acceptance', 'internship-completion'])('%s template', (name) => {
  it('fills completely from HRMS data and keeps the logo', async () => {
    const bytes = new Uint8Array(await readFile(path.join(DIR, `${name}.pdf`)));
    const { fields } = await detectTemplateFields(bytes);

    expect(fields.filter((f) => f.source === MANUAL_SOURCE).map((f) => f.key)).toEqual([]);
    expect(fields.some((f) => f.source === LOGO_SOURCE)).toBe(true);

    const values = Object.fromEntries(fields.filter((f) => f.source !== LOGO_SOURCE).map((f) => [f.key, SAMPLE[f.source] ?? `MISSING ${f.source}`]));
    expect(Object.values(values).filter((v) => v.startsWith('MISSING'))).toEqual([]);

    const filled = await fillTemplatePdf(bytes, fields, values, null);
    const doc = await PDFDocument.load(filled);
    expect(doc.getPageCount()).toBe(1);

    if (PREVIEW) {
      await mkdir(PREVIEW, { recursive: true });
      await writeFile(path.join(PREVIEW, `${name}.png`), await renderTemplatePng(filled, 0));
    }
  }, 60_000);
});
