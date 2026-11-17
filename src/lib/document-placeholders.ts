/**
 * Fill a company's uploaded PDF template with values.
 *
 * A field in the template is one of:
 *   - a {{Placeholder}} typed into the design (found automatically);
 *   - a piece of sample text the admin marked (`match`, e.g. "Mr. Dhayanidhi");
 *   - an image the admin marked (`imageId`, e.g. the logo).
 *
 * Reading: pdfjs gives text positions (PDF points, origin bottom-left — the
 * same space pdf-lib draws in), and a server-side render of the page gives
 * the real colours behind and of the text. A line that carries a field is
 * reprinted from the first field to the line's end: the original there is
 * painted over in its own background colour and redrawn with the values in
 * the text's own colour and weight, so a longer or shorter value never
 * overlaps or leaves a gap.
 *
 * Server-only (pdfjs + pdf-lib + @napi-rs/canvas).
 */

import { createHash } from 'crypto';
import path from 'path';
import { readFile } from 'fs/promises';
import { PDFArray, PDFDict, PDFDocument, PDFName, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFObject, type PDFPage } from 'pdf-lib';
import { LOGO_SOURCE, placeholderKey, type TemplateField } from './document-placeholder-sources';
import { stampDeterministicMetadata } from './pdf-metadata';

const PLACEHOLDER_RE = /\{\{\s*([^{}]+?)\s*\}\}/g;
const RIGHT_MARGIN = 36;
/** A word this much darker than the page's typical word prints bold. */
const BOLD_INK_RATIO = 1.2;

type Glyph = { ch: string; x: number; end: number; bold: boolean; serif: boolean };

/** One line (or column of a line) of text on a page. */
export type TextLine = { id: string; page: number; y: number; size: number; text: string; glyphs: Glyph[] };

/** An image drawn on a page (e.g. the logo), in PDF points. */
export type ImageBox = { id: string; page: number; x: number; y: number; w: number; h: number };

type Raster = { width: number; height: number; scale: number; data: Uint8ClampedArray };

export type TemplateScan = {
  pages: { width: number; height: number }[];
  lines: TextLine[];
  images: ImageBox[];
  rasters: Raster[];
};

export type LogoInput = { bytes: Uint8Array; type: 'png' | 'jpg' };

// ── Reading ─────────────────────────────────────────────────────────────────

/**
 * Some design-tool exports (Figma via pdf-lib) write Type3 fonts whose
 * descriptor has no FontName; pdfjs then rejects the font and reads no text
 * at all. Give each such font a name — on a copy used only for reading.
 */
async function readableCopy(bytes: Uint8Array): Promise<Uint8Array> {
  try {
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
    let n = 0;
    for (const [, obj] of doc.context.enumerateIndirectObjects()) {
      if (!(obj instanceof PDFDict) || obj.get(PDFName.of('Type'))?.toString() !== '/Font') continue;
      const fd = doc.context.lookup(obj.get(PDFName.of('FontDescriptor')));
      if (fd instanceof PDFDict && !fd.get(PDFName.of('FontName'))) fd.set(PDFName.of('FontName'), PDFName.of(`HrmsFont${++n}`));
    }
    return n ? await doc.save() : bytes;
  } catch {
    return bytes;
  }
}

/** Standard-font metrics to spread a text run's width over its characters. */
let metrics: { sans: PDFFont; serif: PDFFont; sansBold: PDFFont; serifBold: PDFFont } | null = null;
async function loadMetrics() {
  if (!metrics) {
    const d = await PDFDocument.create();
    metrics = {
      sans: await d.embedFont(StandardFonts.Helvetica),
      serif: await d.embedFont(StandardFonts.TimesRoman),
      sansBold: await d.embedFont(StandardFonts.HelveticaBold),
      serifBold: await d.embedFont(StandardFonts.TimesRomanBold),
    };
  }
  return metrics;
}
const metricFont = (m: NonNullable<typeof metrics>, bold: boolean, serif: boolean) =>
  serif ? (bold ? m.serifBold : m.serif) : bold ? m.sansBold : m.sans;
const textWidth = (font: PDFFont, text: string) => [...text].reduce((sum, ch) => sum + charWidth(font, ch), 0);
function charWidth(font: PDFFont, ch: string): number {
  try {
    return font.widthOfTextAtSize(ch, 1) || 0.5;
  } catch {
    return 0.5;
  }
}

const multiply = (a: number[], b: number[]) => [
  a[0] * b[0] + a[2] * b[1],
  a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3],
  a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4],
  a[1] * b[4] + a[3] * b[5] + a[5],
];

const scanCache = new Map<string, TemplateScan>();

