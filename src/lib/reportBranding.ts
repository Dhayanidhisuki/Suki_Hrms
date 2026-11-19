/**
 * The branded header and footer every report Excel file carries:
 *
 *   rows 1–4  client logo (left) · company name, address, report title,
 *             period / filters (centre) · small Suki logo (right, automatic)
 *   …data…
 *   footer    Prepared by · Checked by · Authorised Signatory (blank lines
 *             for pen signatures), then "This is a system generated report,
 *             generated on <time> by <user>".
 *
 * The company's details come from its branding (Document Branding → Mail
 * Branding → the Company record, see src/lib/doc-templates/branding.ts), so
 * no company is written into the code. The Suki logo is not configurable.
 *
 * Shared by the browser builder (src/lib/reportXlsx.ts) and the server one
 * (src/lib/payroll/incentiveWorkbook.ts): it only touches the exceljs
 * workbook / worksheet objects it is handed, and imports exceljs as a type.
 */

import type ExcelJS from 'exceljs';

export interface BrandImage {
  base64: string;
  extension: 'png' | 'jpeg';
  width: number;
  height: number;
}

export interface ReportBrand {
  name: string;
  address: string;
  /** "#RRGGBB" — the rule under the header. */
  accentColor: string;
  logo: BrandImage | null;
  /** The product mark, top right. Added by the system on every file. */
  sukiLogo: BrandImage | null;
  signatoryName: string;
  signatoryTitle: string;
  /** Name of the person who built the file; '' leaves "by …" out. */
  generatedBy: string;
}

/** Rows the header block takes. The table's header row follows a one-line gap. */
export const BRAND_HEADER_ROWS = 4;
/** Narrower sheets are widened to this so the logos never sit on the text. */
export const BRAND_MIN_WIDTH_PX = 640;

const INK = 'FF1F2937';
const MUTED = 'FF6B7280';
const ROW_HEIGHTS_PT = [24, 15, 20, 15];

/** Pixel size of a PNG or JPEG from its header bytes; null for anything else. */
export function imageSize(b: Uint8Array): { width: number; height: number; extension: 'png' | 'jpeg' } | null {
  if (b.length > 24 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
    const u32 = (o: number) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
    return { width: u32(16), height: u32(20), extension: 'png' };
  }
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    let o = 2;
    while (o + 9 < b.length) {
      if (b[o] !== 0xff) { o++; continue; }
      const marker = b[o + 1];
      // SOF0–SOF15 hold the frame size, except the DHT / JPG / DAC markers.
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { height: (b[o + 5] << 8) | b[o + 6], width: (b[o + 7] << 8) | b[o + 8], extension: 'jpeg' };
      }
      o += 2 + ((b[o + 2] << 8) | b[o + 3]);
    }
  }
  return null;
}

/** Excel column width (characters) → pixels, the way Excel draws it at 100 %. */
export const colPx = (width: number | undefined) => Math.round((width ?? 8.43) * 7 + 5);

function argb(hex: string, fallback: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  return m ? `FF${m[1].toUpperCase()}` : fallback;
}

function fit(img: BrandImage, maxW: number, maxH: number) {
  const k = Math.min(maxW / img.width, maxH / img.height, 1);
  return { width: Math.max(1, Math.round(img.width * k)), height: Math.max(1, Math.round(img.height * k)) };
}

/** Fractional column position whose left edge is `px` from the sheet's left. */
function colAt(px: number, widthsPx: number[]): number {
  let left = 0;
  for (let i = 0; i < widthsPx.length; i++) {
    if (px < left + widthsPx[i]) return i + (px - left) / widthsPx[i];
    left += widthsPx[i];
  }
  return widthsPx.length;
}

/**
 * Widen the columns (in place) so the sheet is at least BRAND_MIN_WIDTH_PX
 * across. Call before drawBrandHeader, after the content widths are set.
 */
export function widenForBrand(ws: ExcelJS.Worksheet, width: number): void {
  let total = 0;
  for (let i = 1; i <= width; i++) total += colPx(ws.getColumn(i).width);
  if (total >= BRAND_MIN_WIDTH_PX || width < 1) return;
  const k = BRAND_MIN_WIDTH_PX / total;
  for (let i = 1; i <= width; i++) {
    const col = ws.getColumn(i);
    // Scale the drawn pixels, then back to characters (colPx is width * 7 + 5).
    col.width = Math.ceil(((colPx(col.width) * k - 5) / 7) * 10) / 10;
  }
}

