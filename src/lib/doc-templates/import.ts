/**
 * Uploaded document (.docx or PDF) → editable letter content.
 *
 * Word (.docx, best): converted with mammoth — headings start sections, bold /
 * italic / lists / tables are kept; a table that looks like a salary breakup
 * becomes the locked [[SALARY_TABLE]] block, other tables become lines.
 * PDF: the text is read (scanTemplate) line by line; the letterhead above the
 * title and the footer band are left out, short bold lines start sections.
 * Both are a starting point — the admin reviews and edits before publishing.
 */

import mammoth from 'mammoth';
import { autoSourceFor, MANUAL_SOURCE } from '@/lib/document-placeholder-sources';
import { scanTemplate } from '@/lib/document-placeholders';
import {
  defaultContent, newId, placeholderSource, placeholdersIn,
  type DocSection, type LetterContent,
} from './content';

export const IMPORT_MAX_BYTES = 10 * 1024 * 1024;

export type ImportReport = {
  content: LetterContent;
  sections: number;
  placeholders: { name: string; source: string | null }[];
  salaryTable: boolean;
  skippedLines: number;
  warnings: string[];
};

export type ImportKind = 'docx' | 'pdf';

export function importKindOf(fileName: string, bytes: Uint8Array): ImportKind | null {
  if (bytes.length > 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46) return 'pdf';
  // .docx is a zip ("PK\x03\x04").
  if (bytes.length > 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && /\.docx$/i.test(fileName)) return 'docx';
  return null;
}

/* ------------------------------------------------------------------ shared */

const SALARY_WORDS = /\b(basic|hra|house rent|ctc|cost to company|gross|special allowance|conveyance|monthly|annual|yearly)\b/i;
const TITLE_WORDS = /\b(letter|order|certificate|notice|offer|appointment|relieving|confirmation|promotion|increment|transfer|bonafide|warning)\b/i;

/** "OFFER LETTER" → "Offer Letter". */
const titleCase = (s: string) => s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(/\s+/g, ' ').trim();

type Para = { text: string; heading: boolean };

/**
 * Paragraphs → title, greeting and sections. `keepBeforeTitle`: text above the
 * title (an addressee block in a Word file) becomes an "Addressee" section
 * instead of being dropped; a PDF's lines above the title are its letterhead.
 */
function assemble(docType: string, paras: Para[], warnings: string[], keepBeforeTitle = false): LetterContent {
  const base = defaultContent(docType);
  const content: LetterContent = base.kind === 'LETTER'
    ? { ...base, greeting: '', sections: [] }
    : { v: 1, kind: 'LETTER', title: '', greeting: '', sections: [], showRefDate: true, showSignature: true };

  let i = 0;
  // The title: the first short line that names a letter (often in capitals).
  const titleAt = paras.findIndex((p, k) => k < 12 && p.text.length <= 60 && TITLE_WORDS.test(p.text));
  if (titleAt >= 0) {
    content.title = titleCase(paras[titleAt].text.replace(/[*_]/g, ''));
    i = titleAt + 1;
  } else if (!content.title) {
    content.title = 'Letter';
  }

  let current: DocSection | null = null;
  const start = (heading: string, showHeading: boolean) => {
    current = { id: newId('s'), heading: heading || `Section ${content.sections.length + 1}`, showHeading, body: '', variants: [] };
    content.sections.push(current);
  };
  if (keepBeforeTitle && titleAt > 0) {
    const above = paras.slice(0, titleAt).map((p) => p.text.trim()).filter(Boolean);
    if (above.length) {
      start('Addressee', false);
      current!.body = above.join('\n\n');
      warnings.push('Text above the title was kept as an “Addressee” section — delete it if it is your letterhead.');
    }
  }
  for (; i < paras.length; i++) {
    const p = paras[i];
    const text = p.text.trim();
    if (!text) continue;
    if (!content.greeting && !content.sections.length && /^dear\b/i.test(text.replace(/[*_]/g, ''))) {
      content.greeting = text;
      continue;
    }
    // Ref / Date lines are printed by the system.
    if (/^(ref(erence)?\s*(no)?|date)\s*[:.-]/i.test(text.replace(/[*_]/g, '')) && text.length < 80) continue;
    if (p.heading) {
      start(text.replace(/^\*\*|\*\*$/g, '').replace(/[:.]$/, ''), true);
      continue;
    }
    if (!current) start('Opening', false);
    current!.body += (current!.body ? '\n\n' : '') + text;
  }
  if (!content.sections.length) {
    warnings.push('No text was found in the document — the ready-made wording is shown instead.');
    const fallback = defaultContent(docType);
    return fallback.kind === 'LETTER' ? fallback : content;
  }
  // The signature line in the source ("For <Company>", "Authorised Signatory") is drawn by the system.
  const last = content.sections[content.sections.length - 1];
  last.body = last.body.replace(/\n\n(?:\*\*)?(?:yours (?:sincerely|faithfully|truly),?|thanking you,?|regards,?)[\s\S]*$/i, '').trim();
  return content;
}

