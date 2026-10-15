/**
 * Where each {{Placeholder}} in an uploaded template gets its value.
 *
 * Client-safe (no server imports): the admin's field-mapping panel and the
 * letter editor both read it. An admin types placeholders like
 * {{Employee Name}} (or {{employeeName}}) into the template before saving it
 * as PDF; on upload each one is matched to a source here by its label (case,
 * spacing and camelCase ignored), and anything unrecognised is typed in at
 * download time. A template designed with sample data instead can have that
 * sample text — or its logo image — marked as a field on the admin page.
 */

export type PlaceholderSource = {
  code: string;
  label: string;
  group: 'Company' | 'Person' | 'Letter' | 'Other';
  /** Normalised placeholder labels that map here automatically. */
  aliases: string[];
};

export const MANUAL_SOURCE = 'manual';
/** The same text on every document — set once on the admin page (CIN, website …). */
export const FIXED_SOURCE = 'fixed';
export const LOGO_SOURCE = 'company.logo';

export const PLACEHOLDER_SOURCES: PlaceholderSource[] = [
  { code: LOGO_SOURCE, label: 'Company logo', group: 'Company', aliases: ['company logo', 'logo'] },
  { code: 'company.name', label: 'Company name', group: 'Company', aliases: ['company name', 'company', 'organisation', 'organization', 'organisation name', 'organization name'] },
  { code: 'company.address', label: 'Company address', group: 'Company', aliases: ['company address', 'address', 'registered office address', 'registered office'] },
  { code: 'company.phone', label: 'Company phone', group: 'Company', aliases: ['company phone', 'phone', 'company contact'] },
  { code: 'company.email', label: 'Company email', group: 'Company', aliases: ['company email', 'email', 'hr email'] },

  { code: 'person.name', label: 'Employee / candidate name', group: 'Person', aliases: ['employee name', 'name', 'full name', 'candidate name', 'applicant name', 'person name'] },
  { code: 'person.code', label: 'Employee code', group: 'Person', aliases: ['employee code', 'emp code', 'employee id', 'emp id', 'employee no', 'emp no'] },
  { code: 'person.designation', label: 'Designation', group: 'Person', aliases: ['designation', 'position', 'role', 'job title'] },
  { code: 'person.department', label: 'Department', group: 'Person', aliases: ['department', 'dept'] },
  { code: 'person.joinDate', label: 'Date of joining', group: 'Person', aliases: ['date of joining', 'joining date', 'doj', 'join date', 'start date'] },

  { code: 'letter.ref', label: 'Reference no (set on download)', group: 'Letter', aliases: ['reference no', 'ref no', 'reference number', 'ref', 'reference', 'letter no'] },
  { code: 'letter.date', label: 'Letter date', group: 'Letter', aliases: ['date', 'letter date', 'issue date', 'today', 'issued date', 'current date'] },
  { code: 'letter.effectiveDate', label: 'Effective date', group: 'Letter', aliases: ['effective date', 'effective from', 'with effect from', 'wef'] },
  { code: 'letter.ctc', label: 'CTC / compensation', group: 'Letter', aliases: ['ctc', 'annual ctc', 'salary', 'compensation', 'revised ctc', 'revised compensation', 'gross', 'gross salary'] },
  { code: 'letter.previousCtc', label: 'Previous CTC', group: 'Letter', aliases: ['previous ctc', 'previous compensation', 'old ctc', 'current ctc'] },
  { code: 'letter.incrementPercent', label: 'Increment %', group: 'Letter', aliases: ['increment', 'increment percent', 'increment percentage', 'hike'] },
  { code: 'letter.lastWorkingDay', label: 'Last working day', group: 'Letter', aliases: ['last working day', 'relieving date', 'lwd', 'relieved on'] },
  { code: 'letter.purpose', label: 'Purpose', group: 'Letter', aliases: ['purpose'] },
  { code: 'letter.misconduct', label: 'Misconduct / charge', group: 'Letter', aliases: ['misconduct', 'charge', 'remarks', 'reason'] },
  { code: 'letter.absencePeriod', label: 'Period / particulars', group: 'Letter', aliases: ['absence period', 'period', 'particulars', 'dates'] },
  { code: 'letter.explanationDeadline', label: 'Explanation deadline', group: 'Letter', aliases: ['explanation deadline', 'deadline', 'reply by'] },
  { code: 'letter.previousDesignation', label: 'Previous designation', group: 'Letter', aliases: ['previous designation', 'old designation'] },
  { code: 'letter.previousDepartment', label: 'Previous department', group: 'Letter', aliases: ['previous department', 'old department'] },
  { code: 'letter.transferLocation', label: 'Transfer location', group: 'Letter', aliases: ['transfer location', 'new location', 'location', 'transfer to'] },
  { code: 'letter.internshipPeriod', label: 'Internship period', group: 'Letter', aliases: ['internship period', 'internship duration', 'duration'] },
  { code: 'letter.body', label: 'Letter text (standard wording)', group: 'Letter', aliases: ['body', 'letter body', 'content'] },

  { code: FIXED_SOURCE, label: 'Fixed text (set here)', group: 'Other', aliases: [] },
  { code: MANUAL_SOURCE, label: 'Type at download', group: 'Other', aliases: [] },
];

