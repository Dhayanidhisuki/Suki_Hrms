/**
 * A one-person report on the company letterhead: a details block (label:
 * value in two columns) and titled table sections that page over as needed.
 * Used by the Learning card and the appraisal summary PDF.
 *
 * Pure renderer — plain fields in, bytes out.
 */

import { PDFDocument, type PDFPage } from 'pdf-lib';
import { INK, MUTED, M, PAGE, RULE, bodyBottom, bodyTop, drawLetterhead, paintBackground, pdfSafe, prepareChrome, textWidth, wrapToWidth } from '@/lib/letter-template';
import { stampDeterministicMetadata } from '@/lib/pdf-metadata';

export interface PdfTableColumn { label: string; /** Share of the row width (they are scaled to fit). */ width: number; align?: 'left' | 'right' }

export interface PdfSection {
  title: string;
  /** A line of text under the title (e.g. a score breakdown). */
  note?: string;
  /** Running text under the title, wrapped to the page width and paged over. */
  paragraphs?: string[];
  columns?: PdfTableColumn[];
  rows?: string[][];
  /** Shown when there are columns but no rows. */
  emptyText?: string;
}

export interface SectionedPdfInput {
  companyId?: number | null;
  companyName: string;
  title: string;
  date?: string;
  details: Array<[string, string | null | undefined]>;
  sections: PdfSection[];
  fileTitle?: string;
}

const SIZE = 8.5;
const ROW_H = 14;

function fit(font: Parameters<typeof textWidth>[0], text: string, size: number, max: number) {
  let t = pdfSafe(text);
  if (textWidth(font, t, size) <= max) return t;
  while (t.length > 1 && textWidth(font, `${t}…`, size) > max) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

export async function generateSectionedPdf(input: SectionedPdfInput): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  stampDeterministicMetadata(doc, { anchor: null, title: input.fileTitle ?? input.title });
  const chrome = await prepareChrome(doc, input.companyId ?? undefined);
  const { font, bold } = chrome;

  let page: PDFPage = doc.addPage([PAGE.width, PAGE.height]);
  let y = drawLetterhead(page, chrome, { companyName: input.companyName, title: input.title, date: input.date });
  const bottom = bodyBottom(chrome);
  const newPage = () => {
    page = doc.addPage([PAGE.width, PAGE.height]);
    paintBackground(page, chrome);
    y = bodyTop(chrome) - 10;
  };
  const room = (h: number) => { if (y - h < bottom) newPage(); };

  // Details — two columns of label: value.
  const shown = input.details.filter(([, v]) => v != null && v !== '');
  const half = (M.right - M.left) / 2;
  for (let i = 0; i < shown.length; i += 2) {
    for (const [j, [label, value]] of [shown[i], shown[i + 1]].filter(Boolean).entries()) {
      const x = M.left + j * half;
      const lab = pdfSafe(`${label}:`);
      page.drawText(lab, { x, y, size: 9.5, font: bold, color: INK });
      const vx = x + textWidth(bold, lab, 9.5) + 4;
      page.drawText(fit(font, String(value), 9.5, x + half - 12 - vx), { x: vx, y, size: 9.5, font, color: INK });
    }
    y -= 15;
  }
  y -= 8;

  const width = M.right - M.left;
  for (const s of input.sections) {
    room(ROW_H * 3);
    y -= 6;
    page.drawText(pdfSafe(s.title), { x: M.left, y, size: 10.5, font: bold, color: chrome.accent });
    y -= 6;
    page.drawLine({ start: { x: M.left, y }, end: { x: M.right, y }, thickness: 0.5, color: RULE });
    y -= 13;
    if (s.note) {
      page.drawText(fit(font, s.note, SIZE, width), { x: M.left, y, size: SIZE, font, color: MUTED });
      y -= ROW_H;
    }
    for (const para of s.paragraphs ?? []) {
      for (const line of wrapToWidth(font, para, 9.5, width)) {
        if (y - 13 < bottom) newPage();
        page.drawText(line, { x: M.left, y, size: 9.5, font, color: INK });
        y -= 13;
      }
      y -= 5;
    }
    if (!s.columns?.length) { y -= 4; continue; }

    const total = s.columns.reduce((a, c) => a + c.width, 0) || 1;
    const xs: number[] = [];
    let x = M.left;
    for (const c of s.columns) { xs.push(x); x += (c.width / total) * width; }
    const colW = (i: number) => (s.columns![i].width / total) * width - 6;
    const drawRow = (cells: string[], f: typeof font, color = INK) => {
      cells.forEach((cell, i) => {
        if (i >= s.columns!.length) return;
        const text = fit(f, cell ?? '', SIZE, colW(i));
        const cx = s.columns![i].align === 'right' ? xs[i] + colW(i) - textWidth(f, text, SIZE) : xs[i];
        page.drawText(text, { x: cx, y, size: SIZE, font: f, color });
      });
      y -= ROW_H;
    };
    const header = () => {
      drawRow(s.columns!.map((c) => c.label), bold, MUTED);
      page.drawLine({ start: { x: M.left, y: y + ROW_H - 4 }, end: { x: M.right, y: y + ROW_H - 4 }, thickness: 0.3, color: RULE });
    };
    header();
    if (!s.rows?.length) {
      page.drawText(pdfSafe(s.emptyText ?? 'None'), { x: M.left, y, size: SIZE, font, color: MUTED });
      y -= ROW_H;
    }
    for (const r of s.rows ?? []) {
      if (y - ROW_H < bottom) { newPage(); header(); }
      drawRow(r, font);
    }
    y -= 6;
  }

  return doc.save();
}
