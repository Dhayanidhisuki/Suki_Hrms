/**
 * Company-uploaded document templates ("PDF skeletons").
 *
 * Every generated document — payslip, HR letters, F&F statement, visitor
 * pass, ... — first asks resolveDocumentTemplate() for the company's active
 * upload of that docType. Found: the generator loads the uploaded PDF with
 * PDFDocument.load() and draws only the data values on top (or fills named
 * AcroForm fields when the upload carries them — hasFormFields). Not found:
 * the built-in layout runs unchanged, so companies that never upload see no
 * difference.
 *
 * Rows are versioned (companyId + docType + versionNo, never edited in
 * place) so a re-issued document can reproduce the template that was active
 * when it was originally generated.
 */

import { PDFDocument, StandardFonts } from 'pdf-lib';
import { prisma } from '@/lib/prisma';
import { readStoredFile } from '@/lib/file-storage';
import { parseLayout, type TemplateLayout } from '@/lib/document-template-layout';

// Keep in sync with LETTER_TYPES in src/lib/letters/generate-letter.ts —
// inlined rather than imported because generate-letter.ts itself imports
// this module (loadTemplatePdfBytes); an import back would be a cycle.
const LETTER_DOC_TYPES = [
  'OFFER_LETTER',
  'APPOINTMENT_LETTER',
  'WARNING_LETTER',
  'SHOW_CAUSE',
  'SERVICE_LETTER',
  'BONAFIDE',
  'COMPANY_RELIEVING',
  'CONFIRMATION',
  'PROMOTION',
  'DESIGNATION_CHANGE',
  'INTERNAL_TRANSFER',
  'INTERNSHIP_ACCEPTANCE',
  'INTERNSHIP_COMPLETION',
  'INCREMENT_LETTER',
];

export const TEMPLATE_MAX_BYTES = 5 * 1024 * 1024; // 5 MB — it's a skeleton, not a scan

export type DocTemplateTypeDef = {
  code: string;
  label: string;
  group: 'PAYROLL' | 'LETTERS' | 'PASSES_REPORTS';
  /** Shown on the admin page so the admin knows what space to leave blank. */
  guide: string;
};

const LETTER_GUIDE =
  'Upload your letterhead: branding + title area at the top (~top 140pt) and signature/footer block at the bottom (~bottom 120pt). The body — salutation, letter text, reference and date — is generated in between.';

/**
 * The full catalog — one admin-page row per entry. Letter docTypes reuse the
 * LETTER_TYPES codes from generate-letter.ts verbatim so the generator can
 * look up by its own type without a mapping table.
 */
