/**
 * Server side of editable document templates: which version is live, the data
 * the locked blocks print, and rendering a letter from a template for a person.
 */

import { prisma } from '@/lib/prisma';
import { applicableDocTypes, stageOfDoc } from '@/lib/recruitment/document-rules';
import { letterSourceValues, formatLetterDate } from '@/lib/letters/letter-template-fill';
import type { LetterFields } from '@/lib/letters/generate-letter';
import { formSettingsOf, parseContent, resolveSections, type DocContent, type LetterContent, type MatchContext } from './content';
import { renderLetterContent, type BlockData, type RenderResult } from './render';
import type { DocBrand } from './branding';
import { EMPTY_FORM_SETTINGS, formView, type FormSettings, type FormView } from './form-settings';

export type TemplateRow = { id: number; versionNo: number; title: string; content: DocContent };

/** The company's published template for a document type, or null → uploaded PDF / built-in. */
export async function publishedDocTemplate(companyId: number, docType: string): Promise<TemplateRow | null> {
  // A database without the DocumentTemplate table (migration not applied yet) → the upload / built-in layout.
  const row = await prisma.documentTemplate
    .findFirst({
      where: { companyId, docType, status: 'Published' },
      orderBy: { versionNo: 'desc' },
      select: { id: true, versionNo: true, title: true, contentJson: true },
    })
    .catch(() => null);
  if (!row) return null;
  const content = parseContent(row.contentJson);
  return content ? { id: row.id, versionNo: row.versionNo, title: row.title, content } : null;
}

/** The published letter template, only when it is a letter (forms are handled by their generators). */
export async function publishedLetterTemplate(companyId: number, docType: string): Promise<(TemplateRow & { content: LetterContent }) | null> {
  const t = await publishedDocTemplate(companyId, docType);
  return t && t.content.kind === 'LETTER' ? (t as TemplateRow & { content: LetterContent }) : null;
}

const SALARY_ROWS: [string, string][] = [
  ['Basic', 'basic'], ['HRA', 'hra'], ['Conveyance allowance', 'conveyance'], ['Special allowance', 'special'],
  ['Other allowance', 'other'], ['PF (employer contribution)', 'employerPf'], ['Health insurance', 'healthInsurance'], ['Term insurance', 'termInsurance'],
];

function extraRows(json: string | undefined): string[][] {
  try {
    const rows = JSON.parse(json || '[]') as unknown;
    return Array.isArray(rows) ? rows.filter(Array.isArray).map((r) => (r as unknown[]).map((c) => String(c ?? ''))) : [];
  } catch {
    return [];
  }
}

/**
 * The salary breakup rows: the offer's (candidate) or the salary master's
 * current revision (employee), with the CTC total as the last row.
 */
export function salaryRowsFrom(values: Record<string, string>): string[][] {
  try {
    const offer = JSON.parse(values['offer.salaryTable'] || '[]') as unknown;
    if (Array.isArray(offer) && offer.length) {
      const rows = (offer as unknown[]).filter(Array.isArray).map((r) => (r as unknown[]).map((c) => String(c ?? '')));
      if (values['offer.monthlyCtc'] || values['offer.annualCtc']) rows.push(['Total CTC', values['offer.monthlyCtc'] ?? '', values['offer.annualCtc'] ?? '']);
      return rows;
    }
  } catch {
    // not JSON — fall through to the employee's salary
  }
  const rows: string[][] = [];
  for (const [label, key] of SALARY_ROWS) {
    const m = values[`salary.${key}Monthly`];
    const y = values[`salary.${key}Yearly`];
    if (m && m !== '-') rows.push([label, m, y ?? '']);
    // Earnings no named row fits follow the allowances; other employer costs
    // (ESI, other CTC items, bonus) follow the insurance rows.
    if (key === 'other') rows.push(...extraRows(values['salary.extraEarningRows']));
    if (key === 'termInsurance') rows.push(...extraRows(values['salary.extraCostRows']));
  }
  if (rows.length && (values['salary.monthlyCtc'] || values['salary.annualCtc'])) {
    rows.push(['Total CTC', values['salary.monthlyCtc'] ?? '', values['salary.annualCtc'] ?? '']);
  }
  return rows;
}

