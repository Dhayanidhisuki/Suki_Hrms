/**
 * CTC Break-Up (Annexure) — one salary revision's earnings, deductions, net
 * pay, employer contribution and total CTC, per month and per year.
 * Downloaded from Employee > Salary Details > CTC Break-Up.
 *
 * Company's "own designed PDF" (Masters > Document Templates > CTC break-up)
 * active → that design is filled. Otherwise the built-in layout below is
 * drawn on the company letterhead, with the title / labels / hidden rows /
 * note / footer from that document's settings.
 *
 * Pure renderer (plain fields in, bytes out) so the settings screen can render
 * a sample without a real employee.
 */

import { PDFDocument, type PDFPage } from 'pdf-lib';
import { formSettings } from '@/lib/doc-templates/templates';
import { formView, type FormSettings } from '@/lib/doc-templates/form-settings';
import { INK, MUTED, M, PAGE, RULE, bodyBottom, bodyTop, drawLetterhead, drawRight, drawSignature, paintBackground, pdfSafe, prepareChrome, wrapToWidth } from '@/lib/letter-template';
import { stampDeterministicMetadata } from '@/lib/pdf-metadata';
import { fillDocumentTemplate } from '@/lib/document-template-fill';

export type CtcBreakupRow = {
  /** Built-in label for section / total rows ("EARNINGS", "Net Pay" …); component names for lines. */
  label: string;
  kind: 'section' | 'line' | 'subtotal' | 'total';
  /** Which block a row belongs to — a hidden block drops all its rows. */
  block: 'EARNINGS' | 'DEDUCTIONS' | 'EMPLOYER CONTRIBUTION' | 'TOTAL';
  monthly: string;
  yearly: string;
};

export type CtcBreakupFields = {
  /** When set, the company's own designed PDF / settings are used. */
  companyId?: number;
  companyName: string;
  companyAddress?: string | null;
  companyPhone?: string | null;
  companyEmail?: string | null;
  date?: string;
  employee: {
    name: string;
    code: string;
    designation?: string;
    department?: string;
    joinDate?: string;
  };
  effectiveFrom: string;
  effectiveTo?: string;
  financialYear?: string;
  rows: CtcBreakupRow[];
  /** Placeholder-source values for an uploaded design (person.*, salary.* …). */
  sources?: Record<string, string>;
  fileTitle?: string;
  anchor?: Date | null;
};

export const CTC_BREAKUP_TITLE = 'ANNEXURE - I : CTC BREAK-UP';

const COL = { label: M.left + 6, month: 420, year: M.right - 6 };

