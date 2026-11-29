/**
 * HR letters from a company's uploaded template (Admin > Document Templates).
 * When the active upload for a letter type has fields — {{placeholders}},
 * marked sample text or a marked logo — the letter is that PDF with the
 * values printed in: prefilled from HRMS, edited by HR / admin in the letter
 * screen, previewed live, then issued. Without such an upload the built-in
 * letter layout is used, as before.
 */

import { prisma } from '@/lib/prisma';
import { readStoredFile } from '@/lib/file-storage';
import { loadCompanyProfile } from '@/lib/company-profile';
import { brandTextValues } from '@/lib/doc-templates/branding';
import { resolveDocumentTemplate } from '@/lib/document-templates';
import { fillTemplatePdf, logoTypeOf, placeholdersIn, scanTemplate, type LogoInput, type TemplateScan } from '@/lib/document-placeholders';
import {
  FIXED_SOURCE,
  LOGO_SOURCE,
  MANUAL_SOURCE,
  autoSourceFor,
  parseTemplateFields,
  manualFallbackValue,
  placeholderKey,
  type TemplateField,
  type TemplateFields,
} from '@/lib/document-placeholder-sources';
import type { LetterFields } from './generate-letter';
import { sukiPresetFields } from './suki-letter-presets';

export const formatLetterDate = (d: Date) => d.toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric' });

/**
 * First-time field list of an upload: its {{placeholders}}, auto-mapped, plus
 * the logo when an image sits in the top quarter of page 1.
 */
export async function detectTemplateFields(bytes: Uint8Array, docType?: string): Promise<TemplateFields> {
  const scan = await scanTemplate(bytes);
  // A SUKI design with sample data printed in: its own field map, no marking by hand.
  const preset = sukiPresetFields(scan);
  if (preset) return { v: 1, fields: preset.fields };
  // The F&F statement uses the payslip's ghost-row convention for its own tables.
  const tableSource: Record<string, string> = docType === 'FNF_STATEMENT' ? { 'payslip.earnings': 'fnf.earnings', 'payslip.deductions': 'fnf.deductions' } : {};
  const tables = detectTableFields(scan).map((t) => ({ ...t, field: { ...t.field, source: tableSource[t.field.source] ?? t.field.source } }));
  const cellKeys = new Set(tables.flatMap((t) => t.cellKeys));
  const fields: TemplateField[] = placeholdersIn(scan).map((p) =>
    cellKeys.has(p.key)
      ? // A ghost-row cell ({{earn_N_name}} …): blanked at fill time; the table field below draws the real rows over it.
        { key: p.key, label: p.label, source: FIXED_SOURCE, fixed: '', editable: false, hidden: true }
      : { key: p.key, label: p.label, source: autoSourceFor(p.label, docType), editable: true }
  );
  fields.push(...tables.map((t) => t.field));
  const top = scan.pages[0]?.height ?? 0;
  const logo = scan.images
    .filter((i) => i.page === 0 && i.y > top * 0.72)
    .sort((a, b) => b.w * b.h - a.w * a.h)[0];
  if (logo && !fields.some((f) => f.source === LOGO_SOURCE)) {
    fields.unshift({ key: 'company_logo_image', label: 'Company logo', source: LOGO_SOURCE, editable: true, imageId: logo.id });
  }
  return { v: 1, fields };
}

/**
 * Salary-table rows written as placeholder cells — the reference payslip's
 * convention: each ghost row holds {{earn_N_name}} {{earn_N_fixed}}
 * {{earn_N_pay}} (earnings) and {{ded_N_name}} {{ded_N_amt}} (deductions),
 * N being "N" or a row number. Each cell is its own text line in the scan
 * (columns split at gaps), so the rows become the table's slots: the filler
 * prints one salary component per slot and continues past the design's rows
 * when the employee has more components.
 */
// CTC Break-Up rows follow the same convention: {{ctc_N_name}} {{ctc_N_month}} {{ctc_N_year}}.
const TABLE_CELL_RE = /^\{\{\s*(earn|earning|earnings|ded|deduction|deductions|ctc)[_\s-]*(?:n|\d+)[_\s-]*(name|label|fixed|actual|pay|paid|earned|amount|amt|month|monthly|pm|year|yearly|annual|pa)\s*\}\}$/i;
const TABLES: { group: 'earn' | 'ded' | 'ctc'; key: string; label: string; source: string; cols: Record<string, number>; aligns: ('left' | 'right')[] }[] = [
  { group: 'earn', key: 'earnings_table', label: 'Earnings table (rows)', source: 'payslip.earnings', cols: { name: 0, label: 0, fixed: 1, actual: 1, pay: 2, paid: 2, earned: 2, amount: 2, amt: 2 }, aligns: ['left', 'right', 'right'] },
  { group: 'ded', key: 'deductions_table', label: 'Deductions table (rows)', source: 'payslip.deductions', cols: { name: 0, label: 0, amount: 1, amt: 1, pay: 1, paid: 1, earned: 1, fixed: 1, actual: 1 }, aligns: ['left', 'right'] },
  { group: 'ctc', key: 'ctc_breakup_table', label: 'CTC break-up table (rows)', source: 'salary.breakup', cols: { name: 0, label: 0, month: 1, monthly: 1, pm: 1, year: 2, yearly: 2, annual: 2, pa: 2 }, aligns: ['left', 'right', 'right'] },
];
const tableGroupOf = (word: string): 'earn' | 'ded' | 'ctc' => {
  const w = word.toLowerCase();
  return w.startsWith('earn') ? 'earn' : w === 'ctc' ? 'ctc' : 'ded';
};