/** Documents to bring on joining: the mandatory "Before Joining" documents from the Stage-wise master for this role. */
export async function joiningDocuments(match: { departmentId?: number | null; designationId?: number | null; employmentType?: string | null }): Promise<string[]> {
  try {
    const types = await applicableDocTypes({ departmentId: match.departmentId ?? null, designationId: match.designationId ?? null, experienceType: null }, match.employmentType ?? null);
    const joining = types.filter((t) => t.mandatory && stageOfDoc(t) === 'BEFORE_JOINING');
    return (joining.length ? joining : types.filter((t) => t.mandatory)).map((t) => t.documentName);
  } catch {
    return [];
  }
}

export function rolesFrom(values: Record<string, string>): string[] {
  return Array.from({ length: 10 }, (_, i) => (values[`offer.role${i + 1}`] ?? '').trim()).filter(Boolean);
}

/** The block data for a letter, from the HRMS values and the masters. */
export async function letterBlockData(content: LetterContent, letter: LetterFields, values: Record<string, string>): Promise<BlockData> {
  const bodies = content.sections.flatMap((s) => [s.body, ...s.variants.map((v) => v.body)]).join('\n');
  return {
    salaryRows: /\[\[SALARY_TABLE\]\]/.test(bodies) ? salaryRowsFrom(values) : [],
    documentList: /\[\[DOCUMENT_LIST\]\]/.test(bodies) ? await joiningDocuments(letter.match ?? {}) : [],
    roles: /\[\[ROLES\]\]/.test(bodies) ? rolesFrom(values) : [],
  };
}

/** Render a letter for a person from a template (issue or preview). */
export async function renderLetterFromTemplate(input: {
  companyId: number;
  docType: string;
  content: LetterContent;
  letter: LetterFields;
  referenceNo?: string;
  mode: 'issue' | 'preview';
  /** A draft branding for the preview; default: the company's saved branding. */
  brand?: DocBrand;
}): Promise<RenderResult & { values: Record<string, string> }> {
  const values = await letterSourceValues(input.companyId, input.letter, { referenceNo: input.referenceNo });
  const result = await renderLetterContent({
    content: input.content,
    docType: input.docType,
    brand: input.brand ?? input.companyId,
    values,
    match: input.letter.match ?? {},
    referenceNo: input.referenceNo,
    letterDate: formatLetterDate(new Date()),
    companyName: input.letter.companyName,
    data: await letterBlockData(input.content, input.letter, values),
    mode: input.mode,
    anchor: input.letter.effectiveDate ?? input.letter.joinDate ?? null,
  });
  return { ...result, values };
}