export async function generateCtcBreakupPdf(fields: CtcBreakupFields, opts: { settings?: FormSettings | null } = {}): Promise<Uint8Array> {
  if (fields.companyId) {
    const filled = await fillDocumentTemplate(fields.companyId, 'CTC_BREAKUP', fields.sources ?? {}, {
      tables: { 'salary.breakup': fields.rows.map((r) => [r.label, r.monthly, r.yearly]) },
      meta: { anchor: fields.anchor ?? null, title: fields.fileTitle ?? `CTC Break-Up — ${fields.employee.code || fields.employee.name}` },
    });
    if (filled) return filled;
  }

  const settings = opts.settings ?? (await formSettings(fields.companyId, 'CTC_BREAKUP'));
  const v = formView(settings);
  const doc = await PDFDocument.create();
  stampDeterministicMetadata(doc, { anchor: fields.anchor ?? null, title: fields.fileTitle ?? `CTC Break-Up — ${fields.employee.code || fields.employee.name}` });
  const chrome = await prepareChrome(doc, fields.companyId);
  const { font, bold } = chrome;

  let page: PDFPage = doc.addPage([PAGE.width, PAGE.height]);
  let y = drawLetterhead(page, chrome, {
    companyName: fields.companyName,
    companyAddress: fields.companyAddress,
    companyPhone: fields.companyPhone,
    companyEmail: fields.companyEmail,
    title: v.title(CTC_BREAKUP_TITLE),
    date: fields.date,
  });

  // Employee details — two columns of label: value.
  const details: [string, string | undefined][] = [
    ['Name', fields.employee.name],
    ['Emp ID', fields.employee.code],
    ['Designation', fields.employee.designation],
    ['Department', fields.employee.department],
    ['Date of Joining', fields.employee.joinDate],
    ['Effective From', fields.effectiveTo ? `${fields.effectiveFrom} to ${fields.effectiveTo}` : fields.effectiveFrom],
    ['Financial Year', fields.financialYear],
  ];
  const shown = details.filter(([label, value]) => value && v.shows(label));
  const half = (M.right - M.left) / 2;
  for (let i = 0; i < shown.length; i += 2) {
    for (const [j, [label, value]] of [shown[i], shown[i + 1]].filter(Boolean).entries()) {
      const x = M.left + j * half;
      const lab = pdfSafe(`${v.label(label)}:`);
      page.drawText(lab, { x, y, size: 9.5, font: bold, color: INK });
      // pdfSafe trims, so the gap after the colon is added as an offset.
      const valueX = x + bold.widthOfTextAtSize(lab, 9.5) + 4;
      const room = x + half - 12 - valueX;
      let text = pdfSafe(value ?? '');
      while (text.length > 1 && font.widthOfTextAtSize(text, 9.5) > room) text = text.slice(0, -1);
      page.drawText(text, { x: valueX, y, size: 9.5, font, color: INK });
    }
    y -= 15;
  }
  y -= 10;

  // Table.
  const rowH = 16;
  const newPage = () => {
    page = doc.addPage([PAGE.width, PAGE.height]);
    paintBackground(page, chrome);
    y = bodyTop(chrome);
    header();
  };
  const header = () => {
    page.drawRectangle({ x: M.left, y: y - rowH, width: M.right - M.left, height: rowH, color: chrome.accent, opacity: 0.1, borderColor: RULE, borderWidth: 0.5 });
    page.drawText(pdfSafe(v.label('Component')), { x: COL.label, y: y - 11.5, size: 9, font: bold, color: INK });
    drawRight(page, bold, v.label('Per Month'), COL.month, y - 11.5, 9);
    drawRight(page, bold, v.label('Per Annum'), COL.year, y - 11.5, 9);
    y -= rowH;
  };
  header();

  const blockShown = (b: CtcBreakupRow['block']) => b === 'TOTAL' || v.shows(b);
  const rows = fields.rows.filter((r) => blockShown(r.block) && (r.kind === 'line' || v.shows(r.label)));
  for (const r of rows) {
    if (y - rowH < bodyBottom(chrome) + 70) newPage();
    const strong = r.kind !== 'line';
    if (r.kind === 'total' || r.kind === 'section') {
      page.drawRectangle({ x: M.left, y: y - rowH, width: M.right - M.left, height: rowH, color: chrome.accent, opacity: 0.08 });
    }
    page.drawLine({ start: { x: M.left, y: y - rowH }, end: { x: M.right, y: y - rowH }, thickness: 0.4, color: RULE });
    const f = strong ? bold : font;
    const label = r.kind === 'line' ? r.label : v.label(r.label);
    const lines = wrapToWidth(f, label, 9, COL.month - COL.label - 90);
    page.drawText(lines[0] ?? '', { x: r.kind === 'line' ? COL.label + 8 : COL.label, y: y - 11.5, size: 9, font: f, color: INK });
    if (r.kind !== 'section') {
      drawRight(page, f, r.monthly, COL.month, y - 11.5, 9);
      drawRight(page, f, r.yearly, COL.year, y - 11.5, 9);
    }
    y -= rowH;
  }
  y -= 14;

  if (v.note) {
    for (const line of wrapToWidth(font, v.note, 9, M.right - M.left)) {
      if (y < bodyBottom(chrome) + 60) newPage();
      page.drawText(line, { x: M.left, y, size: 9, font, color: MUTED });
      y -= 12;
    }
    y -= 6;
  }
  if (v.shows('Employee acknowledgement')) {
    if (y < bodyBottom(chrome) + 110) newPage();
    page.drawText(pdfSafe(v.label('Employee acknowledgement')), { x: M.left, y, size: 9, font: bold, color: INK });
    page.drawText('I have read and accepted the above salary structure.', { x: M.left, y: y - 12, size: 9, font, color: INK });
    page.drawText('Signature: ____________________     Date: ______________', { x: M.left, y: y - 34, size: 9, font, color: INK });
    y -= 50;
  }
  drawSignature(page, chrome, y - 10, { companyName: fields.companyName, note: v.footerNote || undefined });
  return doc.save({ useObjectStreams: false });
}