/** Text lines, images and a colour raster of every page (cached by content). */
export async function scanTemplate(bytes: Uint8Array): Promise<TemplateScan> {
  const hash = createHash('sha1').update(bytes).digest('hex');
  const cached = scanCache.get(hash);
  if (cached) return cached;

  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const { createCanvas } = await import('@napi-rs/canvas');
  const fonts = await loadMetrics();
  const doc = await pdfjs.getDocument({
    data: new Uint8Array(await readableCopy(bytes)),
    verbosity: 0,
    isEvalSupported: false,
    disableFontFace: true,
    useSystemFonts: false,
    // The 14 standard fonts (what values are printed in) — needed to render a filled page.
    standardFontDataUrl: path.join(process.cwd(), 'node_modules', 'pdfjs-dist', 'standard_fonts') + path.sep,
  }).promise;
  const scan: TemplateScan = { pages: [], lines: [], images: [], rasters: [] };
  try {
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const vp1 = page.getViewport({ scale: 1 });
      scan.pages.push({ width: vp1.width, height: vp1.height });

      // Images (logo etc.): walk the operator list tracking the transform.
      const ops = await page.getOperatorList();
      const stack: number[][] = [];
      let ctm = [1, 0, 0, 1, 0, 0];
      let imgN = 0;
      for (let i = 0; i < ops.fnArray.length; i++) {
        const fn = ops.fnArray[i];
        const args = ops.argsArray[i] as unknown[];
        if (fn === pdfjs.OPS.save) stack.push(ctm);
        else if (fn === pdfjs.OPS.restore) ctm = stack.pop() ?? [1, 0, 0, 1, 0, 0];
        else if (fn === pdfjs.OPS.transform) ctm = multiply(ctm, args as number[]);
        else if (fn === pdfjs.OPS.paintImageXObject || fn === pdfjs.OPS.paintInlineImageXObject) {
          const w = Math.hypot(ctm[0], ctm[1]);
          const h = Math.hypot(ctm[2], ctm[3]);
          const dupe = scan.images.some((b) => b.page === p - 1 && Math.abs(b.x - ctm[4]) < 1 && Math.abs(b.y - ctm[5]) < 1 && Math.abs(b.w - w) < 1);
          if (w > 8 && h > 8 && !dupe) scan.images.push({ id: `p${p - 1}-i${imgN++}`, page: p - 1, x: ctm[4], y: ctm[5], w, h });
        }
      }

      // Colour raster: backgrounds / text colours, and how heavy each font prints.
      const scale = 1.5;
      const vp = page.getViewport({ scale });
      const canvas = createCanvas(Math.ceil(vp.width), Math.ceil(vp.height));
      const ctx = canvas.getContext('2d');
      await page.render({ canvasContext: ctx as unknown as CanvasRenderingContext2D, viewport: vp }).promise;
      const raster: Raster = { width: canvas.width, height: canvas.height, scale, data: ctx.getImageData(0, 0, canvas.width, canvas.height).data };
      scan.rasters.push(raster);

      // A sharper render, used only to measure stroke widths (bold), then dropped.
      const fineScale = 4;
      const fineVp = page.getViewport({ scale: fineScale });
      const fineCanvas = createCanvas(Math.ceil(fineVp.width), Math.ceil(fineVp.height));
      const fineCtx = fineCanvas.getContext('2d');
      await page.render({ canvasContext: fineCtx as unknown as CanvasRenderingContext2D, viewport: fineVp }).promise;
      const fine: Raster = { width: fineCanvas.width, height: fineCanvas.height, scale: fineScale, data: fineCtx.getImageData(0, 0, fineCanvas.width, fineCanvas.height).data };

      const tc = await page.getTextContent();
      const raw = tc.items
        .filter((i): i is typeof i & { str: string; transform: number[]; width: number; height: number; fontName: string } => 'str' in i && !!i.str.trim())
        .map((i) => ({ ...i, str: i.str.replace(/[\r\n]+/g, '') }))
        .filter((i) => !!i.str.trim());

      // Bold by font name when the font has a real one.
      const boldFonts = new Set<string>();
      for (const id of Object.keys(tc.styles)) {
        try {
          const f = page.commonObjs.has(id) ? (page.commonObjs.get(id) as { name?: string; bold?: boolean } | null) : null;
          if (f?.bold || (f?.name && !/^HrmsFont/.test(f.name) && /bold|black|heavy|semibold/i.test(f.name))) boldFonts.add(id);
        } catch {
          // font not loaded
        }
      }

      type Item = { str: string; x: number; y: number; w: number; size: number; nominal: number; serif: boolean; fontBold: boolean; glyphs: Glyph[] };
      const items: Item[] = raw.map((i) => {
        const family = tc.styles[i.fontName]?.fontFamily ?? '';
        return {
          str: i.str,
          x: i.transform[4],
          y: i.transform[5],
          w: i.width,
          size: 0,
          nominal: Math.hypot(i.transform[2], i.transform[3]) || i.height || 11,
          serif: /serif/i.test(family) && !/sans/i.test(family),
          fontBold: boldFonts.has(i.fontName),
          glyphs: [],
        };
      });

      // Spread each run's width over its characters by standard-font metrics
      // (per-character weight), and take the size it really prints at.
      const spread = (it: Item) => {
        const chars = [...it.str];
        if (!it.glyphs.length) it.glyphs = chars.map((ch) => ({ ch, x: 0, end: 0, bold: it.fontBold, serif: it.serif }));
        const widths = it.glyphs.map((g) => charWidth(metricFont(fonts, g.bold, g.serif), g.ch));
        const total = widths.reduce((a, b) => a + b, 0) || 1;
        let at = it.x;
        it.glyphs.forEach((g, k) => {
          const w = (it.w * widths[k]) / total;
          g.x = at;
          g.end = at + w;
          at += w;
        });
        const measured = it.w / total;
        it.size = chars.length >= 3 && measured > 3 && measured < it.nominal * 1.3 ? measured : it.nominal;
      };
      // Runs too short to measure ("PF", "31") print at the size longer runs of the same nominal size measure.
      const sizeByNominal = (byNominal: Map<number, number[]>) => {
        for (const it of items) {
          if (it.str.length < 3) continue;
          const k = Math.round(it.nominal * 10);
          byNominal.set(k, [...(byNominal.get(k) ?? []), it.size]);
        }
        for (const it of items) {
          if (it.str.length >= 3) continue;
          const sizes = (byNominal.get(Math.round(it.nominal * 10)) ?? []).sort((x, y) => x - y);
          if (sizes.length) it.size = sizes[Math.floor(sizes.length / 2)];
        }
      };
      const settleSizes = () => sizeByNominal(new Map());
      items.forEach(spread);
      settleSizes();

      // Group into baselines, then split a baseline into columns at wide gaps.
      items.sort((a, b) => b.y - a.y || a.x - b.x);
      const baselines: Item[][] = [];
      for (const it of items) {
        const line = baselines.find((g) => Math.abs(g[0].y - it.y) < Math.max(2, it.size * 0.4));
        if (line) line.push(it);
        else baselines.push([it]);
      }
      const columns: Item[][] = [];
      for (const base of baselines) {
        base.sort((a, b) => a.x - b.x);
        let col = [base[0]];
        for (let i = 1; i < base.length; i++) {
          const prev = col[col.length - 1];
          if (base[i].x - (prev.x + prev.w) > Math.max(prev.size, base[i].size) * 2.5) {
            columns.push(col);
            col = [base[i]];
          } else col.push(base[i]);
        }
        columns.push(col);
      }
      const isGap = (prev: Item, it: Item) => it.x - (prev.x + prev.w) > it.size * 0.18;

      // Design-tool exports can mix weights inside one font (and split words
      // into single-letter runs), so weight is judged per word across runs by
      // stroke width: a word clearly heavier than the page's typical word is
      // bold. Short words follow the word next to them.
      type Word = { glyphs: Glyph[]; y: number; size: number; fontBold: boolean; ink: number | null; col: number };
      const words: Word[] = [];
      columns.forEach((c, ci) => {
        let cur: Word | null = null;
        c.forEach((it, k) => {
          if (k > 0 && isGap(c[k - 1], it)) cur = null;
          for (const g of it.glyphs) {
            if (g.ch === ' ') {
              cur = null;
              continue;
            }
            if (!cur) {
              cur = { glyphs: [], y: it.y, size: it.size, fontBold: it.fontBold, ink: null, col: ci };
              words.push(cur);
            }
            cur.glyphs.push(g);
          }
        });
      });
      for (const wd of words) {
        if (wd.glyphs.filter((g) => /[A-Za-z0-9]/.test(g.ch)).length < 3) continue;
        const x0 = wd.glyphs[0].x;
        const x1 = wd.glyphs[wd.glyphs.length - 1].end;
        // Stroke width: median length of dark horizontal runs across the
        // middle of the lowercase height, as a share of the font size.
        const { bg, fg } = boxColours(raster, vp1.height, x0, x1, wd.y - wd.size * 0.3, wd.y + wd.size * 0.95);
        // Ink = clearly closer to the text colour than to the background (works for light-on-dark and coloured text).
        const inkAt = Math.max(60, dist(fg, bg) * 0.55);
        const runs: number[] = [];
        for (const f of [0.2, 0.3, 0.4]) {
          const y = wd.y + wd.size * f;
          let run = 0;
          for (let x = x0 - 0.5; x < x1 + 0.5; x += 1 / fineScale) {
            if (dist(pixel(fine, vp1.height, x, y), bg) > inkAt) run++;
            else if (run) {
              runs.push(run);
              run = 0;
            }
          }
          if (run) runs.push(run);
        }
        runs.sort((a, b) => a - b);
        wd.ink = runs.length >= 3 ? runs[Math.floor(runs.length / 2)] / fineScale / wd.size : null;
      }
      const sorted = words.map((w) => w.ink).filter((v): v is number => v != null).sort((a, b) => a - b);
      const median = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
      const isBold = words.map((w) => w.fontBold || (w.ink != null && median > 0 && w.ink > median * BOLD_INK_RATIO));
      for (let n = 0; n < words.length; n++) {
        if (words[n].ink != null || words[n].fontBold) continue;
        const near = [n - 1, n + 1].find((k) => words[k] && words[k].ink != null && words[k].col === words[n].col);
        if (near != null) isBold[n] = isBold[near];
      }
      words.forEach((w, n) => w.glyphs.forEach((g) => (g.bold = isBold[n])));
      // A space takes the weight of the word before it.
      for (const it of items) it.glyphs.forEach((g, k) => g.ch === ' ' && k > 0 && (g.bold = it.glyphs[k - 1].bold));
      items.forEach(spread);
      settleSizes();

      let lineN = 0;
      for (const c of columns) {
        const glyphs: Glyph[] = [];
        for (const it of c) {
          const prev = glyphs[glyphs.length - 1];
          if (prev && it.x - prev.end > it.size * 0.18 && prev.ch !== ' ' && !it.str.startsWith(' ')) {
            glyphs.push({ ch: ' ', x: prev.end, end: it.x, bold: prev.bold, serif: prev.serif });
          }
          glyphs.push(...it.glyphs);
        }
        scan.lines.push({
          id: `p${p - 1}-l${lineN++}`,
          page: p - 1,
          y: c[0].y,
          size: c.reduce((a, i) => a + i.size * i.str.length, 0) / c.reduce((a, i) => a + i.str.length, 0),
          text: glyphs.map((g) => g.ch).join(''),
          glyphs,
        });
      }
    }
  } finally {
    await doc.destroy();
  }
  if (scanCache.size > 12) scanCache.delete(scanCache.keys().next().value!);
  scanCache.set(hash, scan);
  return scan;
}

