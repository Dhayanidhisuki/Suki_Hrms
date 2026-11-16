/**
 * No Due / Clearance certificate — the form an exiting employee's
 * departments sign off before relieving. Drawn on the shared KUN letterhead
 * (src/lib/letter-template.ts) so it matches every other generated document.
 *
 * Pure renderer: takes plain fields, no DB access, so a document-template
 * upload can sit under it later and samples can be rendered without data.
 */

import { formSettings } from '@/lib/doc-templates/templates';
import type { FormSettings } from '@/lib/doc-templates/form-settings';
import { PDFDocument, type PDFFont, type PDFPage } from 'pdf-lib';
import {
  INK,
  M,
  MUTED,
  RULE,
  PAGE,
  drawLetterhead,
  drawSignature,
  prepareChrome,
  wrapToWidth,
} from '@/lib/letter-template';
import { stampDeterministicMetadata } from '@/lib/pdf-metadata';
import { fillDocumentTemplate } from '@/lib/document-template-fill';

export type NoDueClearanceRow = {
  /** Clearance check code — MANAGER | IT | FINANCE | HR; fills that department's own template fields. */
  code?: string;
  /** Department / authority that must clear — e.g. "Manager / HOD", "IT". */
  department: string;
  /** What is being handed over — e.g. "Company laptop, ID card, SIM". */
  items: string;
  status: 'CLEARED' | 'PENDING';
  remark?: string | null;
};

export type NoDueFormFields = {
  /** When set, the company's uploaded No Due template (Admin → Document Templates) is used. */
  companyId?: number;
  companyName: string;
  companyAddress?: string | null;
  companyPhone?: string | null;
  companyEmail?: string | null;
  referenceNo?: string;
  date?: string;
  employeeName: string;
  employeeCode?: string;
  designation?: string;
  department?: string;
  joinDate?: string;
  lastWorkingDay?: string;
  reason?: string;
  clearances: NoDueClearanceRow[];
};

const C = { dept: 56, items: 208, status: 360, remark: 424, end: 539 };

function left(
  page: PDFPage,
  font: PDFFont,
  text: string,
  x: number,
  y: number,
  size: number,
  color = INK,
  maxW = 200,
) {
  if (!text) return;
  let t = text;
  while (t.length > 1 && font.widthOfTextAtSize(t, size) > maxW) t = t.slice(0, -1);
  page.drawText(t, { x, y, size, font, color });
}

function infoRow(
  page: PDFPage,
  font: PDFFont,
  bold: PDFFont,
  y: number,
  l1: string,
  v1: string,
  l2: string,
  v2: string,
) {
  page.drawRectangle({ x: M.left, y: y - 16, width: M.right - M.left, height: 16, borderColor: RULE, borderWidth: 0.5 });
  const mid = M.left + (M.right - M.left) / 2;
  const l1x = M.left + 6;
  const v1x = M.left + 96;
  const l2x = mid + 6;
  const v2x = mid + 96;
  for (const x of [mid, v1x - 6, v2x - 6]) {
    page.drawLine({ start: { x, y }, end: { x, y: y - 16 }, thickness: 0.5, color: RULE });
  }
  left(page, font, l1, l1x, y - 12, 8, MUTED, v1x - l1x - 6);
  left(page, bold, v1 || '—', v1x, y - 12, 8, INK, mid - v1x - 6);
  left(page, font, l2, l2x, y - 12, 8, MUTED, v2x - l2x - 6);
  left(page, bold, v2 || '—', v2x, y - 12, 8, INK, M.right - v2x - 6);
}

