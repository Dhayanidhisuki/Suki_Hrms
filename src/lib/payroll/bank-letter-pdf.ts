/**
 * Bank salary letter — the covering letter sent to the company's bank
 * requesting salary credit for the month, with the per-employee account
 * list. Drawn on the shared KUN letterhead like every other generated PDF.
 *
 * Pure renderer (plain fields in, bytes out) so a document-template upload
 * can sit under it later and a sample can be rendered without a payroll run.
 */

import { formSettings } from '@/lib/doc-templates/templates';
import type { FormSettings } from '@/lib/doc-templates/form-settings';
import { PDFDocument } from 'pdf-lib';
import {
  INK,
  M,
  RULE,
  PAGE,
  drawLetterhead,
  drawSignature,
  prepareChrome,
  wrapToWidth,
} from '@/lib/letter-template';
import { stampDeterministicMetadata } from '@/lib/pdf-metadata';
import { fillDocumentTemplate } from '@/lib/document-template-fill';

export type BankLetterEmployee = {
  code: string;
  name: string;
  accountNo: string;
  ifsc?: string | null;
  net: string;
};

export type BankLetterFields = {
  /** When set, the company's uploaded salary credit template (Admin → Document Templates) is used. */
  companyId?: number;
  companyName: string;
  companyAddress?: string | null;
  companyPhone?: string | null;
  companyEmail?: string | null;
  bankName: string;
  bankBranch?: string | null;
  date?: string;
  /** Salary month as printed in the body — e.g. "September 2026". */
  month: string;
  /** Total amount to be credited, pre-formatted — e.g. "Rs. 12,45,380.00". */
  totalAmount: string;
  employees: BankLetterEmployee[];
};

const COL = { code: 56, name: 118, account: 268, ifsc: 396, net: 470, end: 539 };

export async function generateBankLetterPdf(fields: BankLetterFields, opts: { settings?: FormSettings | null } = {}): Promise<Uint8Array> {
  if (fields.companyId) {
    const filled = await fillDocumentTemplate(
      fields.companyId,
      'BANK_LETTER',
      {
        'bank.date': fields.date ?? '',
        'bank.name': fields.bankName,
        'bank.branch': fields.bankBranch ?? '',
        'bank.month': fields.month,
        'bank.total': fields.totalAmount,
        'bank.count': `Total (${fields.employees.length} employee${fields.employees.length === 1 ? '' : 's'})`,
      },
      {
        tables: { 'bank.employees': fields.employees.map((e) => [e.code, e.name, e.accountNo, e.ifsc ?? '', e.net]) },
        meta: { title: `Salary credit request — ${fields.bankName} — ${fields.month}` },
      }
    );
    if (filled) return filled;
  }
  const doc = await PDFDocument.create();
  stampDeterministicMetadata(doc, { title: `Bank Salary Letter — ${fields.month}` });
  const page = doc.addPage([PAGE.width, PAGE.height]);
  const chrome = await prepareChrome(doc, fields.companyId);
  // Title and footer note from Document Templates → Bank salary letter settings, when set.
  const settings = opts.settings ?? (await formSettings(fields.companyId, 'BANK_LETTER'));
  const { font, bold } = chrome;

  let y = drawLetterhead(page, chrome, {
    companyName: fields.companyName,
    companyAddress: fields.companyAddress,
    companyPhone: fields.companyPhone,
    companyEmail: fields.companyEmail,
    title: settings.title || 'Salary Credit Request',
    date: fields.date,
  });

  // Addressed-to block.
  for (const line of [`To,`, `The Branch Manager,`, fields.bankName, fields.bankBranch ?? ''].filter(Boolean)) {
    page.drawText(line, { x: M.left, y, size: 10, font: line === fields.bankName ? bold : font, color: INK });
    y -= 14;
  }
  y -= 10;

  const subject = `Subject: Request for salary credit for the month of ${fields.month} — total ${fields.totalAmount}`;
  for (const line of wrapToWidth(bold, subject, 10.5, M.right - M.left)) {
    page.drawText(line, { x: M.left, y, size: 10.5, font: bold, color: INK });
    y -= 15;
  }
  y -= 8;

  const body =
    `Dear Sir/Madam, we request you to kindly debit our company's current account and credit the net salary amounts ` +
    `listed below to the respective employee accounts maintained with your bank, towards salaries for ${fields.month}.`;
  for (const line of wrapToWidth(font, body, 10, M.right - M.left)) {
    page.drawText(line, { x: M.left, y, size: 10, font, color: INK });
    y -= 14;
  }
  y -= 10;

  // Employee table.
  const headH = 16;
  page.drawRectangle({ x: M.left, y: y - headH, width: M.right - M.left, height: headH, borderColor: RULE, borderWidth: 0.5 });
  for (const x of [COL.name, COL.account, COL.ifsc, COL.net]) {
    page.drawLine({ start: { x, y }, end: { x, y: y - headH }, thickness: 0.5, color: RULE });
  }
  const head: [string, number][] = [['Emp ID', COL.code], ['Employee Name', COL.name], ['Account No', COL.account], ['IFSC', COL.ifsc], ['Net (Rs)', COL.net]];
  for (const [label, x] of head) page.drawText(label, { x: x + 5, y: y - 12, size: 8, font: bold, color: INK });
  y -= headH;

  for (const e of fields.employees) {
    const h = 15;
    page.drawRectangle({ x: M.left, y: y - h, width: M.right - M.left, height: h, borderColor: RULE, borderWidth: 0.5 });
    for (const x of [COL.name, COL.account, COL.ifsc, COL.net]) {
      page.drawLine({ start: { x, y }, end: { x, y: y - h }, thickness: 0.5, color: RULE });
    }
    const vals: [string, number, number][] = [
      [e.code, COL.code, COL.name],
      [e.name, COL.name, COL.account],
      [e.accountNo, COL.account, COL.ifsc],
      [e.ifsc ?? '—', COL.ifsc, COL.net],
      [e.net, COL.net, COL.end],
    ];
    for (const [v, x0, x1] of vals) {
      let t = v;
      while (t.length > 1 && font.widthOfTextAtSize(t, 8) > x1 - x0 - 10) t = t.slice(0, -1);
      page.drawText(t, { x: x0 + 5, y: y - 11, size: 8, font, color: INK });
    }
    y -= h;
  }

  // Total row.
  const th = 16;
  page.drawRectangle({ x: M.left, y: y - th, width: M.right - M.left, height: th, borderColor: RULE, borderWidth: 0.5 });
  page.drawText(`Total (${fields.employees.length} employee${fields.employees.length === 1 ? '' : 's'})`, {
    x: COL.code + 5,
    y: y - 12,
    size: 8,
    font: bold,
    color: INK,
  });
  page.drawText(fields.totalAmount, { x: COL.net + 5, y: y - 12, size: 8, font: bold, color: INK });
  y -= th + 16;

  page.drawText('Kindly do the needful and confirm the credit.', { x: M.left, y, size: 10, font, color: INK });
  drawSignature(page, chrome, y - 22, { companyName: fields.companyName, note: settings.footerNote || undefined });
  return doc.save({ useObjectStreams: false });
}