/** The {{placeholders}} in a template, unique, in reading order. */
export function placeholdersIn(scan: TemplateScan): { key: string; label: string }[] {
  const seen = new Map<string, string>();
  for (const l of scan.lines) for (const m of l.text.matchAll(PLACEHOLDER_RE)) if (!seen.has(placeholderKey(m[1]))) seen.set(placeholderKey(m[1]), m[1].trim());
  return [...seen].map(([key, label]) => ({ key, label }));
}

export async function readPlaceholders(bytes: Uint8Array) {
  return placeholdersIn(await scanTemplate(bytes));
}

/** A page of the template as PNG (admin field marking). */
export async function renderTemplatePng(bytes: Uint8Array, pageIndex = 0): Promise<Buffer> {
  const scan = await scanTemplate(bytes);
  const r = scan.rasters[pageIndex];
  const { createCanvas } = await import('@napi-rs/canvas');
  const canvas = createCanvas(r.width, r.height);
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(r.width, r.height);
  img.data.set(r.data);
  ctx.putImageData(img, 0, 0);
  return canvas.toBuffer('image/png');
}

// ── Colours ────────────────────────────────────────────────────────────────

type RGB = [number, number, number];

function pixel(r: Raster, pageHeight: number, x: number, y: number): RGB {
  const px = Math.min(r.width - 1, Math.max(0, Math.round(x * r.scale)));
  const py = Math.min(r.height - 1, Math.max(0, Math.round((pageHeight - y) * r.scale)));
  const i = (py * r.width + px) * 4;
  return [r.data[i], r.data[i + 1], r.data[i + 2]];
}
const dist = (a: RGB, b: RGB) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);