/**
 * Performance Incentive Register rows, same ghost-row idea: one design row of
 * {{inc_N_<column>}} cells — column by name (code, name, net …) or by number
 * 1–22 in the built-in register's order (performanceIncentivePdf.ts COLS).
 */
const INCENTIVE_CELL_RE = /^\{\{\s*(?:inc|incentive)[_\s-]*(?:n|\d+)[_\s-]+(\w+?)\s*\}\}$/i;
const INCENTIVE_COL_NAMES: string[][] = [
  ['sno', 'slno', 'sl'], ['code', 'empid', 'empcode', 'id'], ['name', 'empname', 'employee'], ['month', 'monthyr', 'monthyear'],
  ['department', 'dept'], ['designation', 'desig'], ['doj', 'joindate', 'dateofjoining'], ['category', 'cat'],
  ['ctc', 'fi', 'incfi', 'pmsincfi'], ['caldays', 'days', 'calendardays'], ['lop', 'lopdays'], ['paydays', 'paiddays', 'present'],
  ['earning', 'incearning', 'pmsincearning'], ['percent', 'pct', 'pmspercent'], ['incent', 'incentive', 'pmsincent'],
  ['esi', 'empesi', 'esiemployee'], ['employer', 'employeresi', 'esiemployer'], ['net', 'final', 'pmsnet', 'amount'],
  ['account', 'accountno', 'bankaccount', 'acno'], ['ifsc', 'bankifsc'], ['bank', 'bankname'], ['remarks', 'remark'],
];
const INCENTIVE_COLS: Record<string, number> = Object.fromEntries([
  ...INCENTIVE_COL_NAMES.flatMap((names, i) => names.map((n) => [n, i] as const)),
  ...INCENTIVE_COL_NAMES.map((_, i) => [String(i + 1), i] as const),
]);
const INCENTIVE_ALIGNS: ('left' | 'right')[] = INCENTIVE_COL_NAMES.map((_, i) => (i >= 8 && i <= 17 ? 'right' : 'left'));

export function detectTableFields(scan: TemplateScan): { field: TemplateField; cellKeys: string[] }[] {
  const out: { field: TemplateField; cellKeys: string[] }[] = [];
  const incentive = detectIncentiveTable(scan);
  if (incentive) out.push(incentive);
  for (const t of TABLES) {
    // (page, baseline) → cells by column
    const rows = new Map<string, { page: number; y: number; cells: (string | undefined)[] }>();
    const cellKeys = new Set<string>();
    for (const line of scan.lines) {
      const m = line.text.trim().match(TABLE_CELL_RE);
      if (!m) continue;
      const group = tableGroupOf(m[1]);
      if (group !== t.group) continue;
      const col = t.cols[m[2].toLowerCase()];
      if (col === undefined) continue;
      cellKeys.add(placeholderKey(line.text.trim().replace(/^\{\{\s*|\s*\}\}$/g, '')));
      // Same baseline = same row (cells of one row are split into separate columns).
      let row = [...rows.values()].find((r) => r.page === line.page && Math.abs(r.y - line.y) < Math.max(2, line.size * 0.5));
      if (!row) {
        row = { page: line.page, y: line.y, cells: [] };
        rows.set(`${line.page}:${line.y}`, row);
      }
      if (!row.cells[col]) row.cells[col] = line.id;
    }
    const slots = [...rows.values()]
      .sort((a, b) => a.page - b.page || b.y - a.y)
      .map((r) => Array.from({ length: t.aligns.length }, (_, c) => r.cells[c] ?? ''))
      .filter((r) => r.filter(Boolean).length >= 2);
    if (!slots.length) continue;
    out.push({
      field: { key: t.key, label: t.label, source: t.source, editable: false, table: { rows: slots, aligns: t.aligns } },
      cellKeys: [...cellKeys],
    });
  }
  return out;
}

