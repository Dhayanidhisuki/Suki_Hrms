/**
 * Formatted Excel (.xlsx) export for reports — the "neat" file a user opens
 * and reads straight away, instead of a raw CSV:
 *
 *   Report title / period / generated-on lines
 *   Bold, coloured header row (frozen, with filters, repeated on every printed page)
 *   Amounts as real numbers with thousands separators, dates as dates,
 *   codes / account numbers kept as text (no lost leading zeros)
 *   Zebra rows, thin borders, sized columns, bold TOTAL rows
 *   Landscape, fit-to-width printing with page numbers
 *
 * Works from either a report endpoint's existing `format=csv` output (so no
 * API route changes) or rows a page already holds. Runs in the browser; the
 * exceljs library is loaded only when a file is actually built.
 */

import { saveBlob } from './downloadUrl';
import { chipColor } from './chipColor';
import { BRAND_HEADER_ROWS, drawBrandFooter, drawBrandHeader, widenForBrand } from './reportBranding';
import { getReportBrand } from './reportBrandingClient';

export type Cell = string | number | null | undefined;

export interface ReportXlsxMeta {
  /** Report name — first line of the sheet and the sheet tab name. */
  title: string;
  /** Period / filter line under the title, e.g. "November 2026". */
  subtitle?: string;
  /** Fallback file name, used only when there is no title. */
  fileName?: string;
  /** Filters picked on screen — named in the file name and listed under the title. */
  filters?: ActiveFilter[];
  /**
   * For files built from a report endpoint's CSV (which ignores the on-screen
   * dropdowns): keep only the rows of the employees shown on screen.
   */
  match?: RowMatch;
  /**
   * For files built from a report endpoint's CSV whose route does not read
   * `?cols=`: arrange the parsed columns like the table on screen (drop hidden
   * columns, follow a moved order) — pass `useReportExportOrder().table`.
   */
  arrange?: (headers: string[], rows: string[][]) => { headers: string[]; rows: string[][] };
  /** Per-column overrides: fixed width (characters) and centred cells — e.g. one narrow column per day. */
  columns?: ({ width?: number; center?: boolean; numFmt?: string } | undefined)[];
  /**
   * Per-cell colour for data rows (not TOTAL / section rows), e.g. an attendance code. Hex "#RRGGBB".
   * `row` is the whole data row, for sheets where a cell's meaning depends on another column.
   */
  cellStyle?: (col: number, value: Cell, row: Cell[]) => { fill?: string; color?: string; bold?: boolean } | null | undefined;
}

export interface ActiveFilter {
  label: string;
  value: string;
}

export interface RowMatch {
  /** Employee codes of every row the page loaded. */
  all: Set<string>;
  /** Employee codes of the rows shown after filtering. */
  keep: Set<string>;
}

/** The identifiers a report row may carry. */
const CODE_KEYS = ['employeeCode', 'oldEmployeeCode', 'code', 'empCode', 'empId', 'employeeId'] as const;

function codesOf(rows: readonly unknown[]): Set<string> {
  const out = new Set<string>();
  for (const r of rows) {
    if (!r || typeof r !== 'object') continue;
    for (const k of CODE_KEYS) {
      const v = (r as Record<string, unknown>)[k];
      if (typeof v === 'string' && v.trim()) out.add(v.trim());
      else if (typeof v === 'number') out.add(String(v));
    }
  }
  return out;
}

/**
 * The `match` for a page whose table is filtered on screen: undefined when
 * nothing is filtered out (the file is the whole report anyway).
 */
export function exportMatch(allRows: readonly unknown[], shownRows: readonly unknown[]): RowMatch | undefined {
  if (shownRows.length >= allRows.length) return undefined;
  return { all: codesOf(allRows), keep: codesOf(shownRows) };
}

/**
 * Keep only the CSV rows of the employees shown on screen. The employee-code
 * column is found by its values (whichever column best matches the page's
 * codes), so it works whatever the column is called. A TOTAL row is re-added
 * with the kept rows' sums. Returns null when no code column can be found —
 * the caller then exports the whole report and does not claim the filters.
 */