/** Background (most common edge colour) and text colour (furthest from it) in a box. */
function boxColours(r: Raster, pageHeight: number, x0: number, x1: number, yBottom: number, yTop: number): { bg: RGB; fg: RGB } {
  const edge: RGB[] = [];
  const steps = Math.max(4, Math.round((x1 - x0) / 3));
  for (let i = 0; i <= steps; i++) {
    const x = x0 + ((x1 - x0) * i) / steps;
    edge.push(pixel(r, pageHeight, x, yBottom), pixel(r, pageHeight, x, yTop));
  }
  edge.push(pixel(r, pageHeight, x0 - 1.5, (yBottom + yTop) / 2), pixel(r, pageHeight, x1 + 1.5, (yBottom + yTop) / 2));
  const counts = new Map<string, { c: RGB; n: number }>();
  for (const c of edge) {
    const k = c.map((v) => v >> 3).join(',');
    const e = counts.get(k);
    if (e) e.n++;
    else counts.set(k, { c, n: 1 });
  }
  const bg = [...counts.values()].sort((a, b) => b.n - a.n)[0].c;

  let fg: RGB = bg[0] + bg[1] + bg[2] > 384 ? [26, 26, 31] : [255, 255, 255];
  let best = 0;
  const xs = Math.max(6, Math.round((x1 - x0) * 1.5));
  const ys = 6;
  for (let i = 0; i <= xs; i++) {
    for (let j = 1; j < ys; j++) {
      const c = pixel(r, pageHeight, x0 + ((x1 - x0) * i) / xs, yBottom + ((yTop - yBottom) * j) / ys);
      const d = dist(c, bg);
      if (d > best) {
        best = d;
        fg = c;
      }
    }
  }
  return { bg, fg };
}

const toRgb = (c: RGB) => rgb(c[0] / 255, c[1] / 255, c[2] / 255);

// ── Filling ────────────────────────────────────────────────────────────────

const liberationCache = new Map<boolean, Uint8Array | null>();
/** Liberation Sans (shipped with pdfjs-dist) embedded whole — null when unavailable. */
async function embedLiberation(doc: PDFDocument, bold: boolean): Promise<PDFFont | null> {
  try {
    if (!liberationCache.has(bold)) {
      const file = path.join(process.cwd(), 'node_modules', 'pdfjs-dist', 'standard_fonts', bold ? 'LiberationSans-Bold.ttf' : 'LiberationSans-Regular.ttf');
      liberationCache.set(bold, new Uint8Array(await readFile(file)));
    }
    const data = liberationCache.get(bold);
    if (!data) return null;
    const fontkit = await import('fontkit');
    doc.registerFontkit((fontkit as unknown as { default?: unknown }).default as never ?? (fontkit as never));
    // Subsetting needs pdf-lib's own fontkit fork; the full font works with fontkit 2.
    return await doc.embedFont(data, { subset: false });
  } catch {
    liberationCache.set(bold, null);
    return null;
  }
}

/** Swap what a font can't print (standard fonts only cover WinAnsi). */
function printable(font: PDFFont, text: string): string {
  const flat = text.replace(/[\r\n\t]+/g, ' ');
  // An embedded TrueType font (Liberation Sans) encodes a character it has no
  // glyph for without complaint and prints the empty .notdef box (e.g. ₹), so
  // ask the font itself; standard fonts throw instead, caught below.
  const glyphs = (font as unknown as { embedder?: { font?: { hasGlyphForCodePoint?: (cp: number) => boolean } } }).embedder?.font;
  const missing = (ch: string) => !!glyphs?.hasGlyphForCodePoint && !/\s/.test(ch) && !glyphs.hasGlyphForCodePoint(ch.codePointAt(0)!);
  const fits = (s: string) => {
    try {
      font.encodeText(s);
      font.widthOfTextAtSize(s, 10);
      return ![...s].some(missing);
    } catch {
      return false;
    }
  };
  if (fits(flat)) return flat;
  const swapped = flat.replace(/₹\s?/g, 'Rs. ');
  if (fits(swapped)) return swapped;
  return [...swapped].map((ch) => (fits(ch) ? ch : '?')).join('');
}

type Token = { start: number; end: number; field: TemplateField };

/** Where each field sits on a line: {{placeholders}} plus marked sample text. */
function tokensOf(line: TextLine, fields: TemplateField[]): Token[] {
  // A placeholder can be split into several fields (field.placeholder + lineIds / nth);
  // the most specific field that applies to this line and occurrence wins.
  const byPlaceholder = new Map<string, TemplateField[]>();
  for (const f of fields) {
    const k = f.placeholder ?? f.key;
    byPlaceholder.set(k, [...(byPlaceholder.get(k) ?? []), f]);
  }
  const specificity = (f: TemplateField) => (f.lineIds ? 2 : 0) + (f.nth ? 1 : 0);
  const tokens: Token[] = [];
  const seen = new Map<string, number>();
  for (const m of line.text.matchAll(PLACEHOLDER_RE)) {
    const k = placeholderKey(m[1]);
    const n = (seen.get(k) ?? 0) + 1;
    seen.set(k, n);
    const f = (byPlaceholder.get(k) ?? [])
      .filter((c) => (!c.lineIds || c.lineIds.includes(line.id)) && (!c.nth || c.nth === n))
      .sort((a, b) => specificity(b) - specificity(a))[0];
    if (f) tokens.push({ start: m.index!, end: m.index! + m[0].length, field: f });
  }
  // Longer sample texts first, so "… Pvt Ltd" wins over a shorter text it contains.
  const texts = fields
    .flatMap((f) => [f.match, ...(f.alsoMatch ?? [])].filter((m): m is string => !!m).map((m) => ({ f, m })))
    .filter(({ f }) => !f.lineIds || f.lineIds.includes(line.id))
    .sort((a, b) => b.m.length - a.m.length);
  for (const { f, m } of texts) {
    let from = 0;
    let n = 0;
    for (;;) {
      const at = line.text.indexOf(m, from);
      if (at < 0) break;
      const end = at + m.length;
      n++;
      if ((!f.nth || f.nth === n) && !tokens.some((t) => at < t.end && end > t.start)) tokens.push({ start: at, end, field: f });
      from = end;
    }
  }
  return tokens.sort((a, b) => a.start - b.start);
}

/**
 * Fill the template. `values` is keyed by field key; logo fields print `logo`
 * (left blank when there is none).
 */
const expandCache = new Map<string, Uint8Array>();