function detectIncentiveTable(scan: TemplateScan): { field: TemplateField; cellKeys: string[] } | null {
  const rows: { page: number; y: number; cells: (string | undefined)[] }[] = [];
  const cellKeys = new Set<string>();
  for (const line of scan.lines) {
    const m = line.text.trim().match(INCENTIVE_CELL_RE);
    if (!m) continue;
    const col = INCENTIVE_COLS[m[1].toLowerCase().replace(/_/g, '')];
    if (col === undefined) continue;
    cellKeys.add(placeholderKey(line.text.trim().replace(/^\{\{\s*|\s*\}\}$/g, '')));
    let row = rows.find((r) => r.page === line.page && Math.abs(r.y - line.y) < Math.max(2, line.size * 0.5));
    if (!row) {
      row = { page: line.page, y: line.y, cells: [] };
      rows.push(row);
    }
    if (!row.cells[col]) row.cells[col] = line.id;
  }
  const slots = rows
    .sort((a, b) => a.page - b.page || b.y - a.y)
    .map((r) => Array.from({ length: INCENTIVE_COL_NAMES.length }, (_, c) => r.cells[c] ?? ''))
    .filter((r) => r.filter(Boolean).length >= 2);
  if (!slots.length) return null;
  return {
    field: { key: 'incentive_table', label: 'Incentive table (rows)', source: 'incentive.rows', editable: false, table: { rows: slots, aligns: INCENTIVE_ALIGNS } },
    cellKeys: [...cellKeys],
  };
}

/** Field list of an upload; detected and stored on the row the first time. */
export async function templateFieldsOf(row: { id: number; filePath: string; fieldsJson: string | null; docType?: string }): Promise<TemplateFields> {
  const saved = parseTemplateFields(row.fieldsJson);
  // An empty saved list is re-detected: it is what an upload whose file was
  // missing at first read used to get stored, which then hid the template for good.
  if (saved && saved.fields.length) return saved;
  let fields: TemplateFields;
  try {
    fields = await detectTemplateFields(new Uint8Array(await readStoredFile(row.filePath)), row.docType);
  } catch (err) {
    // Unreadable file — built-in layout for now, but nothing is stored, so the
    // fields are detected once the file is back (logged: a silent empty map looks like "the template isn't read").
    console.error(`[document-template] could not read the fields of template #${row.id} (${row.filePath})`, err);
    return saved ?? { v: 1, fields: [] };
  }
  if (fields.fields.length || !saved) {
    await prisma.documentTemplateFile.update({ where: { id: row.id }, data: { fieldsJson: JSON.stringify(fields) } }).catch(() => {});
  }
  return fields;
}

/** The active fillable template for a letter type, or null → built-in layout. */
export async function activePlaceholderTemplate(companyId: number, letterType: string) {
  const row = await resolveDocumentTemplate(companyId, letterType);
  if (!row) return null;
  const fields = await templateFieldsOf(row);
  if (!fields.fields.length) return null;
  return { row, fields: fields.fields };
}

/**
 * The logo printed where an uploaded template marks one: the Document
 * Branding logo (Masters → Communication → Document Templates → Branding),
 * else the company logo. Null when neither is uploaded.
 */
export async function loadCompanyLogo(companyId: number): Promise<LogoInput | null> {
  const [b, c] = await Promise.all([
    prisma.documentBranding.findUnique({ where: { companyId }, select: { logoFilePath: true, showLogo: true } }).catch(() => null),
    prisma.company.findUnique({ where: { id: companyId }, select: { logoFilePath: true } }),
  ]);
  if (b && !b.showLogo) return null;
  const filePath = b?.logoFilePath || c?.logoFilePath;
  if (!filePath) return null;
  try {
    const bytes = new Uint8Array(await readStoredFile(filePath));
    const type = logoTypeOf(bytes);
    return type ? { bytes, type } : null;
  } catch {
    return null;
  }
}

/** A `data:image/png;base64,…` logo chosen for one download. */
export function logoFromDataUrl(dataUrl: string | null | undefined): LogoInput | null {
  const m = dataUrl?.match(/^data:image\/(png|jpe?g);base64,(.+)$/);
  if (!m) return null;
  const bytes = new Uint8Array(Buffer.from(m[2], 'base64'));
  const type = logoTypeOf(bytes);
  return type ? { bytes, type } : null;
}

/**
 * Every source value HRMS knows for this letter, by source code (company.*,
 * person.*, letter.*, offer.*, salary.* …). Shared by uploaded {{placeholder}}
 * PDFs (prefillValues) and the editable Document Templates renderer.
 */
