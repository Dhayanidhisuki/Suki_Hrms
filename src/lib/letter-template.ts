/**
 * Shared letterhead for every built-in generated PDF (HR letters, confirmation,
 * No Due form, bank letter, JD) — and the drawing primitives the editable
 * Document Templates renderer (src/lib/doc-templates/render.ts) builds on.
 *
 * Everything company-specific comes from the issuing company's Document
 * Branding (src/lib/doc-templates/branding.ts): logo, name and address block,
 * accent colour, signatory, signature, seal, footer and the optional
 * letterhead artwork. A generator that passes no company gets a plain
 * letterhead with no logo — never another company's mark. (Before 2026-11-14
 * every company's built-in letters carried the bundled KUN logo.)
 */

import {
  StandardFonts, rgb,
  type PDFDocument, type PDFEmbeddedPage, type PDFFont, type PDFImage, type PDFPage, type RGB,
} from 'pdf-lib';
import { getDocBrand, type DocBrand, type ImageBytes } from '@/lib/doc-templates/branding';

export const INK = rgb(0.13, 0.13, 0.13);
export const MUTED = rgb(0.38, 0.38, 0.38);
export const RULE = rgb(0.55, 0.55, 0.55);
export const ACCENT = rgb(0.12, 0.21, 0.45);

/** A4 portrait, with the margins the letters already used. */
export const PAGE = { width: 595.28, height: 841.89 };
export const M = { left: 56, right: 539, top: 800, bottom: 56 };

export type LetterChrome = {
  font: PDFFont;
  bold: PDFFont;
  italic: PDFFont;
  boldItalic: PDFFont;
  logo: PDFImage | null;
  /** Null when the generator passed no company. */
  brand: DocBrand | null;
  accent: RGB;
  signature: PDFImage | null;
  seal: PDFImage | null;
  /** The company's letterhead artwork, drawn behind every page. */
  background: { kind: 'page'; page: PDFEmbeddedPage } | { kind: 'image'; image: PDFImage } | null;
};