export const DOC_TEMPLATE_TYPES: DocTemplateTypeDef[] = [
  {
    code: 'PAYSLIP',
    label: 'Payslip / Salary Slip',
    group: 'PAYROLL',
    guide:
      'Upload your payslip design (PDF or exported image-PDF). After upload the layout editor opens: drag a box on the page for each value (employee, month, salary rows, totals) — the system then prints each employee\'s data into those boxes and your design stays untouched. Use "Cover old text" for values already printed in the PDF. A PDF with named form fields (employeeName, month, netSalary, earn_1_name ...) is filled automatically with no layout step; with neither, a blank skeleton gets the built-in table drawn between a ~55pt header and ~95pt footer.',
  },
  {
    code: 'FNF_STATEMENT',
    label: 'Full & Final Statement',
    group: 'PAYROLL',
    guide:
      'Upload a blank F&F skeleton: company letterhead at the top and authorisation/sign-off block at the bottom. The earnings/recovery/net-payable table is generated in the middle.',
  },
  {
    code: 'NO_DUE_FORM',
    label: 'No Due / Clearance Form',
    group: 'PAYROLL',
    guide:
      'Upload a letterhead skeleton: branding at the top (~top 140pt) and sign-off block at the bottom. The employee block and departmental-clearance table are generated in between.',
  },
  {
    code: 'INCENTIVE_REGISTER',
    label: 'Performance Incentive Report',
    group: 'PAYROLL',
    guide:
      'Upload your landscape register design with {{placeholders}} (Incentive Month, Report Scope, Total Employees, Total PMS Net) and one sample employee row written as {{inc_N_code}} {{inc_N_name}} {{inc_N_net}} … — a column by name (sno, code, name, month, department, designation, doj, category, ctc, caldays, lop, paydays, earning, percent, incent, esi, employer, net, account, ifsc, bank, remarks) or by number {{inc_N_1}} … {{inc_N_22}}. Each employee prints in that row\'s cells, continuing past the design\'s rows. Without that row the built-in register prints.',
  },
  {
    code: 'CTC_BREAKUP',
    label: 'CTC Break-Up (Annexure)',
    group: 'PAYROLL',
    guide:
      'Upload your CTC break-up / annexure design with {{placeholders}}: {{Employee Name}}, {{Emp ID}}, {{Designation}}, {{Effective From}}, {{Monthly CTC}}, {{Yearly CTC}}, {{Gross Monthly}}, {{Net Pay Monthly}}, {{Basic Monthly}} ... For the full break-up table, type one sample row {{ctc_1_name}}  {{ctc_1_month}}  {{ctc_1_year}} (three cells on one line, gaps between them) — it repeats for every earning, deduction, employer cost and the Total CTC line (about 15–25 lines). To keep them on the same page, repeat the sample row down the space you leave ({{ctc_2_name}} … {{ctc_20_name}}), or mark the table box to grow in the layout editor; otherwise the extra lines continue on a second page. Downloaded from Employee > Salary Details > CTC Break-Up.',
  },
  {
    code: 'BANK_LETTER',
    label: 'Bank Salary Letter',
    group: 'PAYROLL',
    guide: LETTER_GUIDE,
  },
  ...LETTER_DOC_TYPES.map((type) => ({
    code: type,
    label: type
      .split('_')
      .map((w) => w.charAt(0) + w.slice(1).toLowerCase())
      .join(' '),
    group: 'LETTERS' as const,
    guide: LETTER_GUIDE,
  })),
  {
    code: 'TRAINING_CERTIFICATE',
    label: 'Training Certificate',
    group: 'PASSES_REPORTS',
    guide:
      'Upload your certificate design (A4 landscape PDF) with {{placeholders}} where each value prints: {{Employee Name}}, {{Emp ID}}, {{Course Name}} (the course, program, certification or "Skill – Level"), {{Training Mode}}, {{Completion Date}}, {{Duration}}, {{Certificate No}}, {{Issue Date}}, {{Valid Until}}, {{Skill}}, {{Skill Level}}, {{Signatory Name}}, {{Signatory Title}}. Once active it prints every learning certificate — online courses, classroom programs and skill levels — except a course or program given its own template under Masters → Learning → Certificates. Certificates issued before the upload keep their earlier design.',
  },
  {
    code: 'VISITOR_PASS',
    label: 'Visitor Pass',
    group: 'PASSES_REPORTS',
    guide:
      'Upload the visitor badge skeleton with branding. Visitor name, host, validity and QR code are drawn on top.',
  },
  {
    code: 'GATE_PASS',
    label: 'Gate Pass',
    group: 'PASSES_REPORTS',
    guide:
      'Upload the gate pass skeleton with branding and security-copy framing. Visitor, vehicle and item details are drawn on top.',
  },
  // EMPLOYEE_DOSSIER and JD_SAMPLE were listed here but no generator reads
  // them (the dossier prints from the browser; JD has no PDF), so an upload
  // did nothing. Add them back together with a generator that fills them.
];

const CODE_SET = new Set(DOC_TEMPLATE_TYPES.map((t) => t.code));

export function isDocTemplateType(code: string): boolean {
  return CODE_SET.has(code);
}