/** Rows 1–4: logos and the company / report lines. */
export function drawBrandHeader(
  wb: ExcelJS.Workbook,
  ws: ExcelJS.Worksheet,
  brand: ReportBrand,
  o: { width: number; title: string; subtitle?: string },
): void {
  const width = Math.max(1, o.width);
  const lines: { text: string; font: Partial<ExcelJS.Font> }[] = [
    { text: brand.name, font: { bold: true, size: 14, color: { argb: INK } } },
    { text: brand.address, font: { size: 9, color: { argb: MUTED } } },
    { text: o.title, font: { bold: true, size: 12, color: { argb: INK } } },
    { text: o.subtitle ?? '', font: { size: 9, color: { argb: MUTED } } },
  ];
  lines.forEach((line, i) => {
    const row = ws.getRow(i + 1);
    row.height = ROW_HEIGHTS_PT[i];
    const cell = row.getCell(1);
    cell.value = line.text;
    cell.font = line.font;
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: false };
    if (i === BRAND_HEADER_ROWS - 1) cell.border = { bottom: { style: 'medium', color: { argb: argb(brand.accentColor, INK) } } };
    if (width > 1) ws.mergeCells(i + 1, 1, i + 1, width);
  });

  const widthsPx = Array.from({ length: width }, (_, i) => colPx(ws.getColumn(i + 1).width));
  const totalPx = widthsPx.reduce((a, b) => a + b, 0);
  const bandPx = (ROW_HEIGHTS_PT.reduce((a, b) => a + b, 0) * 96) / 72;

  if (brand.logo) {
    const ext = fit(brand.logo, 130, bandPx - 10);
    const id = wb.addImage({ base64: brand.logo.base64, extension: brand.logo.extension });
    ws.addImage(id, { tl: { col: colAt(4, widthsPx), row: 0.15 }, ext, editAs: 'oneCell' });
  }
  if (brand.sukiLogo) {
    const ext = fit(brand.sukiLogo, 78, 26);
    const id = wb.addImage({ base64: brand.sukiLogo.base64, extension: brand.sukiLogo.extension });
    ws.addImage(id, { tl: { col: colAt(Math.max(0, totalPx - ext.width - 4), widthsPx), row: 0.15 }, ext, editAs: 'oneCell' });
  }
}

/**
 * Letterhead + signature footer for a sheet that was already filled from row 1
 * with plain addRow calls (header row first). Sizes unset columns from their
 * content, pushes the rows down under the brand block, styles the first row
 * as the table header and writes the footer under the last row.
 * Call once per sheet, after all rows are added.
 */
export function brandPlainSheet(
  wb: ExcelJS.Workbook,
  ws: ExcelJS.Worksheet,
  brand: ReportBrand,
  o: { title: string; subtitle?: string; headerRow?: boolean },
): void {
  const width = Math.max(1, ws.actualColumnCount || ws.columnCount);
  for (let i = 1; i <= width; i++) {
    const col = ws.getColumn(i);
    if (col.width) continue;
    let w = 8;
    col.eachCell({ includeEmpty: false }, (c) => {
      const v = c.value;
      const len = v instanceof Date ? 11 : typeof v === 'number' ? v.toLocaleString('en-US', { maximumFractionDigits: 2 }).length : String(v ?? '').length;
      if (len > w) w = len;
    });
    col.width = Math.min(w + 2, 45);
  }
  const lastRow = ws.rowCount;
  ws.spliceRows(1, 0, ...Array.from({ length: BRAND_HEADER_ROWS + 1 }, () => []));
  widenForBrand(ws, width);
  drawBrandHeader(wb, ws, brand, { width, title: o.title, subtitle: o.subtitle });

  if (o.headerRow !== false && lastRow > 0) {
    const hr = ws.getRow(BRAND_HEADER_ROWS + 2);
    for (let i = 1; i <= width; i++) {
      const cell = hr.getCell(i);
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
      cell.alignment = { vertical: 'middle', wrapText: true };
    }
  }
  drawBrandFooter(ws, brand, { afterRow: lastRow + BRAND_HEADER_ROWS + 1, width });
}

export function generatedAt(d = new Date()): string {
  return d.toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/**
 * The signature lines and the system-generated note, below the last data row.
 * Returns the last row it wrote.
 */
export function drawBrandFooter(ws: ExcelJS.Worksheet, brand: ReportBrand, o: { afterRow: number; width: number }): number {
  const width = Math.max(1, o.width);
  const line = { style: 'thin' as const, color: { argb: INK } };
  const labels = ['Prepared by', 'Checked by', brand.signatoryTitle || 'Authorised Signatory'];
  let r = o.afterRow + 2;

  const label = (row: number, from: number, span: number, text: string, bold: boolean, ruled: boolean) => {
    const cell = ws.getRow(row).getCell(from);
    cell.value = text;
    cell.font = { size: bold ? 10 : 9, bold, color: { argb: bold ? INK : MUTED } };
    cell.alignment = { horizontal: 'center', vertical: 'top' };
    if (ruled) cell.border = { top: line };
    if (span > 1) ws.mergeCells(row, from, row, from + span - 1);
  };

  if (width >= 3) {
    const seg = Math.floor(width / 3);
    const span = seg >= 3 ? seg - 1 : seg;
    const starts = [1, Math.floor((width - span) / 2) + 1, width - span + 1];
    ws.getRow(r).height = 40; // room to sign
    r++;
    labels.forEach((text, i) => label(r, starts[i], span, text, true, true));
    if (brand.signatoryName) {
      r++;
      label(r, starts[2], span, brand.signatoryName, false, false);
    }
  } else {
    // Too narrow for three side by side: one under the other.
    labels.forEach((text, i) => {
      ws.getRow(r).height = 34;
      r++;
      label(r, 1, width, i === 2 && brand.signatoryName ? `${text} (${brand.signatoryName})` : text, true, true);
      r++;
    });
    r--;
  }

  r += 2;
  const note = ws.getRow(r).getCell(1);
  note.value = `This is a system generated report, generated on ${generatedAt()}${brand.generatedBy ? ` by ${brand.generatedBy}` : ''}.`;
  note.font = { size: 9, italic: true, color: { argb: MUTED } };
  note.alignment = { horizontal: 'left', vertical: 'middle' };
  if (width > 1) ws.mergeCells(r, 1, r, width);
  return r;
}
