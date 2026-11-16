/**
 * Field maps for the SUKI letter designs (sample-templates/recruitment-letters/suki-designs/).
 *
 * Those designs were made with sample data printed in ("Mr. Dhayanidhi S/O
 * Shankar", "Engineer - Quality", …) rather than {{placeholders}}. When one of
 * them is uploaded under Admin > Document Templates, its sample text is
 * recognised here and mapped to the right source, so it fills like a
 * placeholder template on any server — no marking by hand.
 *
 * A design is recognised by its title together with its sample person, and
 * every field is tied to the line(s) it sits on, so the same words elsewhere
 * on the page are never touched.
 */

import type { TemplateScan, TextLine } from '@/lib/document-placeholders';
import { FIXED_SOURCE, type TemplateField } from '@/lib/document-placeholder-sources';

const CIN = 'U72400TN2010PTC078545';
const WEBSITE = 'www.sukisoft.com';

type LinePick = (l: TextLine) => boolean;
const starts = (prefix: string, page?: number): LinePick => (l) => l.text.startsWith(prefix) && (page == null || l.page === page);
const equals = (text: string, page?: number): LinePick => (l) => l.text === text && (page == null || l.page === page);
const contains = (text: string, page?: number): LinePick => (l) => l.text.includes(text) && (page == null || l.page === page);

class Builder {
  readonly fields: TemplateField[] = [];
  constructor(private readonly scan: TemplateScan) {}

  ids(pick: LinePick): string[] {
    return this.scan.lines.filter(pick).map((l) => l.id);
  }

  /** Sample text → source, only on the lines `on` picks. Skipped when the text is not on such a line. */
  text(key: string, label: string, source: string, match: string, on: LinePick, extra: Partial<TemplateField> = {}) {
    const lineIds = this.ids((l) => on(l) && l.text.includes(match));
    if (!lineIds.length) return;
    this.fields.push({ key, label, source, editable: true, match, lineIds, ...extra });
  }

  /** A whole line (or its rest from character `from`) → source; the sample text is read from the scan, not written in code. */
  whole(key: string, label: string, source: string, line: TextLine, extra: Partial<TemplateField> & { from?: number } = {}) {
    const { from = 0, ...rest } = extra;
    const match = line.text.slice(from).trim();
    if (match) this.fields.push({ key, label, source, editable: true, match, lineIds: [line.id], ...rest });
  }

  /** The design's {{placeholders}} (company name, registered office, CIN, website). */
  companyPlaceholders() {
    const has = (p: string) => this.scan.lines.some((l) => l.text.includes(`{{${p}}}`));
    if (has('companyName')) this.fields.push({ key: 'company_name', label: 'companyName', source: 'company.name', editable: true });
    if (has('registeredOfficeAddress')) this.fields.push({ key: 'registered_office_address', label: 'registeredOfficeAddress', source: 'company.address', editable: true });
    // The company's CIN / website from Document Branding; the design's own text when none is set.
    if (has('companyCIN')) this.fields.push({ key: 'company_cin', label: 'companyCIN', source: 'company.cin', fixed: CIN, editable: true });
    if (has('companyWebsite')) this.fields.push({ key: 'company_website', label: 'companyWebsite', source: 'company.website', fixed: WEBSITE, editable: true });
  }

  /** "Page 1 of 1" printed on every page of a multi-page design → "Page n of N". */
  pageNumbers(sample: string) {
    const pages = this.scan.pages.length;
    this.scan.lines
      .filter((l) => l.text === sample)
      .forEach((l) => {
        this.fields.push({ key: `page_no_${l.page + 1}`, label: `Page number (page ${l.page + 1})`, source: FIXED_SOURCE, fixed: `Page ${l.page + 1} of ${pages}`, editable: false, hidden: true, match: sample, lineIds: [l.id] });
      });
  }
}

const has = (scan: TemplateScan, pick: LinePick) => scan.lines.some(pick);