/** Sample person for previews when no real person is chosen. */
export const SAMPLE_LETTER: LetterFields = {
  companyName: '',
  personName: 'Arun Kumar',
  employeeCode: 'E042',
  designation: 'Senior Software Engineer',
  department: 'Product Engineering',
  joinDate: new Date(Date.UTC(2026, 11, 15)),
  effectiveDate: new Date(Date.UTC(2026, 11, 15)),
  lastWorkingDay: new Date(Date.UTC(2027, 2, 31)),
  ctcText: 'Rs. 9,60,000 per annum',
  previousCtcText: 'Rs. 8,40,000 per annum',
  incrementPercentText: '14.3%',
  purpose: 'a bank loan application',
  misconduct: 'unauthorised absence from duty',
  absencePeriod: '03 to 07 November 2026',
  explanationDeadline: new Date(Date.UTC(2026, 10, 21)),
  previousDesignation: 'Software Engineer',
  previousDepartment: 'Support',
  transferLocation: 'Hosur plant',
  internshipPeriod: '01 Dec 2026 – 28 Feb 2027',
  employmentType: 'Permanent',
  probationMonths: 6,
  reportingManager: 'Priya R',
  workLocation: 'Chennai',
  offerValidUntil: new Date(Date.UTC(2026, 10, 30)),
  sourceValues: {
    'person.titledName': 'Mr. Arun Kumar',
    'person.fatherName': 'Kumar S',
    'person.relationPrefix': 'S/O',
    'person.heShe': 'He', 'person.heSheLower': 'he', 'person.hisHer': 'his', 'person.himHer': 'him',
    'person.address': '12, Gandhi Street, Tambaram, Chennai - 600045',
    'person.addressLine1': '12, Gandhi Street', 'person.addressLine2': 'Tambaram, Chennai - 600045',
    'person.phone': '98400 00000', 'person.email': 'arun.kumar@example.com',
    'person.grade': 'E2', 'person.subDepartment': 'Platform', 'person.noticePeriod': '2 months (60 days)',
    'person.confirmationDate': '15 June 2027', 'person.completedYears': '3',
    'letter.probation': '6 months',
    'intern.college': 'Anna University', 'intern.course': 'B.E. Computer Science',
    'offer.salaryTable': JSON.stringify([
      ['Basic', 'Rs. 32,000', 'Rs. 3,84,000'], ['HRA', 'Rs. 16,000', 'Rs. 1,92,000'], ['Special allowance', 'Rs. 28,160', 'Rs. 3,37,920'], ['PF (employer contribution)', 'Rs. 3,840', 'Rs. 46,080'],
    ]),
    'offer.monthlyCtc': 'Rs. 80,000', 'offer.annualCtc': 'Rs. 9,60,000', 'salary.monthlyCtc': 'Rs. 80,000',
    // Monthly gross = monthly CTC less the employer PF in the table above.
    'offer.monthlyGrossPlain': '76160', 'salary.annualCtc': '9,60,000', 'salary.annualIncrease': '1,20,000',
    'person.city': 'Chennai', 'person.state': 'Tamil Nadu', 'person.postalCode': '600045',
    'intern.regNoText': ', Reg No. 2023CS0142', 'intern.startLong': '1st December 2026', 'intern.endLong': '28th February 2027',
    'offer.role1': 'Design and build features across the product.', 'offer.role2': 'Review code and mentor engineers.', 'offer.role3': 'Work with product and QA on releases.',
  },
};

/** One letter's own wording, edited on the letter screen (never saved to the template). */
export type LetterWording = { greeting?: string; sections: { id: string; body: string }[] };

/**
 * The template with each section's wording resolved for this person (the
 * matching variant, else the section body) and any one-off edits applied.
 * Variants are dropped: the result is exactly what prints for this letter.
 */
export function wordingFor(content: LetterContent, match: MatchContext, edits?: LetterWording | null): LetterContent {
  const byId = new Map((edits?.sections ?? []).map((s) => [s.id, s.body]));
  return {
    ...content,
    greeting: edits?.greeting ?? content.greeting,
    sections: resolveSections(content, match).map(({ section, body }) => ({
      ...section,
      body: byId.has(section.id) ? byId.get(section.id)!.slice(0, 20_000) : body,
      variants: [],
    })),
  };
}

/**
 * A form's published settings (title, labels, hidden rows, note, footer note),
 * or empty settings → the form's built-in layout unchanged.
 */
export async function formSettings(companyId: number | null | undefined, docType: string): Promise<FormSettings> {
  if (!companyId || companyId < 1) return EMPTY_FORM_SETTINGS;
  const t = await publishedDocTemplate(companyId, docType).catch(() => null);
  if (t?.content.kind !== 'FORM') return EMPTY_FORM_SETTINGS;
  return formSettingsOf(t.content);
}

/**
 * The view a form generator draws with: a draft passed in (the settings
 * screen's preview), else the company's published settings.
 */
export async function loadFormView(companyId: number | null | undefined, docType: string, draft?: FormSettings | null): Promise<FormView> {
  return formView(draft ?? (await formSettings(companyId, docType)));
}