/** The version active right now for a company + docType, or null → built-in layout. */
export async function resolveDocumentTemplate(companyId: number, docType: string, asOf: Date = new Date()) {
  return prisma.documentTemplateFile.findFirst({
    where: {
      companyId,
      docType,
      isActive: true,
      effectiveFrom: { lte: asOf },
      OR: [{ effectiveTo: null }, { effectiveTo: { gte: asOf } }],
    },
    orderBy: { versionNo: 'desc' },
  });
}

/**
 * Bytes of the company's active template, or null → caller draws its own
 * built-in layout. A corrupt/missing stored file degrades to the built-in
 * layout too — a broken upload must never break document generation.
 */
export async function loadTemplatePdfBytes(companyId: number, docType: string): Promise<Buffer | null> {
  const row = await resolveDocumentTemplate(companyId, docType);
  if (!row) return null;
  try {
    return await readStoredFile(row.filePath);
  } catch {
    return null;
  }
}

/** Active template bytes plus its admin-drawn layout (null if none saved). */
export async function loadTemplateWithLayout(
  companyId: number,
  docType: string,
): Promise<{ bytes: Buffer; layout: TemplateLayout | null } | null> {
  const row = await resolveDocumentTemplate(companyId, docType);
  if (!row) return null;
  try {
    return { bytes: await readStoredFile(row.filePath), layout: parseLayout(row.layoutJson, docType) };
  } catch {
    return null;
  }
}

export type TemplateInspection =
  | { ok: true; pageCount: number; hasFormFields: boolean }
  | { ok: false; error: string };

/** Validate an uploaded file is a real, loadable PDF and detect AcroForm fields. */
export async function inspectTemplatePdf(bytes: Buffer): Promise<TemplateInspection> {
  if (bytes.length > TEMPLATE_MAX_BYTES) {
    return { ok: false, error: `File is too large (max ${TEMPLATE_MAX_BYTES / 1024 / 1024} MB)` };
  }
  if (bytes.length < 5 || bytes.subarray(0, 5).toString('latin1') !== '%PDF-') {
    return { ok: false, error: 'Not a PDF file' };
  }
  try {
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
    let hasFormFields = false;
    try {
      hasFormFields = doc.getForm().getFields().length > 0;
    } catch {
      // No form — most uploads.
    }
    return { ok: true, pageCount: doc.getPageCount(), hasFormFields };
  } catch {
    return { ok: false, error: 'PDF could not be read (corrupt or password-protected)' };
  }
}

/** True when the loaded document carries at least one AcroForm field. */
export function hasTemplateFormFields(doc: PDFDocument): boolean {
  try {
    return doc.getForm().getFields().length > 0;
  } catch {
    return false;
  }
}

/**
 * Fill whichever AcroForm text fields the template carries, by name, from a
 * caller-supplied values map. Unknown field names in the template are left
 * for the caller to draw over manually; unknown values are simply unused.
 */
export async function fillTemplateFormFields(
  doc: PDFDocument,
  values: Record<string, string>,
  fontName: StandardFonts = StandardFonts.TimesRoman,
): Promise<void> {
  let form;
  try {
    form = doc.getForm();
  } catch {
    return;
  }
  const font = await doc.embedFont(fontName);
  for (const field of form.getFields()) {
    // A field with no supplied value still gets a single space — an empty
    // string produces no appearance stream, which would leave whatever the
    // template painted under the field visible. The space forces the field's
    // own appearance (including an opaque cover background) to render.
    const value = values[field.getName()] ?? ' ';
    try {
      form.getTextField(field.getName()).setText(value);
    } catch {
      // Not a text field (checkbox/dropdown) — skip; drawing overlay can still cover it.
    }
  }
  try {
    // Rebuild appearance streams so filled values render after flattening —
    // without this, flattened fields can come out visually empty.
    await form.updateFieldAppearances(font);
    form.flatten();
  } catch {
    // Flatten failure is cosmetic — field values still display.
  }
}