/**
 * The template with its page cut in three and re-assembled: the part above the
 * table stays, the part from the total row down moves `delta` points lower, and
 * the footer (below `cut`, a blank band above it) stays where it is. The gap
 * is where the extra table rows are drawn.
 */
async function expandTemplate(bytes: Uint8Array, fit: { top: number; bottom: number }, cut: number, delta: number): Promise<Uint8Array> {
  const key = createHash('sha1').update(bytes).update(`|${fit.top}|${fit.bottom}|${cut}|${delta}`).digest('hex');
  const cached = expandCache.get(key);
  if (cached) return cached;
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const page = doc.getPage(0);
  const { width: W, height: H } = page.getSize();
  // The page's own drawing is played three times, each clipped to its part and
  // the middle one shifted down. Placing the parts as embedded page copies
  // (embedPage / drawPage) is what this did before: Apple's PDF engine
  // (Preview, Mail, Safari) then drops header bands and labels of Figma-exported
  // designs (their transparency groups), though Chrome draws them.
  const raw = page.node.get(PDFName.of('Contents'));
  const original = raw instanceof PDFArray ? raw.asArray() : raw ? [raw] : [];
  const ops = (text: string) => doc.context.register(doc.context.flateStream(text));
  const n = (v: number) => (Math.round(v * 1000) / 1000).toString();
  const parts: PDFObject[] = [];
  const part = (y0: number, y1: number, dy: number) => {
    parts.push(ops(`q 0 ${n(y0)} ${n(W)} ${n(y1 - y0)} re W n 1 0 0 1 0 ${n(dy)} cm\n`), ...original, ops('\nQ\n'));
  };
  part(cut - delta, fit.bottom - delta, -delta); // the part between the cut and the table, moved down
  part(fit.top, H, 0); // above the table
  part(0, cut, 0); // last: it covers whatever the moved part reaches into
  page.node.set(PDFName.of('Contents'), doc.context.obj(parts));
  const out = await doc.save();
  if (expandCache.size > 12) expandCache.delete(expandCache.keys().next().value!);
  expandCache.set(key, out);
  return out;
}

/** The original scan's lines / images moved down with the part of the page they sit on. */
function movedScan(base: TemplateScan, rendered: TemplateScan, bottom: number, cut: number, delta: number): TemplateScan {
  const moves = (y: number) => y < bottom && y > cut;
  return {
    pages: rendered.pages,
    rasters: rendered.rasters,
    lines: base.lines.map((l) => (moves(l.y) ? { ...l, y: l.y - delta } : l)),
    images: base.images.map((i) => (moves(i.y) ? { ...i, y: i.y - delta } : i)),
  };
}

