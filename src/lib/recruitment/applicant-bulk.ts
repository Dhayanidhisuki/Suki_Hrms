/**
 * Column layout of the bulk applicant template, shared by the server (template,
 * validation) and the browser (reading the file, writing the error file).
 */

import * as XLSX from 'xlsx';

export const APPLICANT_COLUMNS = [
  { key: 'firstName', header: 'First Name *' },
  { key: 'lastName', header: 'Last Name *' },
  { key: 'mobile', header: 'Mobile *' },
  { key: 'email', header: 'Email *' },
  { key: 'experienceType', header: 'Fresher / Experienced *' },
  { key: 'title', header: 'Title' },
  { key: 'dateOfBirth', header: 'Date of Birth' },
  { key: 'aadhaar', header: 'Aadhaar' },
  { key: 'department', header: 'Department' },
  { key: 'designation', header: 'Designation' },
  { key: 'jobOpening', header: 'Job Opening' },
  { key: 'source', header: 'Source' },
  { key: 'experienceYears', header: 'Experience (Years)' },
  { key: 'previousCompany', header: 'Previous Company' },
  { key: 'comments', header: 'Reference / Comments' },
] as const;

export type ApplicantColumnKey = (typeof APPLICANT_COLUMNS)[number]['key'];

/** One sheet row as text, keyed by column header. `__row` is its row number in the file. */
export type RawApplicantRow = Record<string, unknown> & { __row?: number };

const clean = (h: string) => h.replace(/\*/g, '').trim().toLowerCase();
const HEADER_TO_KEY = new Map<string, ApplicantColumnKey>(APPLICANT_COLUMNS.map((c) => [clean(c.header), c.key]));

/** Turns a row keyed by header (with or without the *) into one keyed by field, all trimmed text. */
export function normaliseHeaderRow(row: RawApplicantRow): Record<ApplicantColumnKey, string> {
  const out = Object.fromEntries(APPLICANT_COLUMNS.map((c) => [c.key, ''])) as Record<ApplicantColumnKey, string>;
  for (const [header, value] of Object.entries(row ?? {})) {
    const k = HEADER_TO_KEY.get(clean(header));
    if (k) out[k] = String(value ?? '').trim();
  }
  return out;
}

/** Marks the template's sample row, so it is ignored if left in the file. */
export const SAMPLE_ROW_NOTE = 'Sample row: delete it before uploading';

const pad = (n: number) => String(n).padStart(2, '0');

/**
 * The rows of an uploaded workbook as text. Numbers stay whole, so a 12-digit Aadhaar
 * is not turned into scientific notation, and a real Excel date of birth becomes yyyy-mm-dd.
 * Blank rows and the template's sample row are dropped. `__row` is the row number in the sheet, for error messages.
 */
export function readApplicantRows(buffer: ArrayBuffer): RawApplicantRow[] {
  // Dates are read as Excel's day number, not a JS Date, so the time zone cannot shift the day.
  const wb = XLSX.read(buffer, { type: 'array' });
  const name = wb.SheetNames.find((n) => n.toLowerCase() === 'applicants') ?? wb.SheetNames[0];
  const toText = (header: string, v: unknown) => {
    if (typeof v !== 'number') return v;
    if (clean(header) !== 'date of birth') return String(v);
    const d = XLSX.SSF.parse_date_code(v);
    return d ? `${d.y}-${pad(d.m)}-${pad(d.d)}` : String(v);
  };
  return XLSX.utils
    .sheet_to_json<Record<string, unknown>>(wb.Sheets[name], { raw: true, defval: '' })
    .map((row, i) => ({ ...Object.fromEntries(Object.entries(row).map(([k, v]) => [k, toText(k, v)])), __row: i + 2 }) as RawApplicantRow)
    .filter((r) => r['Reference / Comments'] !== SAMPLE_ROW_NOTE && Object.entries(r).some(([k, v]) => k !== '__row' && String(v ?? '').trim() !== ''));
}

/** yyyy-mm-dd from yyyy-mm-dd, dd-mm-yyyy or dd/mm/yyyy, or null when it is not a real date. */
export function parseDateText(text: string): string | null {
  const t = text.trim();
  const iso = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/.exec(t);
  const dmy = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/.exec(t);
  const parts = iso ? [iso[1], iso[2], iso[3]] : dmy ? [dmy[3], dmy[2], dmy[1]] : null;
  if (!parts) return null;
  const [y, m, d] = parts;
  const value = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value ? null : value;
}
