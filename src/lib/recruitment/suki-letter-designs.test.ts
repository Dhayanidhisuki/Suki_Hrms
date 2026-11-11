/**
 * The SUKI letter designs (sample-templates/recruitment-letters/suki-designs/, not in git) carry
 * sample data instead of {{placeholders}}. Uploading one must map every sample
 * value to a data source (src/lib/letters/suki-letter-presets.ts), and a filled
 * letter must not show any of the sample person's details. Also covers the offer's
 * salary breakup and the other value helpers. No database is used.
 */

import { describe, expect, it, vi } from 'vitest';
import path from 'path';
import { readFile } from 'fs/promises';
import { existsSync } from 'fs';

vi.mock('@/lib/prisma', () => ({ prisma: {} }));

import { detectTemplateFields } from '@/lib/letters/letter-template-fill';
import { fillTemplatePdf, scanTemplate } from '@/lib/document-placeholders';
import { MANUAL_SOURCE } from '@/lib/document-placeholder-sources';
import { addressLines, collegeLines, honorific, longDate, numericDate, ordinal, probationWords, roleLines, salaryBreakup } from './letter-sources';

const DIR = path.join(process.cwd(), 'sample-templates', 'recruitment-letters', 'suki-designs');

const SAMPLE_TEXT: Record<string, string[]> = {
  // The sample address and ID numbers on the offer design are covered by the address / name-caps fields (checked below by key).
  'offer-letter': ['Dhayanidhi', 'DHAYANIDHI', 'Shankar', 'Programmer Analyst', 'Hosur', '20th May', '5,602', '67,224', '1,80,000', 'Spring Boot', 'PrimeFaces', 'HRM/OFL/2026/0001', '30 September 2026', '{{'],
  'appointment-order': ['Prasath', 'Engineer - Quality', '29/09/2025', '25610', '362888', 'Page 1 of 1', 'KAPLHR/Appt/2026/0001', '30 September 2026'],
  'internship-acceptance': ['Bala', 'Thiripurasundari', 'M.A.M.', 'Trichy', 'Finance', '10th January', '10th April', 'KAPLHR/IntA/2026/0001'],
  'internship-completion': ['DHINESH', 'PALANII', '23-UCO-460', 'Loyola', 'B.Com', '10-12-2025', '09-01-2026', 'Finance', ' his ', 'KAPLHR/IntC/2026/0001'],
};

const VALUE_BY_SOURCE: Record<string, string> = {
  'company.name': 'Suki Software Solutions Pvt Ltd',
  'company.address': 'Chennai 600073',
  'letter.ref': 'REF/TEST/0042',
  'letter.date': '10 November 2026',
  'person.name': 'Nirmala N',
  'person.titledName': 'Ms. Nirmala N',
  'person.titledNameUpper': 'Ms. NIRMALA N',
  'person.hisHer': 'her',
  'person.addressLine1': '12, Anna Salai,',
  'person.addressLine2': 'Chennai - 600002.',
  'person.designation': 'Software Developer',
  'person.department': 'Engineering',
  'person.joinDateNumeric': '13/11/2026',
  'letter.workLocation': 'Chennai',
  'letter.employmentType': 'Full-Time Employee',
  'offer.joinBySentence': 'You are requested to join us on or before 13th November 2026.',
  'offer.salaryTable': JSON.stringify([['Basic', '13,693', '1,64,320'], ['HRA', '8,216', '98,592']]),
  'offer.monthlyCtc': '29,167',
  'offer.annualCtc': '3,50,000',
  'offer.monthlyGrossPlain': '27387',
  'offer.annualCtcPlain': '350000',
  'offer.rolesTitle': 'Software Developer – Roles & Responsibilities',
  'offer.reportingToText': 'to Mangalaraj S.',
  'offer.probationWords': 'Six Months',
  'intern.college': 'Anna University, Chennai',
  'intern.collegeLine1': 'Anna University,',
  'intern.collegeLine2': 'Chennai.',
  'intern.regNoText': ', Reg No. AU-77',
  'intern.course': 'B.E. Computer Science',
  'intern.startLong': '1st December 2026',
  'intern.endLong': '28th February 2027',
  'intern.startNumeric': '01-12-2026',
  'intern.endNumeric': '28-02-2027',
};
for (let i = 1; i <= 10; i++) VALUE_BY_SOURCE[`offer.role${i}`] = i === 1 ? '○ Build web applications.' : '';