export async function fillTemplatePdf(
  bytes: Uint8Array,
  fields: TemplateField[],
  values: Record<string, string>,
  logo: LogoInput | null,
  /** Other images by field source, e.g. { 'pass.qr': … } — drawn into the field's image / area. */
  images: Record<string, LogoInput | null> = {},
  /** Fixed metadata so identical data gives identical bytes (archive de-duplication). */
  meta?: { anchor?: Date | null; title?: string }
): Promise<Uint8Array> {
  const scan0 = await scanTemplate(bytes);
  let scan = scan0;
  let work = bytes;

  // Tables that share a grid share one row count; a table with more rows than the
  // design has can grow the page (fit.grow) or be squeezed into its box (fit).
  const tableData = (f: TemplateField): string[][] => {
    try {
      const parsed = JSON.parse(values[f.key] ?? '[]');
      return Array.isArray(parsed) ? parsed.map((r) => (Array.isArray(r) ? r.map((c) => String(c ?? '')) : [])) : [];
    } catch {
      return [];
    }
  };
  const groupRows = new Map<string, number>();
  for (const f of fields) {
    if (!f.table?.rows.length || !f.table.fit) continue;
    groupRows.set(f.table.fit.group, Math.max(groupRows.get(f.table.fit.group) ?? 0, f.table.rows.length, tableData(f).length));
  }
  let expand: { group: string; delta: number; bottom: number } | null = null;
  for (const f of fields) {
    const fit = f.table?.fit;
    if (!f.table || !fit?.grow || expand) continue;
    const rows = groupRows.get(fit.group) ?? 0;
    const delta = Math.round(((rows - f.table.rows.length) * (fit.top - fit.bottom)) / f.table.rows.length * 100) / 100;
    if (delta > 0.5 && delta <= fit.grow.maxDelta) {
      work = await expandTemplate(bytes, fit, fit.grow.cut, delta);
      scan = movedScan(scan0, await scanTemplate(work), fit.bottom, fit.grow.cut, delta);
      expand = { group: fit.group, delta, bottom: fit.bottom };
    }
  }
  if (expand) {
    // Fields below the table move with the page.
    const e = expand;
    const cut = fields.find((f) => f.table?.fit?.grow)!.table!.fit!.grow!.cut;
    fields = fields.map((f) => (f.area && f.area.y < e.bottom && f.area.y > cut ? { ...f, area: { ...f.area, y: f.area.y - e.delta } } : f));
  }
  const doc = await PDFDocument.load(work, { ignoreEncryption: true });
  if (meta) stampDeterministicMetadata(doc, meta);
  const fontCache = new Map<string, PDFFont>();
  const fontFor = async (bold: boolean, serif: boolean) => {
    const name = serif ? (bold ? StandardFonts.TimesRomanBold : StandardFonts.TimesRoman) : bold ? 'sans-bold' : 'sans';
    if (!fontCache.has(name)) {
      if (name === 'sans' || name === 'sans-bold') {
        // An embedded font carries its widths, so every viewer spaces the text
        // exactly as measured here (standard fonts are drawn with each viewer's
        // own substitute metrics and can crowd the next word). Liberation Sans
        // is metric-compatible with Arial / Helvetica and has the rupee sign.
        const embedded = await embedLiberation(doc, name === 'sans-bold');
        fontCache.set(name, embedded ?? (await doc.embedFont(name === 'sans-bold' ? StandardFonts.HelveticaBold : StandardFonts.Helvetica)));
      } else fontCache.set(name, await doc.embedFont(name));
    }
    return fontCache.get(name)!;
  };
  let logoImage: PDFImage | null = null;
  if (logo) {
    try {
      logoImage = logo.type === 'png' ? await doc.embedPng(logo.bytes) : await doc.embedJpg(logo.bytes);
    } catch {
      logoImage = null;
    }
  }

  // Marked images (logo): paint over, then fit the logo inside the same box.
  // With no company logo uploaded the design's own image stays as it is.
  for (const f of fields) {
    if (!f.imageId || (f.source === LOGO_SOURCE && !logoImage)) continue;
    if (f.source !== LOGO_SOURCE) continue; // other images are drawn with the area / image fields below
    const marked = scan.images.find((i) => i.id === f.imageId);
    if (!marked) continue;
    // The same image in the same place on other pages (a letterhead logo) is replaced too.
    const boxes = scan.images.filter(
      (i) => Math.abs(i.x - marked.x) < 1 && Math.abs(i.y - marked.y) < 1 && Math.abs(i.w - marked.w) < 1 && Math.abs(i.h - marked.h) < 1
    );
    for (const box of boxes) {
      const page = doc.getPage(box.page);
      const { bg } = boxColours(scan.rasters[box.page], scan.pages[box.page].height, box.x, box.x + box.w, box.y - 1, box.y + box.h + 1);
      page.drawRectangle({ x: box.x - 1, y: box.y - 1, width: box.w + 2, height: box.h + 2, color: toRgb(bg) });
      if (f.source === LOGO_SOURCE && logoImage) drawContained(page, logoImage, box);
    }
  }

  for (const line of scan.lines) {
    const tokens = tokensOf(line, fields);
    if (!tokens.length) continue;
    const page = doc.getPage(line.page);
    const raster = scan.rasters[line.page];
    const pageHeight = scan.pages[line.page].height;
    const g = line.glyphs;
    // A line can join two columns of the design ("{{amount}}   ✓ Id & Address Proof"):
    // the cover and the reprint stop at the first column gap after the last value,
    // so the other column stays the design's own text.
    let stop = g.length;
    {
      // The gap is measured between visible characters (the scan may fill it with spaces).
      let lastEnd = g[tokens[tokens.length - 1].end - 1].end;
      let lastIdx = tokens[tokens.length - 1].end;
      for (let i = tokens[tokens.length - 1].end; i < g.length; i++) {
        if (!g[i].ch.trim()) continue;
        if (g[i].x - lastEnd > line.size * 1.5) {
          stop = lastIdx;
          break;
        }
        lastEnd = g[i].end;
        lastIdx = i + 1;
      }
    }
    // A right-aligned field inside a longer line ("Date: 01-Aug-2026" against the
    // right margin): the whole line is reprinted ending at the design's right
    // edge, so a longer value grows leftwards instead of shrinking.
    const wholeLine = tokens.length === 1 && tokens[0].start === 0 && tokens[0].end === stop;
    const rightLine = !wholeLine && tokens.some((t) => t.field.align === 'right');
    if (rightLine) stop = g.length;
    const from = rightLine ? 0 : tokens[0].start;
    const startX = g[from].x;
    const endX = g[stop - 1].end;
    const before = g[from - 1];
    const coverX = before && before.ch === ' ' ? (before.x + before.end) / 2 : startX - 0.6;
    const yBottom = line.y - line.size * 0.32;
    const yTop = line.y + line.size * 0.98;
    const { bg, fg } = boxColours(raster, pageHeight, startX, endX, yBottom, yTop);

    // Runs to reprint: literal text keeps its weight; a value takes the weight of the text it replaces.
    type Run = { text: string; bold: boolean; serif: boolean; color?: [number, number, number] } | { logo: true };
    const runs: Run[] = [];
    const pushText = (from: number, to: number) => {
      let i = from;
      while (i < to) {
        let j = i;
        while (j < to && g[j].bold === g[i].bold && g[j].serif === g[i].serif) j++;
        runs.push({ text: g.slice(i, j).map((x) => x.ch).join(''), bold: g[i].bold, serif: g[i].serif });
        i = j;
      }
    };
    let cursor = from;
    for (const t of tokens) {
      if (t.start > cursor) pushText(cursor, t.start);
      if (t.field.source === LOGO_SOURCE) runs.push({ logo: true });
      else {
        const v = values[t.field.key] ?? '';
        runs.push({ text: v ? `${t.field.prefix ?? ''}${v}${t.field.suffix ?? ''}` : '', bold: t.field.bold ?? g[t.start].bold, serif: g[t.start].serif, color: t.field.color });
      }
      cursor = t.end;
    }
    if (cursor < stop) pushText(cursor, stop);

    page.drawRectangle({ x: coverX, y: yBottom, width: endX - coverX + 0.8, height: yTop - yBottom, color: toRgb(bg) });

    const logoH = Math.min(Math.max(line.size * 3, 28), 64);
    const logoW = logoImage ? (logoImage.width / logoImage.height) * logoH : 0;
    const prepared = await Promise.all(
      runs.map(async (r) => ('logo' in r ? r : { ...r, font: await fontFor(r.bold, r.serif) }))
    );
    const texts = prepared.map((r) => ('logo' in r ? '' : printable(r.font, r.text)));
    const advance = (r: { font: PDFFont }, text: string, size: number) => r.font.widthOfTextAtSize(text, size);
    const widthAt = (size: number) =>
      prepared.reduce((sum, r, i) => sum + ('logo' in r ? (logoImage ? logoW + 4 : 0) : advance(r, texts[i], size)), 0);
    // Up to the next column when the line joins two, else to the page margin.
    const room = rightLine
      ? endX - RIGHT_MARGIN
      : (stop < g.length ? Math.max(g[stop].x - 4, endX) : Math.max(scan.pages[line.page].width - RIGHT_MARGIN, endX)) - startX;
    let size = line.size;
    while (size > 5 && widthAt(size) > room) size -= 0.25;

    // A value alone on its line (a table cell) can keep the original's right edge / centre.
    const only = wholeLine ? tokens[0].field.align : rightLine ? 'right' : undefined;
    const drawn = widthAt(size);
    let x = only === 'right' ? endX - drawn : only === 'center' ? (startX + endX) / 2 - drawn / 2 : startX;
    if (rightLine && x < startX) {
      // The grown line reaches further left than the design's: clear that part too.
      page.drawRectangle({ x: x - 0.6, y: yBottom, width: startX - x + 0.6, height: yTop - yBottom, color: toRgb(bg) });
    }
    for (let i = 0; i < prepared.length; i++) {
      const r = prepared[i];
      if ('logo' in r) {
        if (!logoImage) continue;
        page.drawImage(logoImage, { x, y: line.y - line.size * 0.25, width: logoW, height: logoH });
        x += logoW + 4;
        continue;
      }
      if (!texts[i]) continue;
      page.drawText(texts[i], { x, y: line.y, size, font: r.font, color: toRgb(r.color ?? fg) });
      x += advance(r, texts[i], size);
    }
  }

  // Tables: sample rows are slots; more rows are redrawn closer together inside the
  // table box (fit) or, failing that, continue on added pages.
  const lineById = new Map(scan.lines.map((l) => [l.id, l]));
  for (const f of fields) {
    if (!f.table || !f.table.rows.length) continue;
    const data = tableData(f);
    const slots = f.table.rows;
    const cols = Math.max(...slots.map((r) => r.length));
    // Each column is styled after its first sample cell (size, weight, colour, x).
    const proto = Array.from({ length: cols }, (_, c) => {
      const line = slots.map((r) => lineById.get(r[c] ?? '')).find(Boolean);
      if (!line) return null;
      const r = scan0.rasters[line.page];
      const ph = scan0.pages[line.page].height;
      const x0 = line.glyphs[0].x;
      const x1 = line.glyphs[line.glyphs.length - 1].end;
      return { line, x0, x1, fg: boxColours(r, ph, x0, x1, line.y - line.size * 0.32, line.y + line.size * 0.98).fg };
    });
    const colRight = (c: number) => {
      const next = proto.slice(c + 1).find(Boolean);
      return next ? next.x0 - 6 : scan.pages[proto[c]!.line.page].width - RIGHT_MARGIN;
    };
    const rowY = (r: number) => slots[r].map((id) => lineById.get(id)).find(Boolean)?.y;
    const pitch = slots.length > 1 && rowY(0) != null && rowY(1) != null ? rowY(0)! - rowY(1)! : (proto.find(Boolean)?.line.size ?? 11) * 2;

    const drawCell = async (page: PDFPage, c: number, text: string, y: number, header = false, sizeCap = Infinity) => {
      const p = proto[c];
      if (!p || !text) return;
      const font = await fontFor(header || p.line.glyphs[0].bold, p.line.glyphs[0].serif);
      const clean = printable(font, text);
      const right = f.table!.aligns?.[c] === 'right';
      // A right-aligned cell may grow leftwards into the free half of the gap before it
      // (a wider amount than the sample's, e.g. "13,693" in a "5,602" slot, keeps its size).
      const prev = proto.slice(0, c).reverse().find(Boolean);
      const leftEdge = right && prev ? Math.min(p.x0, (prev.x1 + p.x0) / 2) : p.x0;
      const max = (right ? p.x1 - leftEdge : colRight(c) - p.x0);
      let size = Math.min(p.line.size, sizeCap);
      while (size > 5 && font.widthOfTextAtSize(clean, size) > Math.max(max, 20)) size -= 0.25;
      const w = font.widthOfTextAtSize(clean, size);
      // field.color: the design's sample cells can be grey placeholders — values print in this colour instead.
      page.drawText(clean, { x: right ? p.x1 - w : p.x0, y, size, font, color: header ? rgb(0.1, 0.1, 0.12) : toRgb(f.color ?? p.fg) });
    };

    // Fit mode: more rows than the design has, and a known table box — redraw the rows
    // inside the box at a smaller row height so the page stays exactly the template.
    const fit = f.table.fit;
    const fitRows = fit ? groupRows.get(fit.group) ?? 0 : 0;
    const maxFit = fit ? fit.maxRows ?? Math.floor((fit.top - fit.bottom) / 9.5) : 0;
    const grown = !!fit && !!expand && expand.group === fit.group;
    const fitted = !!fit && (grown || (fitRows > slots.length && fitRows <= maxFit));
    if (fitted && fit) {
      const first = lineById.get(slots[0].find((id) => lineById.has(id)) ?? '');
      const pg = doc.getPage(first?.page ?? 0);
      // Colours come from the original design (the grown page is blank where the sample rows were).
      const raster = scan0.rasters[first?.page ?? 0];
      const pageH = scan0.pages[first?.page ?? 0].height;
      // Grown: the box extends downward at the design's own row height; squeezed: rows share the box.
      const boxBottom = grown ? fit.bottom - expand!.delta : fit.bottom;
      const top = fit.top - 0.4;
      const bottom = boxBottom + 0.4;
      const rowH = (fit.top - boxBottom) / fitRows;
      // Colours from the design: row backgrounds (1st / 2nd row) and the horizontal border.
      const midX = (fit.cols[0] + fit.cols[1]) / 2;
      const slotH = (fit.top - fit.bottom) / slots.length;
      const bg1 = pixel(raster, pageH, midX, fit.top - slotH * 0.5);
      const bg2 = pixel(raster, pageH, midX, fit.top - slotH * 1.5);
      // The design's line colours: the darkest pixel around the first row border / first vertical border.
      const darkest = (pts: [number, number][]) => pts.map(([x, y]) => pixel(raster, pageH, x, y)).sort((a, b) => a[0] + a[1] + a[2] - (b[0] + b[1] + b[2]))[0];
      const border = darkest([-1.5, -1, -0.5, 0, 0.5, 1, 1.5].map((d) => [midX, fit.top - slotH + d] as [number, number]));
      const vBorder = darkest([-1.5, -1, -0.5, 0, 0.5, 1, 1.5].map((d) => [fit.cols[1] + d, fit.top - slotH * 0.5] as [number, number]));
      // Cover the whole interior (old row lines and their stubs on the vertical borders too)…
      for (let c = 0; c < fit.cols.length - 1; c++) {
        for (let r = 0; r < fitRows; r++) {
          const yTop = Math.min(top, fit.top - r * rowH);
          const yBot = Math.max(bottom, fit.top - (r + 1) * rowH);
          pg.drawRectangle({ x: fit.cols[c] - 0.6, y: yBot, width: fit.cols[c + 1] - fit.cols[c] + 1.2, height: yTop - yBot, color: toRgb(r % 2 === 0 ? bg1 : bg2) });
        }
      }
      // …then redraw the vertical borders and the row lines at the new row height.
      for (const x of fit.cols) pg.drawLine({ start: { x, y: bottom }, end: { x, y: top }, thickness: 0.9, color: toRgb(vBorder) });
      for (let r = 1; r < fitRows; r++) {
        const y = fit.top - r * rowH;
        pg.drawLine({ start: { x: fit.cols[0], y }, end: { x: fit.cols[fit.cols.length - 1], y }, thickness: 0.8, color: toRgb(border) });
      }
      for (let r = 0; r < data.length; r++) {
        const y = fit.top - (r + 0.5) * rowH - (rowH * 0.58) * 0.33;
        for (let c = 0; c < cols; c++) await drawCell(pg, c, data[r]?.[c] ?? '', y, false, grown ? Infinity : rowH * 0.58);
      }
    }

    for (let r = 0; r < (fitted ? 0 : slots.length); r++) {
      const y = rowY(r);
      if (y == null) continue;
      const pageIndex = slots[r].map((id) => lineById.get(id)).find(Boolean)!.page;
      const page = doc.getPage(pageIndex);
      for (let c = 0; c < cols; c++) {
        const line = lineById.get(slots[r][c] ?? '');
        if (line) {
          const x0 = line.glyphs[0].x;
          const x1 = line.glyphs[line.glyphs.length - 1].end;
          const { bg } = boxColours(scan.rasters[line.page], scan.pages[line.page].height, x0, x1, line.y - line.size * 0.32, line.y + line.size * 0.98);
          page.drawRectangle({ x: x0 - 0.6, y: line.y - line.size * 0.32, width: x1 - x0 + 1.2, height: line.size * 1.3, color: toRgb(bg) });
        }
        await drawCell(page, c, data[r]?.[c] ?? '', y);
      }
    }

    // Rows that don't fit the design's sample rows: continuation pages.
    const rest = fitted ? [] : data.slice(slots.length);
    if (rest.length) {
      const first = proto.find(Boolean)!;
      const { width, height } = scan.pages[first.line.page];
      const titleFont = await fontFor(true, false);
      let page: PDFPage | null = null;
      let y = 0;
      const newPage = async () => {
        page = doc.addPage([width, height]);
        y = height - 60;
        page.drawText(printable(titleFont, `${f.label} (continued)`), { x: first.x0, y, size: 12, font: titleFont, color: rgb(0.1, 0.1, 0.12) });
        y -= 30;
        for (let c = 0; c < cols; c++) {
          const h = lineById.get(f.table!.header?.[c] ?? '');
          if (h) await drawCell(page, c, h.text, y, true);
        }
        y -= Math.max(pitch, 16);
      };
      await newPage();
      for (const row of rest) {
        if (y < 60) await newPage();
        for (let c = 0; c < cols; c++) await drawCell(page!, c, row[c] ?? '', y);
        y -= Math.max(pitch, 16);
      }
    }
  }

  // Area fields: wrapped text in a blank box, shrunk until it fits — or an image (e.g. a QR code).
  for (const f of fields) {
    if (!f.area || f.source === LOGO_SOURCE) continue;
    const areaImage = images[f.source];
    if (areaImage) {
      const page = doc.getPage(Math.min(f.area.page, doc.getPageCount() - 1));
      const { bg } = boxColours(scan.rasters[f.area.page], scan.pages[f.area.page].height, f.area.x, f.area.x + f.area.w, f.area.y - f.area.h, f.area.y);
      page.drawRectangle({ x: f.area.x, y: f.area.y - f.area.h, width: f.area.w, height: f.area.h, color: toRgb(bg) });
      try {
        const img = areaImage.type === 'png' ? await doc.embedPng(areaImage.bytes) : await doc.embedJpg(areaImage.bytes);
        drawContained(page, img, { x: f.area.x, y: f.area.y - f.area.h, w: f.area.w, h: f.area.h });
      } catch {
        // unreadable image — the box stays blank
      }
      continue;
    }
    const text = values[f.key] ?? '';
    if (!text.trim() || f.area.page >= doc.getPageCount()) continue;
    const page = doc.getPage(f.area.page);
    const font = await fontFor(false, false);
    const clean = printable(font, text.replace(/\r?\n/g, '\u0001')).replace(/\u0001/g, '\n');
    let size = f.area.size ?? 11;
    let lines = wrapText(font, clean, size, f.area.w);
    while (size > 6 && lines.length * size * 1.5 > f.area.h) {
      size -= 0.25;
      lines = wrapText(font, clean, size, f.area.w);
    }
    let y = f.area.y - size;
    for (const l of lines) {
      if (l) page.drawText(l, { x: f.area.x, y, size, font, color: rgb(0.17, 0.17, 0.2) });
      y -= size * 1.5;
    }
  }
  return doc.save();
}

/** Wrap text (paragraphs on "\n") to a width with a standard font. */
function wrapText(font: PDFFont, text: string, size: number, width: number): string[] {
  const out: string[] = [];
  for (const para of text.split(/\r?\n/)) {
    if (!para.trim()) {
      out.push('');
      continue;
    }
    let line = '';
    for (const word of para.split(/\s+/)) {
      const next = line ? `${line} ${word}` : word;
      if (line && font.widthOfTextAtSize(next, size) > width) {
        out.push(line);
        line = word;
      } else line = next;
    }
    if (line) out.push(line);
  }
  return out;
}

function drawContained(page: PDFPage, img: PDFImage, box: { x: number; y: number; w: number; h: number }) {
  const ratio = Math.min(box.w / img.width, box.h / img.height);
  const w = img.width * ratio;
  const h = img.height * ratio;
  page.drawImage(img, { x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, width: w, height: h });
}

/** Logo bytes → the image type pdf-lib can embed, by magic number. */
export function logoTypeOf(bytes: Uint8Array): 'png' | 'jpg' | null {
  if (bytes.length > 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'png';
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
  return null;
}