export async function generateNoDueFormPdf(fields: NoDueFormFields, opts: { settings?: FormSettings | null } = {}): Promise<Uint8Array> {
  if (fields.companyId) {
    const pending = fields.clearances.some((c) => c.status === 'PENDING');
    // A design with one status/remark cell per department instead of the clearance table.
    const perDepartment: Record<string, string> = {};
    for (const [code, prefix] of [['MANAGER', 'manager'], ['IT', 'it'], ['FINANCE', 'finance'], ['HR', 'hr']] as const) {
      const c = fields.clearances.find((r) => r.code === code);
      if (!c) continue;
      perDepartment[`nodue.${prefix}Status`] = c.status;
      perDepartment[`nodue.${prefix}Remark`] = c.remark ?? '';
    }
    const filled = await fillDocumentTemplate(
      fields.companyId,
      'NO_DUE_FORM',
      {
        'person.name': fields.employeeName,
        'person.code': fields.employeeCode ?? '',
        'person.designation': fields.designation ?? '',
        'person.department': fields.department ?? '',
        'nodue.ref': fields.referenceNo ?? '',
        'nodue.date': fields.date ?? '',
        'nodue.joinDate': fields.joinDate ?? '',
        'nodue.lastDay': fields.lastWorkingDay ?? '',
        'nodue.reason': fields.reason ?? '',
        'nodue.status': pending ? 'PENDING' : 'CLEARED',
        ...perDepartment,
        // The same values under the general sources a placeholder may have auto-matched.
        'person.joinDate': fields.joinDate ?? '',
        'letter.lastWorkingDay': fields.lastWorkingDay ?? '',
      },
      {
        tables: { 'nodue.clearances': fields.clearances.map((c) => [c.department, c.items, c.status, c.remark ?? '']) },
        meta: { title: `No Due — ${fields.employeeCode ?? fields.employeeName}` },
      }
    );
    if (filled) return filled;
  }
  const doc = await PDFDocument.create();
  stampDeterministicMetadata(doc, {
    anchor: fields.lastWorkingDay ? new Date(fields.lastWorkingDay) : null,
    title: `No Due Certificate — ${fields.employeeCode ?? fields.employeeName}`,
  });
  const page = doc.addPage([PAGE.width, PAGE.height]);
  const chrome = await prepareChrome(doc, fields.companyId);
  // Title and footer note from Document Templates → No Due form settings, when set.
  const settings = opts.settings ?? (await formSettings(fields.companyId, 'NO_DUE_FORM'));
  const { font, bold } = chrome;

  let y = drawLetterhead(page, chrome, {
    companyName: fields.companyName,
    companyAddress: fields.companyAddress,
    companyPhone: fields.companyPhone,
    companyEmail: fields.companyEmail,
    title: settings.title || 'No Due / Clearance Certificate',
    referenceNo: fields.referenceNo,
    date: fields.date,
  });

  // ── Employee block ────────────────────────────────────────────────────────
  const info: Array<[string, string, string, string]> = [
    ['Employee Name', fields.employeeName, 'Emp ID', fields.employeeCode ?? ''],
    ['Designation', fields.designation ?? '', 'Department', fields.department ?? ''],
    ['Date of Joining', fields.joinDate ?? '', 'Last Working Day', fields.lastWorkingDay ?? ''],
    ['Reason for Leaving', fields.reason ?? '', '', ''],
  ];
  for (const [l1, v1, l2, v2] of info) {
    infoRow(page, font, bold, y, l1, v1, l2, v2);
    y -= 16;
  }
  y -= 18;

  // ── Clearance table ───────────────────────────────────────────────────────
  page.drawText('Departmental Clearance', { x: M.left, y, size: 10.5, font: bold, color: INK });
  y -= 8;
  const headH = 18;
  page.drawRectangle({ x: M.left, y: y - headH, width: M.right - M.left, height: headH, borderColor: RULE, borderWidth: 0.5 });
  for (const x of [C.items, C.status, C.remark]) {
    page.drawLine({ start: { x, y }, end: { x, y: y - headH }, thickness: 0.5, color: RULE });
  }
  left(page, bold, 'Department / Authority', C.dept + 6, y - 13, 8);
  left(page, bold, 'Assets / Dues to Clear', C.items + 6, y - 13, 8);
  left(page, bold, 'Status', C.status + 6, y - 13, 8);
  left(page, bold, 'Remarks / Sign', C.remark + 6, y - 13, 8);
  y -= headH;

  for (const row of fields.clearances) {
    const itemLines = wrapToWidth(font, row.items, 8, C.status - C.items - 10);
    const h = Math.max(22, 8 + itemLines.length * 10);
    page.drawRectangle({ x: M.left, y: y - h, width: M.right - M.left, height: h, borderColor: RULE, borderWidth: 0.5 });
    for (const x of [C.items, C.status, C.remark]) {
      page.drawLine({ start: { x, y }, end: { x, y: y - h }, thickness: 0.5, color: RULE });
    }
    left(page, bold, row.department, C.dept + 6, y - 13, 8, INK, C.items - C.dept - 10);
    itemLines.forEach((line, i) => left(page, font, line, C.items + 6, y - 13 - i * 10, 8));
    left(page, bold, row.status, C.status + 6, y - 13, 8, row.status === 'CLEARED' ? INK : MUTED, C.remark - C.status - 10);
    left(page, font, row.remark ?? '', C.remark + 6, y - 13, 8, INK, C.end - C.remark - 8);
    y -= h;
  }
  y -= 22;

  // ── Declaration + signature ───────────────────────────────────────────────
  for (const line of wrapToWidth(
    font,
    fields.clearances.some((c) => c.status === 'PENDING')
      // Not every department has cleared yet: the form must not certify "no dues".
      ? 'Clearance is pending from the department(s) marked PENDING above. The employee may be relieved only after every department has cleared all dues and company assets.'
      : 'This is to certify that the above-mentioned employee has handed over all company assets and cleared all departmental dues. There are no dues pending against the employee, and he/she may be relieved from the services of the company.',
    9.5,
    M.right - M.left,
  )) {
    page.drawText(line, { x: M.left, y, size: 9.5, font, color: INK });
    y -= 13;
  }

  drawSignature(page, chrome, y - 18, { companyName: fields.companyName, note: settings.footerNote || undefined });
  return doc.save({ useObjectStreams: false });
}
