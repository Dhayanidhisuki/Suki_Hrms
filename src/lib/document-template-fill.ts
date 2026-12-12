/**
 * Payslips, F&F statements, No Due forms, passes and bank letters from the
 * company's uploaded template (Admin > Document Templates). Each generator
 * hands over its data keyed by field source (document-placeholder-sources.ts
 * — e.g. 'payslip.net', 'person.name'), tables as rows of cells and images
 * (a pass QR) by source; the template's fields decide where each lands.
 * Returns null when the company has no fillable template for the document
 * (or it can't be filled) — the caller then draws its built-in layout, so a
 * broken upload never breaks payroll or the gate.
 */

import { readStoredFile } from '@/lib/file-storage';
import { loadCompanyProfile } from '@/lib/company-profile';
import { resolveDocumentTemplate } from '@/lib/document-templates';
import { fillTemplatePdf, type LogoInput } from '@/lib/document-placeholders';
import { FIXED_SOURCE, LOGO_SOURCE, MANUAL_SOURCE, manualFallbackValue } from '@/lib/document-placeholder-sources';
import { loadCompanyLogo, templateFieldsOf } from '@/lib/letters/letter-template-fill';

export async function fillDocumentTemplate(
  companyId: number,
  docType: string,
  data: Record<string, string | null | undefined>,
  opts: {
    tables?: Record<string, string[][]>;
    images?: Record<string, LogoInput | null>;
    meta?: { anchor?: Date | null; title?: string };
    /** Only fill when the template has a field for this source (e.g. the row table) — else the built-in layout is the better document. */
    requireSource?: string;
    /** The version that was active on this date (a re-downloaded certificate keeps the design it was issued with). */
    asOf?: Date | null;
  } = {}
): Promise<Uint8Array | null> {
  try {
    const row = await resolveDocumentTemplate(companyId, docType, opts.asOf ?? new Date());
    if (!row) return null;
    const { fields } = await templateFieldsOf(row);
    // Needs something to fill besides the logo, or the built-in layout is the better document.
    if (!fields.some((f) => f.source !== LOGO_SOURCE)) return null;
    if (opts.requireSource && !fields.some((f) => f.source === opts.requireSource)) return null;

    const profile = await loadCompanyProfile(companyId);
    const bySource: Record<string, string> = {
      'company.name': profile?.name ?? '',
      'company.address': profile?.address ?? '',
      'company.phone': profile?.phone ?? '',
      'company.email': profile?.email ?? '',
    };
    for (const [k, v] of Object.entries(data)) bySource[k] = v ?? '';

    const values: Record<string, string> = {};
    for (const f of fields) {
      if (f.source === LOGO_SOURCE) continue;
      if (f.table) values[f.key] = JSON.stringify(opts.tables?.[f.source] ?? []);
      else if (f.source === FIXED_SOURCE) values[f.key] = f.fixed ?? '';
      // No typing step here, so a "Type at download" field the data can answer is filled from it.
      else if (f.source === MANUAL_SOURCE) values[f.key] = manualFallbackValue(f, bySource) ?? '';
      else values[f.key] = bySource[f.source] ?? '';
    }
    const bytes = new Uint8Array(await readStoredFile(row.filePath));
    return await fillTemplatePdf(bytes, fields, values, await loadCompanyLogo(companyId), opts.images ?? {}, opts.meta ?? {});
  } catch (err) {
    console.error(`[document-template] ${docType} could not be filled — using the built-in layout`, err);
    return null;
  }
}