function report(docType: string, content: LetterContent, salaryTable: boolean, skippedLines: number, warnings: string[]): ImportReport {
  const names = new Set<string>();
  if (content.greeting) placeholdersIn(content.greeting).forEach((n) => names.add(n));
  for (const s of content.sections) placeholdersIn(s.body).forEach((n) => names.add(n));
  const placeholders = [...names].map((name) => {
    const own = placeholderSource(name);
    const auto = own ?? autoSourceFor(name, docType);
    return { name, source: auto === MANUAL_SOURCE ? null : auto };
  });
  return { content, sections: content.sections.length, placeholders, salaryTable, skippedLines, warnings };
}

/* ------------------------------------------------------------------ Word */

const decode = (s: string) =>
  s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");

/** Inline HTML (strong / em / br) → markup text. */
function inlineText(html: string): string {
  return decode(
    html
      .replace(/<br\s*\/?>/gi, ' ')
      .replace(/<(strong|b)>\s*/gi, '**').replace(/\s*<\/(strong|b)>/gi, '**')
      .replace(/<(em|i)>\s*/gi, '*').replace(/\s*<\/(em|i)>/gi, '*')
      .replace(/<[^>]+>/g, '')
  )
    .replace(/\*\*\*\*/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Every list item (at any depth) → its own <p> starting "- " or "n. ", in
 * document order; the list tags themselves are removed. Tables are left as
 * they are (list items inside a table cell stay in the cell).
 */
export function flattenLists(html: string): string {
  const stack: { ordered: boolean; n: number }[] = [];
  let out = '';
  let last = 0;
  const tag = /<(\/?)(ul|ol|li)\b[^>]*>/gi;
  for (let m = tag.exec(html); m; m = tag.exec(html)) {
    out += html.slice(last, m.index);
    last = tag.lastIndex;
    const closing = m[1] === '/';
    const name = m[2].toLowerCase();
    if (name === 'ul' || name === 'ol') {
      if (closing) stack.pop();
      else stack.push({ ordered: name === 'ol', n: 0 });
    } else if (!closing) {
      // A nested list inside an item ends that item's paragraph first.
      const top = stack[stack.length - 1];
      if (top) top.n++;
      out += `</p><p>${top?.ordered ? `${top.n}.` : '-'} `;
    } else {
      out += '</p>';
    }
  }
  out += html.slice(last);
  // The "</p>" opened before the first item and empty paragraphs left behind.
  return out.replace(/<p>\s*<\/p>/g, '').replace(/^<\/p>/, '');
}

export async function importDocx(docType: string, bytes: Uint8Array): Promise<ImportReport> {
  const warnings: string[] = [];
  const { value: html, messages } = await mammoth.convertToHtml({ buffer: Buffer.from(bytes) });
  if (messages.some((m) => m.type === 'error')) warnings.push('Parts of the Word file could not be read — check the text below.');

  const paras: Para[] = [];
  let salaryTable = false;
  // Top-level blocks in document order. Lists are flattened first (nested lists
  // can't be matched by a regex), so no item is lost.
  const re = /<(h[1-6]|p|ul|ol|table)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  for (const m of flattenLists(html).matchAll(re)) {
    const tag = m[1].toLowerCase();
    const inner = m[2];
    if (tag.startsWith('h')) {
      paras.push({ text: inlineText(inner).replace(/\*\*/g, ''), heading: true });
    } else if (tag === 'p') {
      const text = inlineText(inner);
      // A short paragraph that is bold as a whole reads as a heading.
      const wholeBold = /^\*\*[^*]+\*\*:?$/.test(text) && text.length <= 70 && !/\{\{/.test(text);
      paras.push({ text: wholeBold ? text.replace(/\*\*/g, '').replace(/:$/, '') : text, heading: wholeBold && !TITLE_WORDS.test(text) });
    } else if (tag === 'ul' || tag === 'ol') {
      const items = [...inner.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)].map((li, k) => `${tag === 'ol' ? `${k + 1}.` : '-'} ${inlineText(li[1])}`);
      if (items.length) paras.push({ text: items.join('\n'), heading: false });
    } else if (tag === 'table') {
      const rows = [...inner.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map((tr) =>
        [...tr[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) => inlineText(c[1]).replace(/\*\*/g, ''))
      );
      const flat = rows.map((r) => r.join(' ')).join(' ');
      if (!salaryTable && SALARY_WORDS.test(flat) && /\d|\{\{/.test(flat)) {
        salaryTable = true;
        paras.push({ text: '[[SALARY_TABLE]]', heading: false });
      } else {
        const lines = rows.map((r) => r.filter(Boolean).join(' — ')).filter(Boolean);
        if (lines.length) paras.push({ text: lines.map((l) => `- ${l}`).join('\n'), heading: false });
      }
    }
  }
  const content = assemble(docType, mergeBullets(paras), warnings, true);
  return report(docType, content, salaryTable, 0, warnings);
}

/* ------------------------------------------------------------------ PDF */

export async function importPdf(docType: string, bytes: Uint8Array): Promise<ImportReport> {
  const warnings: string[] = [];
  const scan = await scanTemplate(bytes);
  if (!scan.lines.length) {
    warnings.push('This PDF has no readable text (it may be a scanned image). Start from the ready-made wording, or upload the Word file.');
  }
  const pageH = (p: number) => scan.pages[p - 1]?.height ?? 842;
  const lines = [...scan.lines]
    .filter((l) => l.text.trim())
    .sort((a, b) => a.page - b.page || b.y - a.y || (a.glyphs[0]?.x ?? 0) - (b.glyphs[0]?.x ?? 0));

  // Letterhead: lines on page 1 above the title (when the title is in the top third).
  const titleLine = lines.find((l) => l.page === 1 && l.text.trim().length <= 60 && TITLE_WORDS.test(l.text) && l.y > pageH(1) * 0.6);
  let skipped = 0;
  // Lines the system prints itself on every letter: the signature block, page
  // numbers, the footer note, CIN / Ref / Date rows.
  const SYSTEM_LINE = /^(for\s+.{2,80}$|authori[sz]ed\s+signatory|signature$|page\s+\d+\s+of\s+\d+|this is a computer[- ]generated|cin\s*[:.-]|(ref|reference)\s*(no)?\s*[:.-]|date\s*[:.-])/i;
  const kept = lines.filter((l) => {
    const top = l.page === 1 && titleLine && l.y > titleLine.y + 1;
    const footer = l.y < pageH(l.page) * 0.09;
    const system = SYSTEM_LINE.test(l.text.trim());
    if (top || footer || system) skipped++;
    return !(top || footer || system);
  });

  const paras: Para[] = [];
  let buf: string[] = [];
  let prev: (typeof kept)[number] | null = null;
  let salaryTable = false;
  const flush = () => {
    if (buf.length) paras.push({ text: buf.join(' ').replace(/\s+/g, ' ').trim(), heading: false });
    buf = [];
  };
  for (const l of kept) {
    const text = l.text.replace(/\s+/g, ' ').trim();
    const bold = l.glyphs.length > 0 && l.glyphs.filter((g) => g.ch.trim()).every((g) => g.bold);
    const gap = prev && prev.page === l.page ? prev.y - l.y : Infinity;
    const isBullet = /^[•\-–*○▪●]\s*/.test(text);
    // Salary rows: a line with a salary word and two or more amounts.
    // A salary row: short, not a sentence, a salary word and two or more amounts
    // ("Basic 15,000 1,80,000"). "Your annual CTC of Rs 6,00,000 is effective …" stays text.
    const isSalaryRow =
      text.split(/\s+/).length <= 8 && !/[.:]$/.test(text) && SALARY_WORDS.test(text) && (text.match(/\d[\d,]*(\.\d+)?/g)?.length ?? 0) >= 2;
    if (isSalaryRow) {
      if (!salaryTable) {
        flush();
        paras.push({ text: '[[SALARY_TABLE]]', heading: false });
        salaryTable = true;
      }
      prev = l;
      continue;
    }
    if (bold && text.length <= 60 && !isBullet && !/\{\{/.test(text) && l !== titleLine) {
      flush();
      paras.push({ text, heading: !TITLE_WORDS.test(text) || paras.length > 0 });
      prev = l;
      continue;
    }
    if (isBullet) {
      flush();
      paras.push({ text: `- ${text.replace(/^[•\-–*○▪●]\s*/, '')}`, heading: false });
      prev = l;
      continue;
    }
    // A new paragraph after a gap of more than ~1.6 lines.
    if (gap > l.size * 1.9) flush();
    // A continuation of the previous bullet.
    if (!buf.length && paras.length && paras[paras.length - 1].text.startsWith('- ') && gap <= l.size * 1.9) {
      paras[paras.length - 1].text += ` ${text}`;
    } else {
      buf.push(text);
    }
    prev = l;
  }
  flush();
  if (titleLine) paras.unshift({ text: titleLine.text.trim(), heading: false });
  if (skipped) warnings.push(`${skipped} line(s) of letterhead and footer were left out — upload your letterhead design under Branding to keep that look.`);
  const content = assemble(docType, mergeBullets(paras), warnings);
  return report(docType, content, salaryTable, skipped, warnings);
}

/** Consecutive bullet paragraphs → one list block. */
function mergeBullets(paras: Para[]): Para[] {
  const out: Para[] = [];
  for (const p of paras) {
    const last = out[out.length - 1];
    const isItem = (t: string) => /^(?:- |\d+\. )/.test(t);
    if (last && !last.heading && !p.heading && isItem(last.text) && isItem(p.text)) last.text += `\n${p.text}`;
    else out.push({ ...p });
  }
  return out;
}

export async function importDocument(docType: string, fileName: string, bytes: Uint8Array): Promise<ImportReport | { error: string }> {
  if (bytes.length > IMPORT_MAX_BYTES) return { error: 'File is too large (max 10 MB)' };
  const kind = importKindOf(fileName, bytes);
  if (!kind) return { error: 'Upload a Word (.docx) or PDF file' };
  try {
    return kind === 'docx' ? await importDocx(docType, bytes) : await importPdf(docType, bytes);
  } catch {
    return { error: 'The file could not be read — it may be damaged or password-protected' };
  }
}