/** "#1F3673" → rgb(); a bad value gives the default accent. */
export function hexToRgb(hex: string | null | undefined): RGB {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec((hex ?? '').trim());
  if (!m) return ACCENT;
  let h = m[1];
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h, 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

async function embedImage(doc: PDFDocument, img: ImageBytes | null): Promise<PDFImage | null> {
  if (!img) return null;
  // A broken image must never stop a document being issued — it just prints without it.
  try {
    return img.type === 'png' ? await doc.embedPng(img.bytes) : await doc.embedJpg(img.bytes);
  } catch {
    return null;
  }
}

/**
 * Embed the fonts and the company's branding once per document.
 * `brandOrCompanyId`: the issuing company (its branding is loaded), a branding
 * already loaded (e.g. a draft for the preview), or nothing.
 */
export async function prepareChrome(doc: PDFDocument, brandOrCompanyId?: number | DocBrand | null): Promise<LetterChrome> {
  const [font, bold, italic, boldItalic] = await Promise.all([
    doc.embedFont(StandardFonts.Helvetica),
    doc.embedFont(StandardFonts.HelveticaBold),
    doc.embedFont(StandardFonts.HelveticaOblique),
    doc.embedFont(StandardFonts.HelveticaBoldOblique),
  ]);
  let brand: DocBrand | null = null;
  if (typeof brandOrCompanyId === 'number') {
    brand = await getDocBrand(brandOrCompanyId).catch(() => null);
  } else if (brandOrCompanyId) {
    brand = brandOrCompanyId;
  }

  let background: LetterChrome['background'] = null;
  if (brand?.letterhead) {
    try {
      if (brand.letterhead.type === 'pdf') {
        const [embedded] = await doc.embedPdf(brand.letterhead.bytes, [0]);
        background = { kind: 'page', page: embedded };
      } else {
        const image = await embedImage(doc, { bytes: brand.letterhead.bytes, type: brand.letterhead.type });
        background = image ? { kind: 'image', image } : null;
      }
    } catch {
      background = null;
    }
  }

  return {
    font, bold, italic, boldItalic,
    logo: await embedImage(doc, brand?.logo ?? null),
    brand,
    accent: brand ? hexToRgb(brand.accentColor) : ACCENT,
    signature: await embedImage(doc, brand?.signature ?? null),
    seal: await embedImage(doc, brand?.seal ?? null),
    background,
  };
}

/**
 * The issuing company's logo embedded in a document that draws its own
 * header (payslip, F&F statement). Null when the company has none — such a
 * document prints the company name only, never another company's logo.
 */
export async function embedCompanyLogo(doc: PDFDocument, companyId: number | null | undefined): Promise<PDFImage | null> {
  if (!companyId) return null;
  const brand = await getDocBrand(companyId).catch(() => null);
  return embedImage(doc, brand?.logo ?? null);
}

/** Draw the letterhead artwork behind the page (call first, before any text). */
export function paintBackground(page: PDFPage, chrome: LetterChrome): void {
  const bg = chrome.background;
  if (!bg) return;
  const { width, height } = page.getSize();
  if (bg.kind === 'page') page.drawPage(bg.page, { x: 0, y: 0, width, height });
  else page.drawImage(bg.image, { x: 0, y: 0, width, height });
}

/** The top of the writable area: below the letterhead band when artwork is uploaded. */
export function bodyTop(chrome: LetterChrome): number {
  return chrome.background && chrome.brand?.letterhead ? PAGE.height - chrome.brand.letterhead.topPt : M.top;
}

/** The bottom of the writable area, above the footer (or the artwork's bottom band). */
export function bodyBottom(chrome: LetterChrome): number {
  const footer = M.bottom + 30;
  return chrome.background && chrome.brand?.letterhead ? Math.max(footer, chrome.brand.letterhead.bottomPt + 30) : footer;
}

/**
 * Width of text as pdf-lib actually draws it. PDFFont.widthOfTextAtSize adds
 * kerning pairs, but drawText does not kern, so a word measured that way is
 * drawn wider than measured and the next word placed after it overlaps its
 * space ("Youwill"). Measuring glyph by glyph leaves the kerning out.
 */
export function textWidth(font: PDFFont, text: string, size: number): number {
  let w = 0;
  for (const ch of text) w += font.widthOfTextAtSize(ch, size);
  return w;
}

/**
 * Helvetica draws WinAnsi characters only; anything else makes pdf-lib throw
 * and the whole document fail. ₹ becomes "Rs.", dashes and spaces are
 * normalised, other characters (Tamil, emoji, arrows …) are dropped.
 */
export function pdfSafe(s: string): string {
  return s
    .replace(/₹\s?/g, 'Rs. ')
    .replace(/[‐-‒−]/g, '-')
    .replace(/[  ]/g, ' ')
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF–—‘’“”•…€™]/g, '');
}