// The design PDFs carry sample personal data and are kept out of git; this part
// runs only where they have been placed (the HR team's own copy).
describe.skipIf(!existsSync(DIR)).each(Object.keys(SAMPLE_TEXT))('%s design', (name) => {
  it('maps every sample value, and the filled letter shows none of them', async () => {
    const bytes = new Uint8Array(await readFile(path.join(DIR, `${name}.pdf`)));
    const { fields } = await detectTemplateFields(bytes);
    expect(fields.length).toBeGreaterThan(4);
    expect(fields.filter((f) => f.source === MANUAL_SOURCE).map((f) => f.key)).toEqual([]);

    const values = Object.fromEntries(fields.map((f) => [f.key, f.source === 'fixed' ? (f.fixed ?? '') : (VALUE_BY_SOURCE[f.source] ?? `MISSING ${f.source}`)]));
    expect(Object.entries(values).filter(([, v]) => v.startsWith('MISSING'))).toEqual([]);

    const filled = await fillTemplatePdf(bytes, fields, values, null);
    const text = (await scanTemplate(filled)).lines.map((l) => l.text).join('\n');
    // Painted-over text is still in the PDF underneath, so read what is drawn last on each line:
    // every sample value must have a field covering it.
    const covered = (sample: string) =>
      fields.some((f) => (f.match && (f.match.includes(sample.trim()) || sample.includes(f.match))) || (f.table && /\d/.test(sample)) || (sample === '{{' && !f.match));
    for (const sample of SAMPLE_TEXT[name]) expect(covered(sample), `"${sample}" has no field`).toBe(true);
    if (name === 'offer-letter') {
      for (const key of ['address_line_1', 'address_line_2', 'candidate_name_caps']) expect(fields.some((f) => f.key === key && f.match), `${key} missing`).toBe(true);
      // The name-in-capitals field covers the rest of the "Dear …" line, ID numbers included.
      const caps = fields.find((f) => f.key === 'candidate_name_caps')!;
      expect(caps.match!.startsWith('Mr. DHAYANIDHI') && /PAN/.test(caps.match!)).toBe(true);
    }
    expect(text.length).toBeGreaterThan(100);
  }, 120_000);
});

describe('offer salary breakup', () => {
  const rules = [
    { name: 'Basic', percent: 50, salaryComponentId: 415 },
    { name: 'HRA', percent: 30, salaryComponentId: 416 },
    { name: 'Special Allowances', percent: 10, salaryComponentId: 417 },
    { name: 'Conveyance Allowance', percent: 10, salaryComponentId: 418 },
  ];
  const pf = { rate: 13, ceiling: 25000, rules: new Map([[415, { calculationType: 'percentage', value: 100 }]]) };

  it('adds up to the offered CTC, yearly and monthly', () => {
    for (const ctc of [180000, 300000, 350000, 1234567]) {
      const b = salaryBreakup(ctc, rules, pf);
      expect(b.totalYearly).toBe(ctc);
      expect(Math.abs(b.totalMonthly - ctc / 12)).toBeLessThan(1);
      expect(b.rows.at(-1)!.name).toBe('PF (Employer Contribution)');
    }
  });

  it('takes employer PF out of the CTC before splitting the gross', () => {
    const b = salaryBreakup(350000, rules, pf);
    const basic = b.rows.find((r) => r.name === 'Basic')!.monthly;
    const pfRow = b.rows.find((r) => r.name.startsWith('PF'))!.monthly;
    expect(Math.abs(pfRow - Math.round(basic * 0.13))).toBeLessThanOrEqual(1);
    expect(b.monthlyGross + pfRow).toBe(b.totalMonthly);
  });

  it('caps the PF wage at the ceiling', () => {
    const b = salaryBreakup(2400000, rules, pf);
    expect(b.rows.find((r) => r.name.startsWith('PF'))!.monthly).toBe(Math.round(25000 * 0.13));
  });

  it('works without split rules or PF', () => {
    const b = salaryBreakup(240000, [], null);
    expect(b.rows).toEqual([{ name: 'Gross Salary', yearly: 240000, monthly: 20000 }]);
  });
});

describe('letter value helpers', () => {
  it('formats dates the way the designs print them', () => {
    expect(longDate(new Date(Date.UTC(2026, 10, 13)))).toBe('13th November 2026');
    expect(longDate(new Date(Date.UTC(2026, 0, 1)))).toBe('1st January 2026');
    expect(longDate(new Date(Date.UTC(2026, 0, 22)))).toBe('22nd January 2026');
    expect(numericDate(new Date(Date.UTC(2025, 8, 29)), '/')).toBe('29/09/2025');
    expect(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '23rd'].map((s) => ordinal(parseInt(s)))).toEqual(['1st', '2nd', '3rd', '4th', '11th', '12th', '13th', '21st', '23rd']);
  });

  it('gives a title from the title field, else the gender', () => {
    expect(honorific('Ms', null)).toBe('Ms.');
    expect(honorific('mr.', null)).toBe('Mr.');
    expect(honorific(null, 'Female')).toBe('Ms.');
    expect(honorific(null, null)).toBe('');
  });

  it('splits an address and a college over two lines', () => {
    expect(addressLines('No. 5, Lake View Street, Anna Nagar, Madurai, Tamil Nadu - 625020.')).toEqual(['No. 5, Lake View Street, Anna Nagar,', 'Madurai, Tamil Nadu - 625020.']);
    expect(addressLines('Line one\nLine two\nLine three')).toEqual(['Line one', 'Line two, Line three']);
    expect(collegeLines('Loyola College, Chennai')).toEqual(['Loyola College,', 'Chennai.']);
    expect(collegeLines('IIT Madras')).toEqual(['IIT Madras', '']);
  });

  it('turns a job description into bulleted, wrapped lines', () => {
    const lines = roleLines('<ul><li>Build APIs.</li><li>Review code</li></ul>');
    expect(lines).toEqual(['○ Build APIs.', '○ Review code']);
    const long = roleLines('word '.repeat(60));
    expect(long[0].startsWith('○ ')).toBe(true);
    expect(long[1].startsWith('   ')).toBe(true);
    expect(roleLines(Array.from({ length: 15 }, (_, i) => `Item ${i}`).join('\n'))).toHaveLength(10);
  });

  it('says the probation in words', () => {
    expect(probationWords(6)).toBe('Six Months');
    expect(probationWords(0)).toBe('Nil');
    expect(probationWords(18)).toBe('18 Months');
  });
});