function applyMatch(header: string[], rows: string[][], match: RowMatch): string[][] | null {
  const data = rows.filter((r) => !isTotalLabel(r[0]) && r.some((c) => c.trim() !== ''));
  if (!data.length) return rows;
  let best = -1;
  let bestHits = 0;
  for (let i = 0; i < header.length; i++) {
    const hits = data.filter((r) => match.all.has((r[i] ?? '').trim())).length;
    if (hits > bestHits) { best = i; bestHits = hits; }
  }
  if (best < 0 || bestHits < data.length * 0.5) return null;
  const kept = data.filter((r) => match.keep.has((r[best] ?? '').trim()));
  const hadTotal = rows.some((r) => isTotalLabel(r[0]));
  if (!hadTotal || !kept.length) return kept;
  const total: string[] = header.map((_, i) => {
    if (i === 0) return 'TOTAL';
    const vals = kept.map((r) => (r[i] ?? '').trim()).filter((v) => v !== '');
    if (!vals.length || !vals.every((v) => NUM.test(v)) || i === best) return '';
    const sum = vals.reduce((a, v) => a + Number(v), 0);
    return vals.some((v) => v.includes('.')) ? sum.toFixed(2) : String(sum);
  });
  return [...kept, total];
}

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

// ── CSV parsing (RFC 4180: quotes, doubled quotes, newlines in quotes) ──────
export function parseCsv(text: string): string[][] {
  const s = text.replace(/^﻿/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) {
      if (ch === '"') {
        if (s[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && s[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  // Drop trailing empty lines.
  while (rows.length && rows[rows.length - 1].every((c) => c.trim() === '')) rows.pop();
  return rows;
}

// ── Column typing ──────────────────────────────────────────────────────────
type ColKind = 'text' | 'money' | 'int' | 'percent' | 'date';

/** Headers whose values are identifiers — keep as text even when all digits. */
const TEXT_HEADER = /(code|\bid\b|emp\s*id|uan|\bpan\b|ifsc|account|a\/c|acct|mobile|phone|contact|aadha?r|pin\s*code|pincode|\bip\b|esi\s*no|esic\s*no|pf\s*no|\bref\b|voucher|cheque|mrn|\byear\b|\bfy\b|\bay\b)/i;
/** Headers that hold money — two decimals with separators. */
const MONEY_HEADER = /(amount|amt|gross|\bnet\b|salary|\bpay\b|payable|basic|\bctc\b|\bda\b|hra|\bpf\b|\besi|\btds\b|\bpt\b|\blwf\b|earn|deduct|bonus|arrear|cost|budget|actual|variance|incentive|wage|allowance|reimburse|share|contribution|tax|loan|advance|recover|value|rate|₹|\brs\b|inr|total|balance|debit|credit|\bdr\b|\bcr\b|lop\s*amt|ot\s*amt)/i;

/** Headers that are always member identifiers, whatever else they mention. */
const ID_HEADER = /(\buan\b|member\s*id|\bip\s*(no|number)\b|esic?\s*(no|number)\b|pf\s*(no|number)\b)/i;

const NUM = /^-?\d+(\.\d+)?$/;
const PCT = /^-?\d+(\.\d+)?\s*%$/;
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?Z?)?$/;

function isTotalLabel(v: Cell): boolean {
  return typeof v === 'string' && /^\s*(grand\s+)?totals?\b/i.test(v);
}

function kindOf(header: string, values: string[]): ColKind {
  const vals = values.map((v) => v.trim()).filter((v) => v !== '' && v !== '-' && v !== '—');
  if (!vals.length) return 'text';
  if (vals.every((v) => ISO_DATE.test(v))) return 'date';
  if (vals.every((v) => PCT.test(v))) return 'percent';
  if (vals.every((v) => NUM.test(v))) {
    // Member identifiers stay text even when the heading also names a scheme
    // ("UAN No(PF)" would otherwise read as a PF amount: 102,375,185,771.00).
    if (ID_HEADER.test(header)) return 'text';
    if (TEXT_HEADER.test(header) && !MONEY_HEADER.test(header)) return 'text';
    // Leading zeros or very long digit strings are identifiers, not numbers.
    if (vals.some((v) => /^-?0\d/.test(v) || v.replace(/[-.]/g, '').length > 13)) return 'text';
    if (MONEY_HEADER.test(header) || vals.some((v) => v.includes('.'))) return 'money';
    return 'int';
  }
  return 'text';
}

function convert(kind: ColKind, raw: Cell): string | number | Date | null {
  if (raw == null) return null;
  if (typeof raw === 'number') return raw;
  const v = raw.trim();
  if (v === '') return null;
  switch (kind) {
    case 'money':
    case 'int':
      return NUM.test(v) ? Number(v) : raw;
    case 'percent':
      return PCT.test(v) ? Number(v.replace('%', '')) / 100 : raw;
    case 'date': {
      const m = v.match(ISO_DATE);
      return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : raw;
    }
    default:
      return raw;
  }
}

const NUM_FMT: Record<ColKind, string | undefined> = {
  money: '#,##0.00;[Red]-#,##0.00',
  int: '#,##0;[Red]-#,##0',
  percent: '0.00%',
  date: 'dd-mmm-yyyy',
  text: undefined,
};

// ── Colours (match the app's blue primary) ────────────────────────────────
const C = {
  headerFill: 'FF1E3A8A',
  headerText: 'FFFFFFFF',
  zebra: 'FFF5F8FD',
  border: 'FFD7DEEA',
  totalFill: 'FFE8EEFB',
  title: 'FF0F172A',
  muted: 'FF64748B',
};

/** Department / Designation: same per-value colour as the screen's <ValueChip>. */
const CATEGORY_COLOR_HEADER = /\b(department|designation)\b/i;

function hexRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

/** Opaque ARGB for a cell's font colour. */
function colorArgb(hex: string): string {
  const [r, g, b] = hexRgb(hex);
  return `FF${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

/** Light tint of the colour mixed with white, for a cell's fill — `amount` is how much colour shows through. */
function tintArgb(hex: string, amount: number): string {
  const [r, g, b] = hexRgb(hex);
  const mix = (c: number) => Math.round(255 + (c - 255) * amount);
  return `FF${[r, g, b].map((c) => mix(c).toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

function sheetName(title: string): string {
  return (title.replace(/[\\/?*[\]:]/g, ' ').trim() || 'Report').slice(0, 31);
}

/** Characters a file name cannot hold on Windows / macOS, and our dash variants. */
const clean = (s: string) => s.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s*[—–]\s*/g, ' - ').replace(/\s+/g, ' ').trim();

/**
 * "Employee Summary - Sales - Active.xlsx": the report title (with its
 * period) followed by each filter value picked on screen.
 */
function fileNameFor(meta: ReportXlsxMeta): string {
  const parts = [meta.title ? clean(meta.title) : clean((meta.fileName ?? 'Report').replace(/\.(csv|xlsx?)$/i, ''))];
  for (const f of meta.filters ?? []) parts.push(clean(f.value));
  const name = parts.filter(Boolean).join(' - ').slice(0, 150).trim();
  return `${name || 'Report'}.xlsx`;
}

function generatedOn(): string {
  return new Date().toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** Build the formatted workbook from a header row and data rows. */
export async function reportXlsxBlob(headers: string[], rows: Cell[][], meta: ReportXlsxMeta): Promise<Blob> {
  return reportXlsxBookBlob([{ headers, rows, meta }]);
}

/** One sheet of a multi-sheet report workbook. `meta.title` is its tab name and the title line. */
export interface ReportXlsxSheet {
  headers: string[];
  rows: Cell[][];
  meta: ReportXlsxMeta;
}

/** Several report sheets in one workbook, each with the letterhead and the signature footer. */
export async function reportXlsxBookBlob(sheets: ReportXlsxSheet[]): Promise<Blob> {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = 'SUKI HRMS';
  wb.created = new Date();
  const brand = await getReportBrand();
  const used = new Set<string>();
  for (const s of sheets) {
    // Tab names must be unique in a workbook (case-insensitively).
    let tab = sheetName(s.meta.title);
    for (let n = 2; used.has(tab.toLowerCase()); n++) tab = `${sheetName(s.meta.title).slice(0, 27)} (${n})`;
    used.add(tab.toLowerCase());
    addReportSheet(wb, tab, s.headers, s.rows, s.meta, brand);
  }
  const bytes = await wb.xlsx.writeBuffer();
  return new Blob([bytes], { type: XLSX_MIME });
}

function addReportSheet(
  wb: import('exceljs').Workbook,
  tab: string,
  headers: string[],
  rows: Cell[][],
  meta: ReportXlsxMeta,
  brand: Awaited<ReturnType<typeof getReportBrand>>,
): void {
  const width = Math.max(headers.length, ...rows.map((r) => r.length), 1);
  const head = Array.from({ length: width }, (_, i) => headers[i] ?? '');

  // Column kinds from the data rows only (not TOTAL / blank / section rows).
  const dataRows = rows.filter((r) => !isTotalLabel(r[0]) && r.some((c) => c != null && String(c).trim() !== ''));
  const kinds: ColKind[] = head.map((h, i) => kindOf(h, dataRows.map((r) => (r[i] == null ? '' : String(r[i])))));
  const categoryCol = head.map((h) => CATEGORY_COLOR_HEADER.test(h));

  // The company's letterhead block (logo, name, address, Suki mark) sits above
  // the table when the brand can be read; otherwise the plain title block.
  /** Row of the table's header: after the 4 brand rows + the generated-on line, or the 3 title rows + a gap. */
  const H = brand ? BRAND_HEADER_ROWS + 2 : 5;

  const ws = wb.addWorksheet(tab, {
    views: [{ state: 'frozen', ySplit: H, xSplit: width > 8 ? Math.min(2, width - 1) : 0, showGridLines: false }],
    pageSetup: {
      orientation: width > 6 ? 'landscape' : 'portrait',
      paperSize: 9, // A4
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.3, footer: 0.3 },
      printTitlesRow: `${H}:${H}`,
    },
    headerFooter: { oddFooter: `&L${meta.title.replace(/&/g, '&&')}&RPage &P of &N` },
  });

  // Column widths from content — set first, so the brand logos can be placed
  // against the real sheet width.
  for (let i = 0; i < width; i++) {
    let w = String(head[i]).length;
    for (const row of rows) {
      const v = row[i];
      if (v == null) continue;
      const k = kinds[i];
      const len = k === 'money' && NUM.test(String(v).trim())
        ? Number(v).toLocaleString('en-US', { minimumFractionDigits: 2 }).length
        : k === 'date' ? 11 : String(v).length;
      if (len > w) w = len;
    }
    ws.getColumn(i + 1).width = meta.columns?.[i]?.width ?? Math.min(Math.max(w + 2, 8), 45);
  }

  // Title block.
  const filterText = meta.filters?.length ? `Filtered by ${meta.filters.map((f) => `${f.label}: ${f.value}`).join(' · ')}` : '';
  const subtitle = [meta.subtitle, filterText].filter(Boolean).join(' · ');
  const generatedLine = `Generated on ${generatedOn()} · ${dataRows.length} row${dataRows.length === 1 ? '' : 's'}`;
  if (brand) {
    widenForBrand(ws, width);
    drawBrandHeader(wb, ws, brand, { width, title: meta.title, subtitle });
    const gen = ws.getRow(BRAND_HEADER_ROWS + 1).getCell(1);
    gen.value = generatedLine;
    gen.font = { size: 9, italic: true, color: { argb: C.muted } };
    if (width > 1) ws.mergeCells(BRAND_HEADER_ROWS + 1, 1, BRAND_HEADER_ROWS + 1, width);
  } else {
    const titleRow = ws.getRow(1);
    titleRow.getCell(1).value = meta.title;
    titleRow.getCell(1).font = { bold: true, size: 14, color: { argb: C.title } };
    titleRow.height = 22;
    ws.getRow(2).getCell(1).value = subtitle;
    ws.getRow(2).getCell(1).font = { size: 11, color: { argb: C.muted } };
    ws.getRow(3).getCell(1).value = generatedLine;
    ws.getRow(3).getCell(1).font = { size: 9, italic: true, color: { argb: C.muted } };
    if (width > 1) {
      ws.mergeCells(1, 1, 1, width);
      ws.mergeCells(2, 1, 2, width);
      ws.mergeCells(3, 1, 3, width);
    }
  }

  const thin = { style: 'thin' as const, color: { argb: C.border } };
  const box = { top: thin, left: thin, bottom: thin, right: thin };

  // Header row.
  const hr = ws.getRow(H);
  head.forEach((h, i) => {
    const cell = hr.getCell(i + 1);
    cell.value = h;
    cell.font = { bold: true, color: { argb: C.headerText } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.headerFill } };
    cell.alignment = { vertical: 'middle', horizontal: meta.columns?.[i]?.center ? 'center' : kinds[i] === 'text' || kinds[i] === 'date' ? 'left' : 'right', wrapText: true };
    cell.border = box;
  });
  hr.height = 30;

  // Data rows.
  let r = H + 1;
  let zebra = false;
  let lastData = H;
  let afterBlank = false;
  for (const row of rows) {
    const blank = row.every((c) => c == null || String(c).trim() === '');
    const excelRow = ws.getRow(r);
    if (blank) { r++; zebra = false; afterBlank = true; continue; }
    const total = isTotalLabel(row[0]);
    // A lone label in the first cell, rest empty, starting a block (after a
    // blank line, or anywhere in a wide sheet) is a section heading.
    const lone = row[0] != null && String(row[0]).trim() !== '' && row.slice(1).every((c) => c == null || String(c).trim() === '');
    const section = !total && lone && width > 1 && (afterBlank || width > 2);
    afterBlank = false;
    for (let i = 0; i < width; i++) {
      const cell = excelRow.getCell(i + 1);
      cell.value = section ? (i === 0 ? String(row[0]) : null) : convert(kinds[i], row[i]);
      const fmt = meta.columns?.[i]?.numFmt ?? NUM_FMT[kinds[i]];
      if (fmt && typeof cell.value !== 'string') cell.numFmt = fmt;
      cell.border = box;
      cell.alignment = { vertical: 'middle', horizontal: meta.columns?.[i]?.center ? 'center' : typeof cell.value === 'number' || kinds[i] === 'percent' ? 'right' : 'left' };
      if (total || section) {
        cell.font = { bold: true };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.totalFill } };
        if (total) cell.border = { ...box, top: { style: 'medium', color: { argb: C.headerFill } } };
      } else if (zebra) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.zebra } };
      }
      if (!total && !section && categoryCol[i] && typeof cell.value === 'string' && cell.value.trim()) {
        const c = chipColor(cell.value);
        cell.font = { ...cell.font, color: { argb: colorArgb(c) } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: tintArgb(c, 0.22) } };
      }
      const st = !total && !section ? meta.cellStyle?.(i, row[i], row) : null;
      if (st) {
        if (st.fill) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: colorArgb(st.fill) } };
        if (st.color || st.bold) cell.font = { ...cell.font, ...(st.color ? { color: { argb: colorArgb(st.color) } } : {}), ...(st.bold ? { bold: true } : {}) };
      }
    }
    if (!total && !section) { zebra = !zebra; lastData = r; }
    r++;
  }

  // Filters over header + data (not the TOTAL row).
  if (lastData > H) ws.autoFilter = { from: { row: H, column: 1 }, to: { row: lastData, column: width } };

  // Signature lines and the system-generated note, under the last row.
  if (brand) drawBrandFooter(ws, brand, { afterRow: r - 1, width });
}