/** Wrap on measured glyph width rather than character count, so lines fill the column evenly. */
export function wrapToWidth(font: PDFFont, text: string, size: number, maxWidth: number): string[] {
  text = pdfSafe(text ?? '');
  if (!text) return [];
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (textWidth(font, next, size) > maxWidth && cur) {
      lines.push(cur);
      cur = w;
    } else {
      cur = next;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

export function drawCentered(page: PDFPage, font: PDFFont, text: string, y: number, size: number, color = INK) {
  text = pdfSafe(text);
  const w = textWidth(font, text, size);
  page.drawText(text, { x: (M.left + M.right - w) / 2, y, size, font, color });
}

export function drawRight(page: PDFPage, font: PDFFont, text: string, rightX: number, y: number, size: number, color = INK) {
  text = pdfSafe(text);
  page.drawText(text, { x: rightX - textWidth(font, text, size), y, size, font, color });
}

/** drawText with unprintable characters removed. */
function drawSafe(page: PDFPage, text: string, opts: Parameters<PDFPage['drawText']>[1]) {
  page.drawText(pdfSafe(text), opts);
}

type LetterheadOpts = {
  companyName: string;
  companyAddress?: string | null;
  companyPhone?: string | null;
  companyEmail?: string | null;
  title: string;
  referenceNo?: string | null;
  date?: string | null;
};

/** The company block's lines: name, wrapped address, contact line. */
function companyLines(chrome: LetterChrome, opts: LetterheadOpts) {
  const { font, brand } = chrome;
  const name = brand?.name || opts.companyName;
  const address = brand ? brand.address || opts.companyAddress || '' : opts.companyAddress ?? '';
  const contactParts = brand
    ? [brand.phone || opts.companyPhone, brand.email || opts.companyEmail, brand.website]
    : [opts.companyPhone, opts.companyEmail];
  // A company with no address prints no address line rather than borrowing another's.
  const addressLines = wrapToWidth(font, address, 8, 300);
  const contact = contactParts.filter(Boolean).join('  ·  ');
  return { name, addressLines, contact, height: 15 + 12 * (addressLines.length + (contact ? 1 : 0)) };
}

/**
 * Logo on the left, company name, address and contact line right-aligned
 * beside it (Suki, 2026-12-05 — same as the payslip header), from `top` down.
 * Returns the y under the last line.
 */
function drawCompanyBlock(page: PDFPage, chrome: LetterChrome, opts: LetterheadOpts, top: number): number {
  const { font, bold, logo } = chrome;
  const { name, addressLines, contact, height } = companyLines(chrome, opts);
  let y = top;
  // Logo as tall as the company block (34–48pt), centred on it.
  let logoW = 0;
  if (logo) {
    const h = Math.min(48, Math.max(34, height - 4));
    logoW = Math.min((logo.width / logo.height) * h, 180);
    const logoH = (logoW / logo.width) * logo.height;
    page.drawImage(logo, { x: M.left, y: top - 2 - (height + logoH) / 2, width: logoW, height: logoH });
  }
  // The text never runs into the logo: the name shrinks to fit, lines are cut.
  const textW = M.right - M.left - (logoW ? logoW + 16 : 0);
  const safeName = pdfSafe(name);
  let nameSize = 15;
  while (nameSize > 10 && textWidth(bold, safeName, nameSize) > textW) nameSize -= 0.5;
  drawRight(page, bold, fitWidth(bold, safeName, nameSize, textW), M.right, y - 12, nameSize);
  for (const line of addressLines) {
    y -= 12;
    drawRight(page, font, fitWidth(font, line, 8, textW), M.right, y - 12, 8, MUTED);
  }
  if (contact) {
    y -= 12;
    drawRight(page, font, fitWidth(font, contact, 8, textW), M.right, y - 12, 8, MUTED);
  }
  return y;
}

/** `text` cut with "…" so it is at most `maxWidth` wide. */
function fitWidth(f: PDFFont, text: string, size: number, maxWidth: number): string {
  text = pdfSafe(text);
  if (textWidth(f, text, size) <= maxWidth) return text;
  while (text.length > 1 && textWidth(f, `${text}…`, size) > maxWidth) text = text.slice(0, -1);
  return `${text.trimEnd()}…`;
}

/**
 * How far below the letterhead's clear line the title's baseline sits: the
 * 12.5pt capitals (~9pt tall) plus a gap, so the title is printed on white.
 */
const TITLE_CLEARANCE = 20;

/**
 * Company block (over the letterhead artwork, when one is uploaded), the
 * document title and the Ref/Date row. Returns the y the body should start
 * at. The company's branding wins over the passed name/address, which are the
 * Company record's.
 *
 * With artwork, "Print the logo" (brand.showLogo) decides whether the logo
 * and company block print over the design's header band: on for a blank
 * design, off for one that already carries the company's name and logo.
 */
export function drawLetterhead(page: PDFPage, chrome: LetterChrome, opts: LetterheadOpts): number {
  const { font, bold, brand } = chrome;
  paintBackground(page, chrome);
  let y: number;

  if (chrome.background) {
    if (brand?.showLogo) {
      // Centred in the header band, above the body's clear line.
      const band = PAGE.height - bodyTop(chrome);
      const offset = Math.max(30, (band - 30 - companyLines(chrome, opts).height) / 2);
      drawCompanyBlock(page, chrome, opts, PAGE.height - offset);
    }
    // The body starts under the artwork's top band: the title's capitals sit
    // fully below the clear line (with a small gap), never on the band itself.
    y = bodyTop(chrome) + 26 - TITLE_CLEARANCE;
  } else {
    y = drawCompanyBlock(page, chrome, opts, M.top);
    y -= 26;
    page.drawLine({ start: { x: M.left, y }, end: { x: M.right, y }, thickness: 1, color: chrome.accent });
  }

  y -= 26;
  // The accent-coloured title only once the company has set its document branding.
  drawCentered(page, bold, opts.title.toUpperCase(), y, 12.5, brand?.configured ? chrome.accent : INK);

  y -= 8;
  page.drawLine({ start: { x: M.left, y: y - 4 }, end: { x: M.right, y: y - 4 }, thickness: 0.4, color: RULE });

  if (opts.referenceNo || opts.date) {
    y -= 20;
    if (opts.referenceNo) {
      drawSafe(page, `Ref: ${opts.referenceNo}`, { x: M.left, y, size: 9, font, color: MUTED });
    }
    if (opts.date) {
      drawRight(page, font, `Date: ${opts.date}`, M.right, y, 9, MUTED);
    }
  }

  return y - 26;
}

/** Height the signature block needs, so a renderer can move it to a new page. */
export const SIGNATURE_BLOCK_HEIGHT = 96;

/**
 * Signature block — "For <company>", the signature and seal images, the
 * signatory's name and title. Returns the y under the block.
 */
export function drawSignatureBlock(page: PDFPage, chrome: LetterChrome, y: number, companyName: string): number {
  const { font, bold, brand } = chrome;
  const name = brand?.name || companyName;
  drawSafe(page, `For ${name}`, { x: M.left, y, size: 10, font: bold, color: INK });

  if (chrome.signature) {
    const h = 34;
    const w = Math.min((chrome.signature.width / chrome.signature.height) * h, 150);
    page.drawImage(chrome.signature, { x: M.left, y: y - 44, width: w, height: (w / chrome.signature.width) * chrome.signature.height });
  }
  if (chrome.seal) {
    const s = 56;
    page.drawImage(chrome.seal, { x: M.left + 190, y: y - 62, width: s, height: (s / chrome.seal.width) * chrome.seal.height });
  }
  page.drawLine({ start: { x: M.left, y: y - 46 }, end: { x: M.left + 170, y: y - 46 }, thickness: 0.6, color: RULE });
  let lineY = y - 58;
  if (brand?.signatoryName) {
    drawSafe(page, brand.signatoryName, { x: M.left, y: lineY, size: 9.5, font: bold, color: INK });
    lineY -= 12;
  }
  drawSafe(page, brand?.signatoryTitle || 'Authorised Signatory', { x: M.left, y: lineY, size: 9, font, color: MUTED });
  return lineY - 14;
}

/**
 * The footer rule and note — wrapped to at most two lines — and the CIN /
 * website (only once the company has set its document branding) on the right.
 */
export function drawFooter(page: PDFPage, chrome: LetterChrome, note?: string, pageLabel?: string): void {
  const { font, brand } = chrome;
  const base = chrome.background && brand?.letterhead ? brand.letterhead.bottomPt + 4 : M.bottom + 4;
  if (brand && !brand.showFooter) {
    // No footer, but a multi-page document still says which page this is.
    if (pageLabel) drawRight(page, font, pageLabel, M.right, base, 7.5, MUTED);
    return;
  }
  const legal = brand?.configured && !chrome.background
    ? pdfSafe([brand.cin ? `CIN: ${brand.cin}` : '', brand.website].filter(Boolean).join('  ·  '))
    : '';
  // The right-hand column: CIN / website on the first line, the page label under it (or alone).
  const right = [legal, pageLabel ?? ''].filter(Boolean);
  const rightW = right.length ? Math.max(...right.map((r) => textWidth(font, r, 7.5))) + 16 : 0;
  const text = note ?? brand?.footerNote ?? 'This is a computer-generated document issued by the HR department.';
  const lines = wrapToWidth(font, text, 7.5, M.right - M.left - rightW).slice(0, 2);
  const top = base + (Math.max(lines.length, right.length) > 1 ? 9 : 0);
  page.drawLine({ start: { x: M.left, y: top + 12 }, end: { x: M.right, y: top + 12 }, thickness: 0.4, color: RULE });
  lines.forEach((line, i) => page.drawText(line, { x: M.left, y: top - i * 9, size: 7.5, font, color: MUTED }));
  right.forEach((r, i) => drawRight(page, font, r, M.right, top - i * 9, 7.5, MUTED));
}

/** Signature block plus the footer, pinned above the bottom margin (single-page built-in documents). */
export function drawSignature(
  page: PDFPage,
  chrome: LetterChrome,
  y: number,
  opts: { companyName: string; note?: string },
): void {
  // Keep the block on the page even when the body runs long.
  const blockY = Math.max(y, bodyBottom(chrome) + SIGNATURE_BLOCK_HEIGHT - 30);
  drawSignatureBlock(page, chrome, blockY, opts.companyName);
  drawFooter(page, chrome, opts.note);
}