function offerLetter(scan: TemplateScan): TemplateField[] {
  const b = new Builder(scan);
  b.companyPlaceholders();
  b.text('reference_no', 'Reference no', 'letter.ref', 'HRM/OFL/2026/0001', starts('Ref:', 0));
  b.text('letter_date', 'Letter date', 'letter.date', '30 September 2026', starts('Date:', 0));
  b.text('candidate_name', 'Candidate name (with title)', 'person.titledName', 'Mr. Dhayanidhi S/O Shankar', starts('Mr. Dhayanidhi', 0));
  // The sample address and the sample ID numbers are found by position, so they are never written here.
  const page0 = scan.lines.filter((l) => l.page === 0).sort((a, c) => c.y - a.y);
  const nameAt = page0.findIndex(starts('Mr. Dhayanidhi', 0));
  if (nameAt >= 0) {
    const [addr1, addr2] = page0.slice(nameAt + 1, nameAt + 3);
    if (addr1 && !addr1.text.startsWith('Dear')) b.whole('address_line_1', 'Address line 1', 'person.addressLine1', addr1);
    if (addr2 && !addr2.text.startsWith('Dear')) b.whole('address_line_2', 'Address line 2', 'person.addressLine2', addr2);
  }
  const dear = page0.find(starts('Dear Mr. DHAYANIDHI', 0));
  if (dear) b.whole('candidate_name_caps', 'Candidate name (capitals)', 'person.titledNameUpper', dear, { from: 'Dear '.length, bold: true });
  b.text('designation', 'Designation', 'person.designation', 'Programmer Analyst Trainee', contains('Programmer Analyst Trainee', 0));
  b.text('work_location', 'Location', 'letter.workLocation', 'Hosur', starts('• Location:', 0));
  b.text('employment_type', 'Employment type', 'letter.employmentType', 'Full-Time', starts('• Employment Type:', 0));
  // The joining date sits across a line break ("… end of 20th May" / "2026"): the
  // sentence is moved to the short second line so neither line has to shrink.
  b.text('join_sentence_old', 'Joining sentence (moved)', FIXED_SOURCE, 'You are requested to join us on or before end of 20th May', contains('join us on or before end of 20th May', 0), { fixed: '', editable: false, hidden: true });
  b.text('join_sentence', 'Joining date sentence', 'offer.joinBySentence', '2026', equals('2026', 0));

  // Annexure 1 — the salary table: the seven sample rows are the slots.
  const rowLines = scan.lines.filter((l) => l.page === 1 && l.glyphs[0].x < 60 && l.y < 770 && l.y > 590);
  const cellAt = (row: TextLine, minX: number, maxX: number) =>
    scan.lines.find((l) => l.page === 1 && Math.abs(l.y - row.y) < 2 && l.glyphs[0].x >= minX && l.glyphs[0].x < maxX)?.id ?? '';
  const header = scan.lines.find(equals('Particulars', 1));
  if (rowLines.length && header) {
    b.fields.push({
      key: 'salary_table',
      label: 'Salary breakup (Gross Split Rules + employer PF)',
      source: 'offer.salaryTable',
      editable: false,
      table: {
        rows: rowLines.map((r) => [r.id, cellAt(r, 450, 640), cellAt(r, 640, 794)]),
        header: [header.id, cellAt(header, 450, 640), cellAt(header, 640, 794)],
        aligns: ['left', 'right', 'right'],
      },
    });
  }
  b.text('total_monthly', 'Total CTC (monthly)', 'offer.monthlyCtc', '15,000', equals('15,000', 1), { align: 'right', editable: false });
  b.text('total_yearly', 'Total CTC (yearly)', 'offer.annualCtc', '1,80,000', equals('1,80,000', 1), { align: 'right', editable: false });
  b.text('roles_title', 'Roles heading', 'offer.rolesTitle', 'Software Developer– Roles & Responsibilities', equals('Software Developer– Roles & Responsibilities', 1));
  scan.lines
    .filter((l) => l.page === 1 && l.text.startsWith('○ ') && l.y > 290 && l.y < 480)
    .sort((a, c) => c.y - a.y)
    .slice(0, 10)
    .forEach((l, i) => b.fields.push({ key: `role_${i + 1}`, label: `Roles & responsibilities line ${i + 1}`, source: `offer.role${i + 1}`, editable: true, match: l.text, lineIds: [l.id], bold: false }));
  return b.fields;
}

function appointmentOrder(scan: TemplateScan): TemplateField[] {
  const b = new Builder(scan);
  b.companyPlaceholders();
  b.text('reference_no', 'Reference no', 'letter.ref', 'KAPLHR/Appt/2026/0001', starts('Ref:'));
  b.text('letter_date', 'Letter date', 'letter.date', '30 September 2026', starts('Date:'));
  b.text('candidate_name', 'Candidate name (with title)', 'person.titledName', 'Mr. Prasath R', starts('Dear Mr. Prasath R', 0), { bold: true });
  b.text('designation', 'Designation', 'person.designation', 'Engineer - Quality', starts('Engineer - Quality with effect from', 0));
  b.text('effective_date', 'With effect from', 'person.joinDateNumeric', '29/09/2025', contains('with effect from 29/09/2025', 0));
  b.text('monthly_gross', 'Monthly gross salary', 'offer.monthlyGrossPlain', '25610', contains('Rs 25610/-', 0));
  b.text('annual_ctc', 'Annual CTC', 'offer.annualCtcPlain', '362888', contains('Rs 362888/-', 0));
  b.text('reporting_to', 'Reporting to', 'offer.reportingToText', 'to.', equals('2. You will be reporting to.', 0));
  b.text('probation', 'Probation period', 'offer.probationWords', 'Six Months', contains('probation will be Six Months', 0));
  b.pageNumbers('Page 1 of 1');
  return b.fields;
}