/** Plain value → a cell the report builder understands (booleans as Yes/No, dates as ISO). */
function toCell(v: unknown): Cell {
  if (v == null) return null;
  if (typeof v === 'string' || typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString();
  return String(v);
}

/**
 * Header + rows from a list of objects (the shape list pages export): the
 * columns are the keys in first-seen order.
 */
export function objectRowsToTable(rows: readonly Record<string, unknown>[]): { headers: string[]; rows: Cell[][] } {
  const headers: string[] = [];
  const seen = new Set<string>();
  for (const r of rows) for (const k of Object.keys(r)) if (!seen.has(k)) { seen.add(k); headers.push(k); }
  return { headers, rows: rows.map((r) => headers.map((h) => toCell(r[h]))) };
}

/** Fetch a report endpoint's CSV and build the workbook; returns the meta actually used. */
async function buildFromUrl(url: string, meta: ReportXlsxMeta): Promise<{ blob: Blob; meta: ReportXlsxMeta }> {
  const res = await fetch(url);
  if (!res.ok) {
    const body = await res.json().catch(() => ({} as { error?: string }));
    throw new Error(body.error ?? `Export failed (${res.status})`);
  }
  const rows = parseCsv(await res.text());
  if (!rows.length) throw new Error('There is nothing to export for this selection.');
  const [header, ...body] = rows;
  let used = meta;
  let out: string[][] = body;
  if (meta.match) {
    const kept = applyMatch(header, body, meta.match);
    // No employee-code column to match on: the file is the whole report, so
    // it must not claim the on-screen filters.
    if (kept === null) used = { ...meta, filters: undefined };
    else out = kept;
  }
  let head = header;
  if (meta.arrange) ({ headers: head, rows: out } = meta.arrange(header, out));
  return { blob: await reportXlsxBlob(head, out, used), meta: used };
}

/** Fetch a report endpoint's CSV and turn it into the formatted workbook. */
export async function reportXlsxFromUrl(url: string, meta: ReportXlsxMeta): Promise<Blob> {
  return (await buildFromUrl(url, meta)).blob;
}

/** Save the formatted workbook built from a report endpoint's CSV. */
export async function downloadReportXlsx(url: string, meta: ReportXlsxMeta): Promise<void> {
  const { blob, meta: used } = await buildFromUrl(url, meta);
  saveBlob(blob, fileNameFor(used));
}

/** Save the formatted workbook built from rows the page already holds. */
export async function exportReportXlsx(headers: string[], rows: Cell[][], meta: ReportXlsxMeta): Promise<void> {
  saveBlob(await reportXlsxBlob(headers, rows, meta), fileNameFor(meta));
}

export { fileNameFor as reportXlsxFileName };
