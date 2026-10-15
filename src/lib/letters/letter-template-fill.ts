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
import { resolveDocumentTemplate } from '@/lib/document-templates';
import { fillTemplatePdf, logoTypeOf, placeholdersIn, scanTemplate, type LogoInput } from '@/lib/document-placeholders';
import {
  FIXED_SOURCE,
  LOGO_SOURCE,
  MANUAL_SOURCE,
  autoSourceFor,
  parseTemplateFields,
  type TemplateField,
  type TemplateFields,
} from '@/lib/document-placeholder-sources';
import type { LetterFields } from './generate-letter';

export const formatLetterDate = (d: Date) => d.toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric' });

/**
 * First-time field list of an upload: its {{placeholders}}, auto-mapped, plus
 * the logo when an image sits in the top quarter of page 1.
 */
export async function detectTemplateFields(bytes: Uint8Array): Promise<TemplateFields> {
  const scan = await scanTemplate(bytes);
  const fields: TemplateField[] = placeholdersIn(scan).map((p) => ({ key: p.key, label: p.label, source: autoSourceFor(p.label), editable: true }));
  const top = scan.pages[0]?.height ?? 0;
  const logo = scan.images
    .filter((i) => i.page === 0 && i.y > top * 0.72)
    .sort((a, b) => b.w * b.h - a.w * a.h)[0];
  if (logo && !fields.some((f) => f.source === LOGO_SOURCE)) {
    fields.unshift({ key: 'company_logo_image', label: 'Company logo', source: LOGO_SOURCE, editable: true, imageId: logo.id });
  }
  return { v: 1, fields };
}

/** Field list of an upload; detected and stored on the row the first time. */
export async function templateFieldsOf(row: { id: number; filePath: string; fieldsJson: string | null }): Promise<TemplateFields> {
  const saved = parseTemplateFields(row.fieldsJson);
  if (saved) return saved;
  let fields: TemplateFields = { v: 1, fields: [] };
  try {
    fields = await detectTemplateFields(new Uint8Array(await readStoredFile(row.filePath)));
  } catch {
    // unreadable file — no fields, built-in layout
  }
  await prisma.documentTemplateFile.update({ where: { id: row.id }, data: { fieldsJson: JSON.stringify(fields) } }).catch(() => {});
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

/** The company logo uploaded on Admin > Document Templates, or null. */
export async function loadCompanyLogo(companyId: number): Promise<LogoInput | null> {
  const c = await prisma.company.findUnique({ where: { id: companyId }, select: { logoFilePath: true } });
  if (!c?.logoFilePath) return null;
  try {
    const bytes = new Uint8Array(await readStoredFile(c.logoFilePath));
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

/** Prefill value for each field, from HRMS data (fixed text as set by the admin). */
export async function prefillValues(
  companyId: number,
  fields: TemplateField[],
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
    'person.name': letter.personName ?? '',
    'person.code': letter.employeeCode ?? '',
    'person.designation': letter.designation ?? '',
    'person.department': letter.department ?? '',
    'person.joinDate': d(letter.joinDate),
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
    'letter.body': opts.body ?? '',
  };
  const out: Record<string, string> = {};
  for (const f of fields) {
    if (f.source === LOGO_SOURCE) continue;
    if (f.source === FIXED_SOURCE) out[f.key] = f.fixed ?? '';
    else if (f.source === MANUAL_SOURCE) out[f.key] = '';
    else out[f.key] = bySource[f.source] ?? '';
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