const SOURCE_BY_CODE = new Map(PLACEHOLDER_SOURCES.map((s) => [s.code, s]));
const SOURCE_BY_ALIAS = new Map(PLACEHOLDER_SOURCES.flatMap((s) => s.aliases.map((a) => [a, s.code] as const)));

export const sourceLabel = (code: string) => SOURCE_BY_CODE.get(code)?.label ?? code;
export const isKnownSource = (code: string) => SOURCE_BY_CODE.has(code);

/** "Employee  Name" / "employee_name" / "employeeName" → "employee name" */
export const normaliseLabel = (label: string) =>
  label
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .toLowerCase()
    .replace(/[_\-.:]+/g, ' ')
    .replace(/\s+/g, ' ');

/** Stable key for a placeholder label: "Employee Name" → "employee_name". */
export const placeholderKey = (label: string) => normaliseLabel(label).replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

export const autoSourceFor = (label: string) => SOURCE_BY_ALIAS.get(normaliseLabel(label)) ?? MANUAL_SOURCE;

/** One placeholder in a template and how it is filled (DocumentTemplateFile.fieldsJson). */
export type TemplateField = {
  key: string;
  label: string;
  source: string;
  /** false = shown but not editable at download (e.g. salary figures). */
  editable: boolean;
  /** Sample text in the design that this field replaces (instead of a {{placeholder}}). */
  match?: string;
  /** More spellings of the same sample text (e.g. "… Pvt Ltd" and "… Private Ltd"). */
  alsoMatch?: string[];
  /** Only replace on these text lines (TemplateScan line ids) — for sample text that also appears elsewhere. */
  lineIds?: string[];
  /** Not shown in the letter screen (a fixed correction, e.g. "Page 2 of 4"). */
  hidden?: boolean;
  /** For a value alone on its line (a table cell): keep the right edge or centre of the original. */
  align?: 'right' | 'center';
  /** A blank box on the page the value is written into, wrapped (PDF points, origin bottom-left; y = top edge). */
  area?: { page: number; x: number; y: number; w: number; h: number; size?: number };
  /** Image in the design this field replaces, e.g. the logo (TemplateScan image id). */
  imageId?: string;
  /** The text for a Fixed text field. */
  fixed?: string;
};

export type TemplateFields = { v: 1; fields: TemplateField[] };

export function parseTemplateFields(raw: unknown): TemplateFields | null {
  if (typeof raw !== 'string' || !raw) return null;
  try {
    const j = JSON.parse(raw) as TemplateFields;
    if (j?.v !== 1 || !Array.isArray(j.fields)) return null;
    return {
      v: 1,
      fields: j.fields
        .filter((f) => f && typeof f.key === 'string' && typeof f.label === 'string')
        .map((f) => ({
          key: f.key,
          label: f.label,
          source: isKnownSource(f.source) ? f.source : MANUAL_SOURCE,
          editable: f.editable !== false,
          ...(typeof f.match === 'string' && f.match ? { match: f.match } : {}),
          ...(Array.isArray(f.alsoMatch) && f.alsoMatch.length ? { alsoMatch: f.alsoMatch.filter((m) => typeof m === 'string' && m).slice(0, 10) } : {}),
          ...(Array.isArray(f.lineIds) && f.lineIds.length ? { lineIds: f.lineIds.filter((m) => typeof m === 'string' && m).slice(0, 40) } : {}),
          ...(f.hidden === true ? { hidden: true } : {}),
          ...(f.align === 'right' || f.align === 'center' ? { align: f.align } : {}),
          ...(f.area && [f.area.page, f.area.x, f.area.y, f.area.w, f.area.h].every((n) => typeof n === 'number' && Number.isFinite(n))
            ? { area: { page: f.area.page, x: f.area.x, y: f.area.y, w: f.area.w, h: f.area.h, ...(typeof f.area.size === 'number' ? { size: f.area.size } : {}) } }
            : {}),
          ...(typeof f.imageId === 'string' && f.imageId ? { imageId: f.imageId } : {}),
          ...(typeof f.fixed === 'string' ? { fixed: f.fixed } : {}),
        })),
    };
  } catch {
    return null;
  }
}
