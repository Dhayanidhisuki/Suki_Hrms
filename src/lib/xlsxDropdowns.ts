/**
 * Template workbooks with in-cell drop-downs (2026-11-20).
 *
 * The bulk-upload templates are built as plain rows (most of them in the
 * browser with SheetJS, which cannot write data validation). This turns those
 * rows into an .xlsx with exceljs and adds a list drop-down to every column
 * that holds master data, so the person filling it picks instead of typing.
 * A list comes either from a column already in the workbook (the template's own
 * reference sheet) or from values given here, which go to a hidden "Lists"
 * sheet. Drop-downs use warning style: a hand-typed value is still allowed and
 * the importer reports it if it is wrong.
 *
 * Server only (exceljs). Browser callers go through /api/templates/xlsx — see
 * src/lib/templateDownload.ts.
 */

import ExcelJS from 'exceljs';

export type CellIn = string | number | boolean | null;

export interface SheetIn {
  name: string;
  rows: CellIn[][];
  /** Column widths in characters. */
  cols?: number[];
  /** 0-based columns kept as text (long numbers like mobile / Aadhaar). */
  textCols?: number[];
  hidden?: boolean;
}

export interface DropdownRule {
  /** Sheet that gets the drop-down. */
  sheet: string;
  /** Header text (row 1) of the column that gets it. */
  header: string;
  /** Fixed values … */
  values?: string[];
  /** … or a column of another sheet, by its header (values from row 2 down). */
  source?: { sheet: string; header: string };
  /** Last row that gets the drop-down (default 1000). */
  toRow?: number;
}

const HEAD_FILL = 'FF1F4E78';
const WHITE = 'FFFFFFFF';
const GRID = 'FFD6DEE8';

const colLetter = (n: number) => {
  let s = '';
  for (let x = n; x > 0; x = Math.floor((x - 1) / 26)) s = String.fromCharCode(65 + ((x - 1) % 26)) + s;
  return s;
};
const quoteSheet = (name: string) => `'${name.replace(/'/g, "''")}'`;
const norm = (s: unknown) => String(s ?? '').trim().toLowerCase();

export async function buildWorkbookWithDropdowns(sheets: SheetIn[], dropdowns: DropdownRule[]): Promise<ExcelJS.Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'HRMS';
  const bySheet = new Map<string, SheetIn>();

  for (const s of sheets) {
    bySheet.set(s.name, s);
    const ws = wb.addWorksheet(s.name, { state: s.hidden ? 'hidden' : 'visible', views: [{ state: 'frozen', ySplit: 1 }] });
    const width = Math.max(0, ...s.rows.map((r) => r.length));
    for (let c = 0; c < width; c++) ws.getColumn(c + 1).width = s.cols?.[c] ?? 18;
    for (const c of s.textCols ?? []) ws.getColumn(c + 1).numFmt = '@';
    s.rows.forEach((r, i) => {
      const row = ws.getRow(i + 1);
      r.forEach((v, c) => {
        if (v === null || v === undefined || v === '') return;
        const cell = row.getCell(c + 1);
        cell.value = s.textCols?.includes(c) && typeof v === 'number' ? String(v) : v;
      });
    });
    // Header row: bold white on blue, so the fill-in area is obvious.
    const head = ws.getRow(1);
    head.height = 22;
    for (let c = 1; c <= width; c++) {
      const cell = head.getCell(c);
      if (cell.value === null || cell.value === undefined) continue;
      cell.font = { bold: true, color: { argb: WHITE } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEAD_FILL } };
      cell.border = { right: { style: 'thin', color: { argb: GRID } } };
      cell.alignment = { vertical: 'middle' };
    }
  }

  // Fixed value lists live on one hidden sheet, a column each.
  let lists: ExcelJS.Worksheet | null = null;
  let listCol = 0;

  for (const d of dropdowns) {
    const target = bySheet.get(d.sheet);
    const ws = wb.getWorksheet(d.sheet);
    if (!target || !ws) continue;
    const col = (target.rows[0] ?? []).findIndex((h) => norm(h) === norm(d.header));
    if (col < 0) continue;

    let formula: string | null = null;
    if (d.source) {
      const src = bySheet.get(d.source.sheet);
      const srcCol = src ? (src.rows[0] ?? []).findIndex((h) => norm(h) === norm(d.source!.header)) : -1;
      if (!src || srcCol < 0) continue;
      let last = 1;
      src.rows.forEach((r, i) => { if (i > 0 && r[srcCol] !== null && r[srcCol] !== undefined && r[srcCol] !== '') last = i + 1; });
      if (last < 2) continue;
      const L = colLetter(srcCol + 1);
      formula = `${quoteSheet(d.source.sheet)}!$${L}$2:$${L}$${last}`;
    } else if (d.values?.length) {
      const values = [...new Set(d.values.map((v) => String(v).trim()).filter(Boolean))];
      if (!values.length) continue;
      lists ??= wb.addWorksheet('Lists', { state: 'hidden' });
      listCol++;
      values.forEach((v, i) => (lists!.getCell(i + 1, listCol).value = v));
      const L = colLetter(listCol);
      formula = `Lists!$${L}$1:$${L}$${values.length}`;
    }
    if (!formula) continue;

    const L = colLetter(col + 1);
    const dv = (ws as unknown as { dataValidations: { model: Record<string, ExcelJS.DataValidation> } }).dataValidations.model;
    dv[`${L}2:${L}${d.toRow ?? 1000}`] = {
      type: 'list',
      allowBlank: true,
      formulae: [formula],
      showErrorMessage: true,
      errorStyle: 'warning',
      errorTitle: d.header,
      error: 'Pick a value from the list.',
    };
  }

  return wb.xlsx.writeBuffer();
}