function internshipAcceptance(scan: TemplateScan): TemplateField[] {
  const b = new Builder(scan);
  b.companyPlaceholders();
  b.text('reference_no', 'Reference no', 'letter.ref', 'KAPLHR/IntA/2026/0001', starts('Ref:', 0));
  b.text('letter_date', 'Letter date', 'letter.date', '30 September 2026', starts('Date:', 0));
  b.text('intern_name', 'Intern name (with title)', 'person.titledName', 'Ms. Bala Thiripurasundari .S', starts('Ms. Bala Thiripurasundari', 0));
  b.text('college_line_1', 'College', 'intern.collegeLine1', 'M.A.M. College of Engineering', equals('M.A.M. College of Engineering', 0));
  b.text('college_line_2', 'College place', 'intern.collegeLine2', 'Trichy-621105.', equals('Trichy-621105.', 0));
  b.text('first_name', 'Intern name (greeting)', 'person.name', 'Bala Thiripurasundari', starts('Dear Bala', 0));
  b.text('department', 'Department', 'person.department', 'Finance', contains('Finance department', 0));
  b.text('start_date', 'Internship start', 'intern.startLong', '10th January 2026', contains('effective from 10th January 2026', 0));
  b.text('end_date', 'Internship end', 'intern.endLong', '10th April 2026', contains('to 10th April 2026', 0));
  b.pageNumbers('Page 1 of 1');
  return b.fields;
}

function internshipCompletion(scan: TemplateScan): TemplateField[] {
  const b = new Builder(scan);
  b.companyPlaceholders();
  b.text('reference_no', 'Reference no', 'letter.ref', 'KAPLHR/IntC/2026/0001', starts('Ref:', 0));
  b.text('letter_date', 'Letter date', 'letter.date', '30 September 2026', starts('Date:', 0));
  const line1 = starts('This is to certify that Mr. DHINESH', 0);
  b.text('intern_name', 'Intern name (capitals)', 'person.titledNameUpper', 'Mr. DHINESH PALANII .V', line1);
  b.text('reg_no', 'Register number', 'intern.regNoText', ', Reg No. 23-UCO-460', line1);
  b.text('college', 'College', 'intern.college', 'Loyola College, Chennai', line1);
  b.text('course', 'Course', 'intern.course', 'B.Com (Commerce – III year)', starts('B.Com (Commerce', 0));
  const line3 = starts('10-12-2025 to Dt. 09-01-2026', 0);
  b.text('start_date', 'Internship start', 'intern.startNumeric', '10-12-2025', line3);
  b.text('end_date', 'Internship end', 'intern.endNumeric', '09-01-2026', line3);
  b.text('department', 'Department', 'person.department', 'Finance', line3);
  b.text('his_her', 'his / her', 'person.hisHer', 'his', line3);
  b.pageNumbers('Page 1 of 1');
  return b.fields;
}

const PRESETS: { name: string; test: (scan: TemplateScan) => boolean; build: (scan: TemplateScan) => TemplateField[] }[] = [
  { name: 'SUKI offer letter', test: (s) => has(s, equals('OFFER LETTER', 0)) && has(s, starts('Mr. Dhayanidhi S/O Shankar', 0)), build: offerLetter },
  { name: 'SUKI appointment order', test: (s) => has(s, equals('APPOINTMENT ORDER', 0)) && has(s, starts('Dear Mr. Prasath R', 0)), build: appointmentOrder },
  { name: 'SUKI internship acceptance', test: (s) => has(s, equals('INTERNSHIP ACCEPTANCE LETTER', 0)) && has(s, starts('Ms. Bala Thiripurasundari', 0)), build: internshipAcceptance },
  { name: 'SUKI internship completion', test: (s) => has(s, equals('INTERNSHIP COMPLETION CERTIFICATE', 0)) && has(s, contains('DHINESH PALANII', 0)), build: internshipCompletion },
];

/** The field map of a known SUKI design, or null for any other upload. */
export function sukiPresetFields(scan: TemplateScan): { name: string; fields: TemplateField[] } | null {
  const preset = PRESETS.find((p) => p.test(scan));
  return preset ? { name: preset.name, fields: preset.build(scan) } : null;
}