export async function letterSourceValues(
  companyId: number,
  letter: LetterFields,
  opts: { referenceNo?: string; body?: string } = {}
): Promise<Record<string, string>> {
  const profile = await loadCompanyProfile(companyId);
  const d = (v?: Date) => (v ? formatLetterDate(v) : '');
  const bySource: Record<string, string> = {
    'company.name': profile?.name ?? letter.companyName ?? '',
    'company.address': profile?.address ?? '',
    'company.phone': profile?.phone ?? '',
    'company.email': profile?.email ?? '',
    ...(await brandTextValues(companyId)),
    'person.name': letter.personName ?? '',
    'person.code': letter.employeeCode ?? '',
    'person.designation': letter.designation ?? '',
    'person.department': letter.department ?? '',
    'person.joinDate': d(letter.joinDate),
    'person.joinMonth': letter.joinDate ? letter.joinDate.toLocaleDateString('en-IN', { month: 'long', timeZone: 'UTC' }) : '',
    'person.joinYear': letter.joinDate ? String(letter.joinDate.getUTCFullYear()) : '',
    'letter.ref': opts.referenceNo ?? '',
    'letter.date': formatLetterDate(new Date()),
    'letter.effectiveDate': d(letter.effectiveDate),
    'letter.ctc': letter.ctcText ?? '',
    'letter.previousCtc': letter.previousCtcText ?? '',
    'letter.incrementPercent': letter.incrementPercentText ?? '',
    'letter.lastWorkingDay': d(letter.lastWorkingDay),
    'letter.purpose': letter.purpose ?? '',
    'letter.misconduct': letter.misconduct ?? '',
    'letter.absencePeriod': letter.absencePeriod ?? '',
    'letter.explanationDeadline': d(letter.explanationDeadline),
    'letter.previousDesignation': letter.previousDesignation ?? '',
    'letter.previousDepartment': letter.previousDepartment ?? '',
    'letter.transferLocation': letter.transferLocation ?? '',
    'letter.internshipPeriod': letter.internshipPeriod ?? '',
    'letter.employmentType': letter.employmentType ?? '',
    'letter.probation': letter.probationMonths == null ? '' : letter.probationMonths === 0 ? 'No probation' : `${letter.probationMonths} month${letter.probationMonths === 1 ? '' : 's'}`,
    'letter.reportingManager': letter.reportingManager ?? '',
    'letter.workLocation': letter.workLocation ?? '',
    'letter.validUntil': d(letter.offerValidUntil),
    'letter.body': opts.body ?? '',
    ...letter.sourceValues,
  };
  // {{Father Name}} auto-maps to the payslip's source (same alias); in a letter it is the person's father.
  bySource['payslip.father'] ||= bySource['person.fatherName'] ?? '';
  // Monthly CTC: the offer's breakdown total for a candidate, the salary master's for an employee.
  bySource['salary.monthlyCtc'] ||= bySource['offer.monthlyCtc'] ?? '';
  // Annual CTC: what was typed on the letter / the offer's CTC, else the salary master's.
  bySource['letter.ctc'] ||= bySource['offer.annualCtc'] || bySource['salary.annualCtc'] || '';
  return bySource;
}

/** Prefill value for each field, from HRMS data (fixed text as set by the admin). */
export async function prefillValues(
  companyId: number,
  fields: TemplateField[],
  letter: LetterFields,
  opts: { referenceNo?: string; body?: string } = {}
): Promise<Record<string, string>> {
  const bySource = await letterSourceValues(companyId, letter, opts);
  const out: Record<string, string> = {};
  for (const f of fields) {
    if (f.source === LOGO_SOURCE) continue;
    if (f.source === FIXED_SOURCE) out[f.key] = f.fixed ?? '';
    // Still editable on the letter screen — this only prefills what HRMS already knows.
    else if (f.source === MANUAL_SOURCE) out[f.key] = manualFallbackValue(f, bySource) ?? '';
    // A source with no value falls back to the field's own text, if the design gave one.
    else out[f.key] = bySource[f.source] || f.fixed || '';
  }
  return out;
}

/**
 * The letter PDF from the template. `edited` are the values from the letter
 * screen; locked fields always take the prefilled value, and the reference
 * number is the one allocated at issue (a preview shows a stand-in).
 */
export async function renderPlaceholderLetter(input: {
  templateFilePath: string;
  fields: TemplateField[];
  prefill: Record<string, string>;
  edited: Record<string, string>;
  logo: LogoInput | null;
  referenceNo?: string;
}): Promise<{ pdf: Uint8Array; values: Record<string, string> }> {
  const values: Record<string, string> = {};
  for (const f of input.fields) {
    if (f.source === LOGO_SOURCE) continue;
    if (f.source === 'letter.ref') {
      values[f.key] = input.referenceNo ?? 'Assigned on download';
      continue;
    }
    const edited = input.edited[f.key];
    values[f.key] = f.editable && typeof edited === 'string' ? edited : input.prefill[f.key] ?? edited ?? '';
  }
  const bytes = new Uint8Array(await readStoredFile(input.templateFilePath));
  const pdf = await fillTemplatePdf(bytes, input.fields, values, input.logo);
  return { pdf, values };
}
