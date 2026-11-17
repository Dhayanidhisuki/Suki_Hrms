/**
 * Editable letter template → PDF.
 *
 * Draws a LetterContent (src/lib/doc-templates/content.ts) on the company's
 * letterhead (letter-template.ts + Document Branding): each section's wording
 * — or the variant that matches the person — with {{placeholders}} filled from
 * HRMS, the locked blocks (salary table, joining documents, roles, signature,
 * acceptance slip, page break) drawn by the system, flowing over as many A4
 * pages as it needs, with the footer and "Page x of y" on every page.
 *
 * mode 'preview': a placeholder with no value prints as [Name] in amber so the
 * admin sees what is not mapped; 'issue': it prints nothing.
 */

import { PDFDocument, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { autoSourceFor } from '@/lib/document-placeholder-sources';
import { stampDeterministicMetadata } from '@/lib/pdf-metadata';
import type { DocBrand } from './branding';
import {
  INK, M, MUTED, PAGE, RULE,
  bodyBottom, bodyTop, drawFooter, drawLetterhead, drawRight, drawSignatureBlock, paintBackground, prepareChrome,
  SIGNATURE_BLOCK_HEIGHT, pdfSafe, textWidth, type LetterChrome,
} from '@/lib/letter-template';
import {
  parseBody, placeholderSource, resolveSections,
  type Block, type Inline, type LetterContent, type MatchContext,
} from './content';

const MISSING = rgb(0.72, 0.42, 0.04);
const BODY_SIZE = 10.5;
const LINE = 15;
const SALARY_ROW_H = 17;
/** Height of a salary table: header row + its rows + the gap after it. */
const salaryTableHeight = (rows: number) => SALARY_ROW_H * (rows + 1) + 8;

export type BlockData = {
  /** [name, monthly, yearly] rows — the offer's salary breakup. */
  salaryRows?: string[][];
  /** Joining documents from the Stage-wise Documents master. */
  documentList?: string[];
  /** Roles & responsibilities lines from the JD master. */
  roles?: string[];
};

export type RenderInput = {
  content: LetterContent;
  docType: string;
  /** The issuing company (its branding is loaded) or a branding already loaded (draft preview). */
  brand: number | DocBrand;
  /** HRMS values by source code (letterSourceValues). */
  values: Record<string, string>;
  match: MatchContext;
  referenceNo?: string;
  letterDate: string;
  companyName: string;
  data?: BlockData;
  mode: 'issue' | 'preview';
  /** Anchors the PDF metadata so a re-issue reproduces the same bytes. */
  anchor?: Date | null;
};

export type RenderResult = {
  pdf: Uint8Array;
  /** Placeholders that had no value. */
  missing: string[];
  /** The variant each section used (null = the section's own wording). */
  variants: { sectionId: string; heading: string; variant: string | null }[];
  /** Plain text of what was printed (greeting + sections, placeholders filled) — the issued letter's register copy. */
  text: string;
};

/** Helvetica draws WinAnsi only — the shared cleaner lives in letter-template.ts. */
export { pdfSafe };

type Run = { text: string; font: PDFFont; color: ReturnType<typeof rgb> };

class Flow {
  page!: PDFPage;
  y = 0;
  pages: PDFPage[] = [];
  constructor(private doc: PDFDocument, private chrome: LetterChrome) {}

  newPage(): void {
    this.page = this.doc.addPage([PAGE.width, PAGE.height]);
    this.pages.push(this.page);
    paintBackground(this.page, this.chrome);
    this.y = this.chrome.background ? bodyTop(this.chrome) : M.top;
  }

  /** Make room for `h` points, starting a new page when the current one is full. */
  need(h: number): void {
    if (this.y - h < bodyBottom(this.chrome)) this.newPage();
  }
}

export async function renderLetterContent(input: RenderInput): Promise<RenderResult> {
  const doc = await PDFDocument.create();
  stampDeterministicMetadata(doc, { anchor: input.anchor ?? null, title: `${input.content.title}${input.referenceNo ? ` — ${input.referenceNo}` : ''}` });
  const chrome = await prepareChrome(doc, input.brand);
  const flow = new Flow(doc, chrome);
  /** The writable height of a fresh page. */
  const pageRoom = () => (chrome.background ? bodyTop(chrome) : M.top) - bodyBottom(chrome);
  const missing = new Set<string>();
  const width = M.right - M.left;

  const valueOf = (name: string): { text: string; missing: boolean } => {
    const source = placeholderSource(name) ?? autoSourceFor(name, input.docType);
    const v = (input.values[source] ?? '').trim();
    if (v) return { text: v, missing: false };
    missing.add(name);
    return { text: input.mode === 'preview' ? `[${name}]` : '', missing: true };
  };

  const fontOf = (bold: boolean, italic: boolean) =>
    bold && italic ? chrome.boldItalic : bold ? chrome.bold : italic ? chrome.italic : chrome.font;

  /** Inline runs → styled words, wrapped to `maxWidth`. */
  const layout = (inlines: Inline[], size: number, maxWidth: number): Run[][] => {
    const words: (Run & { space: boolean })[] = [];
    // A space at the end of one run ("Dear ") belongs before the next run's first word.
    let pendingSpace = false;
    for (const inl of inlines) {
      const font = fontOf(inl.bold, inl.italic);
      let text = inl.text;
      let color = INK;
      if (inl.placeholder) {
        const v = valueOf(inl.placeholder);
        text = v.text;
        if (v.missing) color = MISSING;
      }
      text = pdfSafe(text);
      // Keep the space information so "**Name**," joins without a gap.
      const parts = text.split(/(\s+)/);
      for (const p of parts) {
        if (!p) continue;
        if (/^\s+$/.test(p)) { pendingSpace = true; continue; }
        words.push({ text: p, font, color, space: pendingSpace });
        pendingSpace = false;
      }
    }
    const lines: Run[][] = [];
    let line: Run[] = [];
    let w = 0;
    for (const word of words) {
      const spaceW = word.space && line.length ? textWidth(word.font, ' ', size) : 0;
      const ww = textWidth(word.font, word.text, size);
      if (line.length && w + spaceW + ww > maxWidth) {
        lines.push(line);
        line = [];
        w = 0;
      }
      const text = word.space && line.length ? ` ${word.text}` : word.text;
      line.push({ text, font: word.font, color: word.color });
      w += (line.length > 1 ? spaceW : 0) + ww;
    }
    if (line.length) lines.push(line);
    return lines;
  };

  const drawRuns = (runs: Run[], x: number, y: number, size: number) => {
    let cx = x;
    for (const r of runs) {
      flow.page.drawText(r.text, { x: cx, y, size, font: r.font, color: r.color });
      cx += textWidth(r.font, r.text, size);
    }
  };

  const paragraph = (inlines: Inline[], opts: { x?: number; size?: number; after?: number } = {}) => {
    const x = opts.x ?? M.left;
    const size = opts.size ?? BODY_SIZE;
    for (const runs of layout(inlines, size, M.right - x)) {
      flow.need(LINE);
      drawRuns(runs, x, flow.y, size);
      flow.y -= LINE;
    }
    flow.y -= opts.after ?? 6;
  };

  const bulletList = (items: Inline[][], ordered: boolean) => {
    items.forEach((item, i) => {
      const marker = ordered ? `${i + 1}.` : '•';
      const lines = layout(item, BODY_SIZE, width - 18);
      lines.forEach((runs, k) => {
        flow.need(LINE);
        if (k === 0) flow.page.drawText(marker, { x: M.left + 4, y: flow.y, size: BODY_SIZE, font: chrome.font, color: INK });
        drawRuns(runs, M.left + 18, flow.y, BODY_SIZE);
        flow.y -= LINE;
      });
      flow.y -= 2;
    });
    flow.y -= 4;
  };

  const plainItems = (lines: string[]): Inline[][] => lines.map((t) => [{ text: t, bold: false, italic: false }]);

  const salaryTable = (rows: string[][]) => {
    if (!rows.length) {
      if (input.mode === 'preview') paragraph([{ text: '[Salary table — filled from the offer CTC]', bold: false, italic: true }]);
      return;
    }
    const colX = [M.left + 6, M.left + width * 0.58, M.right - 6];
    const head = ['Particulars', 'Monthly', 'Yearly'];
    const rowH = SALARY_ROW_H;
    // Keep the table on one page when it fits on one; a longer one repeats its header row.
    flow.need(Math.min(salaryTableHeight(rows.length), pageRoom()));
    const drawRow = (cells: string[], bold: boolean, shade: boolean) => {
      const before = flow.pages.length;
      flow.need(rowH);
      if (flow.pages.length !== before && cells !== head) drawRow(head, true, true);
      if (shade) {
        flow.page.drawRectangle({ x: M.left, y: flow.y - 5, width, height: rowH, color: rgb(0.94, 0.95, 0.97) });
      }
      const font = bold ? chrome.bold : chrome.font;
      flow.page.drawText(pdfSafe(cells[0] ?? ''), { x: colX[0], y: flow.y, size: 9.5, font, color: INK });
      drawRight(flow.page, font, pdfSafe(cells[1] ?? ''), colX[1], flow.y, 9.5);
      drawRight(flow.page, font, pdfSafe(cells[2] ?? ''), colX[2], flow.y, 9.5);
      flow.page.drawLine({ start: { x: M.left, y: flow.y - 5 }, end: { x: M.right, y: flow.y - 5 }, thickness: 0.4, color: RULE });
      flow.y -= rowH;
    };
    drawRow(head, true, true);
    rows.forEach((r, i) => drawRow(r, /total|ctc/i.test(r[0] ?? '') && i === rows.length - 1, false));
    flow.y -= 8;
  };

  const acceptanceSlip = () => {
    flow.need(110);
    flow.page.drawLine({ start: { x: M.left, y: flow.y }, end: { x: M.right, y: flow.y }, thickness: 0.6, color: RULE, dashArray: [4, 3] });
    flow.y -= 20;
    flow.page.drawText('ACCEPTANCE', { x: M.left, y: flow.y, size: 10.5, font: chrome.bold, color: chrome.accent });
    flow.y -= 18;
    paragraph([{ text: 'I have read and understood the terms of this letter and accept them. I will join on the date stated above.', bold: false, italic: false }]);
    flow.y -= 18;
    const third = width / 3;
    ['Name', 'Signature', 'Date'].forEach((label, i) => {
      const x = M.left + third * i;
      flow.page.drawLine({ start: { x, y: flow.y + 10 }, end: { x: x + third - 20, y: flow.y + 10 }, thickness: 0.5, color: RULE });
      flow.page.drawText(label, { x, y: flow.y - 2, size: 8.5, font: chrome.font, color: MUTED });
    });
    flow.y -= 22;
  };

  let signed = false;
  const signature = () => {
    flow.need(SIGNATURE_BLOCK_HEIGHT);
    flow.y = drawSignatureBlock(flow.page, chrome, flow.y - 6, input.companyName);
    signed = true;
  };

  const drawBlock = (b: Block) => {
    if (b.type === 'p') return paragraph(b.inlines);
    if (b.type !== 'block') return bulletList(b.items, b.type === 'ol');
    switch (b.block) {
      case 'SALARY_TABLE': return salaryTable(input.data?.salaryRows ?? []);
      case 'DOCUMENT_LIST': {
        const docs = input.data?.documentList ?? [];
        if (docs.length) return bulletList(plainItems(docs), false);
        if (input.mode === 'preview') paragraph([{ text: '[Documents list — from Masters → Document Types → Stage-wise]', bold: false, italic: true }]);
        return;
      }
      case 'ROLES': {
        const roles = input.data?.roles ?? [];
        if (roles.length) return bulletList(plainItems(roles), false);
        if (input.mode === 'preview') paragraph([{ text: '[Roles — from the JD master for this designation]', bold: false, italic: true }]);
        return;
      }
      case 'ACCEPTANCE_SLIP': return acceptanceSlip();
      case 'SIGNATURE': return signature();
      case 'PAGE_BREAK': return flow.newPage();
    }
  };

  // First page: letterhead, title, Ref / Date.
  flow.page = doc.addPage([PAGE.width, PAGE.height]);
  flow.pages.push(flow.page);
  flow.y = drawLetterhead(flow.page, chrome, {
    companyName: input.companyName,
    title: input.content.title || 'Letter',
    referenceNo: input.content.showRefDate ? input.referenceNo ?? (input.mode === 'preview' ? 'Assigned on issue' : null) : null,
    date: input.content.showRefDate ? input.letterDate : null,
  });

  if (input.content.greeting.trim()) {
    paragraph(parseBodyInlines(input.content.greeting), { after: 10 });
  }

  const resolved = resolveSections(input.content, input.match);
  for (const { section, body } of resolved) {
    if (section.showHeading && section.heading) {
      // A heading stays with a salary table that opens its section.
      const first = parseBody(body)[0];
      const opensWithTable = first?.type === 'block' && first.block === 'SALARY_TABLE' && (input.data?.salaryRows?.length ?? 0) > 0;
      flow.need(LINE * 3 + (opensWithTable ? Math.min(salaryTableHeight(input.data!.salaryRows!.length), pageRoom() - LINE * 3) : 0));
      flow.y -= 4;
      flow.page.drawText(pdfSafe(section.heading), { x: M.left, y: flow.y, size: 11, font: chrome.bold, color: chrome.accent });
      flow.y -= LINE + 1;
    }
    for (const b of parseBody(body)) drawBlock(b);
  }

  if (input.content.showSignature && !signed) signature();

  // Footer and page numbers on every page.
  const total = flow.pages.length;
  flow.pages.forEach((p, i) => {
    // The page number sits in the footer's right-hand column, so a two-line note can't run into it.
    drawFooter(p, chrome, undefined, total > 1 ? `Page ${i + 1} of ${total}` : undefined);
  });

  // The same wording as plain text: placeholders filled, locked blocks and markup dropped.
  const plain = (s: string) =>
    s
      .replace(/\{\{\s*([^}]+?)\s*\}\}/g, (_, name: string) => valueOf(name).text)
      .replace(/\[\[[A-Z_]+\]\]/g, '')
      .replace(/\*\*|(?<!\w)\*|\*(?!\w)/g, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  const text = [input.content.greeting, ...resolved.map((r) => r.body)].map(plain).filter(Boolean).join('\n\n');

  return {
    pdf: await doc.save(),
    missing: [...missing],
    variants: resolved.map((r) => ({ sectionId: r.section.id, heading: r.section.heading, variant: r.variant?.label ?? null })),
    text,
  };
}

/** A one-line markup string (the greeting) → inline runs. */
function parseBodyInlines(text: string): Inline[] {
  const blocks = parseBody(text);
  const first = blocks.find((b) => b.type === 'p');
  return first && first.type === 'p' ? first.inlines : [];
}
