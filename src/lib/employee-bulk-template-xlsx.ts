/**
 * Server-side builder for the styled Employee bulk-upload template.
 *
 * Same sheets, headers, example rows and Read Me text as the plain template
 * in employee-bulk-import.ts (both read TEMPLATE_SHEETS / READ_ME_STEPS), so
 * the importer reads either one identically — this only adds layout: coloured
 * headers, sized columns, frozen panes, filters and a gridded entry area.
 *
 * exceljs can't be bundled into a client chunk (see lib/payroll/incentiveWorkbook.ts),
 * so the page posts its Reference Lists columns to
 * /api/employees/bulk-upload/template, which calls this.
 *
 * Built fresh, never by re-saving an existing file: exceljs mis-writes a
 * workbook it has read back in (filter names collapsed, <sheetPr> children
 * out of order) and Excel refuses those files. Don't set
 * properties.outlineProperties together with fitToPage for the same reason.
 */

import ExcelJS from 'exceljs';
import { READ_ME_STEPS, TEMPLATE_SHEETS, REFERENCE_SHEET } from '@/lib/employee-bulk-import';

const NAVY = 'FF17365D';
const INK = 'FF243447';
const ACCENT = 'FF1F4E78';
const ORANGE = 'FFF28C28';
const WHITE = 'FFFFFFFF';
const STRIPE = 'FFF4F8FC';
const ID_TINT = 'FFEAF2F8';
const ENTRY_ID_TINT = 'FFF3F7FB';
const RULE = 'FFD6E1EA';
const GRID = 'FFD6DEE8';
const FONT = 'Aptos';

/** Header / tab colour per data sheet — the Device ID column header is always navy. */
const SHEET_COLOR: Record<string, string> = {
  'Basic': 'FF1F4E78',
  'Job Profile': 'FF0F6B78',
  'Personal & Contact': 'FF4472C4',
  'Education': 'FF70AD47',
  'Experience': 'FF548235',
  'Passport': 'FF8064A2',
  'Dependents': 'FFC55A11',
  'Emergency Contacts': 'FFBF9000',
  'Benefits': 'FF008C95',
  'Assets': 'FF5B9BD5',
  'Skills': 'FF7030A0',
  'KYC & Statutory': 'FFC00000',
  [REFERENCE_SHEET]: 'FF7F8C8D',
};

/** Rows 2..ENTRY_ROWS of every data sheet are laid out for typing in. */
const ENTRY_ROWS = 200;
const HEADER_HEIGHT = 48;
const ROW_HEIGHT = 22;

const solid = (argb: string): ExcelJS.Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
const thin = (argb: string): Partial<ExcelJS.Border> => ({ style: 'thin', color: { argb } });
const GRID_BORDER: Partial<ExcelJS.Borders> = { top: thin(GRID), left: thin(GRID), bottom: thin(GRID), right: thin(GRID) };

const isDate = (h: string) => /\(YYYY-MM-DD/i.test(h);
const isYesNo = (h: string) => /\(Yes\/No\)/i.test(h);
const isWide = (h: string) => /address|remarks|notes|email|reason|institution|university|company name|skill \/ machine/i.test(h);
const isShortCode = (h: string) =>
  /^(title|gender|blood group|grade|level|level %|percentage|year of passing|ifsc code|wage type|shirt size|pant size|height \(cm\)|weight \(kg\))$/i.test(h);

/** Fits the header in up to three wrapped lines and the longest sample value on one. */
function widthFor(header: string, sample: unknown): number {
  const longestWord = Math.max(...header.split(/\s+/).map((w) => w.length));
  let w = Math.max(longestWord + 3, Math.ceil(header.length / 3) + 4, String(sample ?? '').length + 4, 12);
  if (isDate(header)) w = Math.max(w, 15);
  if (isYesNo(header)) w = Math.max(w, 14);
  if (isWide(header)) w = Math.max(w, 30);
  return Math.min(w, 34);
}

/** Wrapped text: roughly how many lines it takes in a column `width` characters wide. */
const lines = (text: unknown, width: number) => Math.max(1, Math.ceil(String(text ?? '').length / (width * 1.12)));

function styleHeaderRow(ws: ExcelJS.Worksheet, colCount: number, color: string) {
  const row = ws.getRow(1);
  row.height = HEADER_HEIGHT;
  for (let c = 1; c <= colCount; c++) {
    const cell = row.getCell(c);
    const first = c === 1;
    cell.font = { name: FONT, size: 10, bold: true, color: { argb: WHITE } };
    cell.fill = solid(first ? NAVY : color);
    cell.border = { right: thin(WHITE), bottom: { style: 'medium', color: { argb: first ? ORANGE : WHITE } } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
  }
}

function pageSetup(ws: ExcelJS.Worksheet) {
  ws.pageSetup = {
    orientation: 'landscape',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    margins: { left: 0.25, right: 0.25, top: 0.5, bottom: 0.5, header: 0.5, footer: 0.5 },
    printTitlesRow: '1:1',
  };
}

function addReadMe(wb: ExcelJS.Workbook) {
  const ws = wb.addWorksheet('Read Me First', {
    properties: { tabColor: { argb: ORANGE } },
    views: [{ state: 'frozen', ySplit: 1, showGridLines: false }],
  });
  // Two tables share these columns: the steps (A = no., B:D = text, merged) and
  // the sheet reference (A = sheet, B = mandatory, C = rows per employee, D = what it covers).
  const W = [22, 14, 18, 70];
  W.forEach((w, i) => (ws.getColumn(i + 1).width = w));
  const span = W[1] + W[2] + W[3];
  const tableHeader = READ_ME_STEPS.findIndex((r) => r[0] === 'SHEET') + 1;
  const header = { name: FONT, size: 11, bold: true, color: { argb: WHITE } };

  READ_ME_STEPS.forEach((values, i) => {
    const r = i + 1;
    const row = ws.getRow(r);
    const [a, b, c, d] = [1, 2, 3, 4].map((n) => row.getCell(n));
    const fill = solid(r % 2 === 0 ? STRIPE : WHITE);
    const rule = { bottom: thin(RULE) };

    if (r < tableHeader) {
      const text = values[1] ?? '';
      // A step number with no text (a spacer row) is left out.
      a.value = text === '' ? null : (values[0] ?? null);
      b.value = text;
      ws.mergeCells(r, 2, r, 4);
      a.alignment = { horizontal: 'center', vertical: 'middle' };
      b.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true, indent: 1 };
      if (r === 1) {
        for (const cell of [a, b]) { cell.font = header; cell.fill = solid(NAVY); cell.border = { bottom: { style: 'medium', color: { argb: ACCENT } } }; }
        row.height = 30;
      } else if (r === tableHeader - 1) {
        b.font = { name: FONT, size: 11, bold: true, color: { argb: INK } };
        row.height = 26;
      } else if (text === '') {
        row.height = 10;
      } else {
        a.font = { name: FONT, size: 11, bold: true, color: { argb: ACCENT } };
        b.font = { name: FONT, size: 10, color: { argb: INK } };
        for (const cell of [a, b]) { cell.fill = fill; cell.border = rule; }
        row.height = Math.max(ROW_HEIGHT, 14 * lines(text, span) + 10);
      }
      return;
    }

    [a, b, c, d].forEach((cell, n) => (cell.value = values[n] ?? null));
    a.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
    b.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    c.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    d.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true, indent: 1 };
    if (r === tableHeader) {
      for (const cell of [a, b, c, d]) { cell.font = header; cell.fill = solid(NAVY); }
      row.height = 30;
      return;
    }
    a.font = { name: FONT, size: 11, bold: true, color: { argb: ACCENT } };
    for (const cell of [b, c, d]) cell.font = { name: FONT, size: 10, color: { argb: INK } };
    for (const cell of [a, b, c, d]) { cell.fill = fill; cell.border = rule; }
    row.height = Math.max(ROW_HEIGHT, 14 * lines(values[3], W[3]) + 10);
  });
  ws.pageSetup = { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 };
}

function addDataSheet(wb: ExcelJS.Workbook, name: string, columns: readonly string[], example: readonly (string | number)[]) {
  const color = SHEET_COLOR[name] ?? ACCENT;
  const ws = wb.addWorksheet(name, {
    properties: { tabColor: { argb: color } },
    views: [{ state: 'frozen', xSplit: 1, ySplit: 1, showGridLines: false }],
  });
  ws.addRow([...columns]);
  // Example values stay text (dates included) — exactly what the plain template holds.
  ws.addRow(columns.map((_, i) => (example[i] === '' || example[i] === undefined ? null : String(example[i]))));
  styleHeaderRow(ws, columns.length, color);

  columns.forEach((header, i) => {
    const c = i + 1;
    ws.getColumn(c).width = c === 1 ? 18 : widthFor(header, example[i]);
    const center = isDate(header) || isYesNo(header) || isShortCode(header);
    for (let r = 2; r <= ENTRY_ROWS; r++) {
      const cell = ws.getRow(r).getCell(c);
      cell.alignment = center ? { horizontal: 'center', vertical: 'middle' } : { horizontal: 'left', vertical: 'middle', indent: 1 };
      cell.font = { name: FONT, size: 10, bold: c === 1, color: { argb: c === 1 ? ACCENT : INK } };
      if (isDate(header)) cell.numFmt = 'yyyy-mm-dd';
      if (r === 2) {
        // The example row.
        cell.fill = solid(c === 1 ? ID_TINT : STRIPE);
        cell.border = { bottom: thin(RULE) };
      } else {
        cell.fill = solid(c === 1 ? ENTRY_ID_TINT : WHITE);
        cell.border = GRID_BORDER;
      }
    }
  });
  for (let r = 2; r <= ENTRY_ROWS; r++) ws.getRow(r).height = ROW_HEIGHT;
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: ENTRY_ROWS, column: columns.length } };
  pageSetup(ws);
}

function addReferenceSheet(wb: ExcelJS.Workbook, referenceColumns: string[][]) {
  const color = SHEET_COLOR[REFERENCE_SHEET];
  const ws = wb.addWorksheet(REFERENCE_SHEET, {
    properties: { tabColor: { argb: color } },
    views: [{ state: 'frozen', ySplit: 1, showGridLines: false }],
  });
  const rowCount = Math.max(...referenceColumns.map((c) => c.length));
  for (let r = 0; r < rowCount; r++) ws.addRow(referenceColumns.map((c) => c[r] ?? null));
  styleHeaderRow(ws, referenceColumns.length, color);

  referenceColumns.forEach((col, i) => {
    const c = i + 1;
    const longest = col.slice(1).reduce((m, v) => (v.length > m.length ? v : m), '');
    ws.getColumn(c).width = widthFor(col[0], longest);
    for (let r = 2; r <= rowCount; r++) {
      const cell = ws.getRow(r).getCell(c);
      cell.font = { name: FONT, size: 10, bold: c === 1, color: { argb: c === 1 ? ACCENT : INK } };
      cell.fill = solid(r % 2 === 0 ? STRIPE : WHITE);
      cell.border = { bottom: thin(RULE) };
      cell.alignment = { horizontal: 'left', vertical: 'middle', indent: 1 };
    }
  });
  for (let r = 2; r <= rowCount; r++) ws.getRow(r).height = ROW_HEIGHT;
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: Math.max(rowCount, 2), column: referenceColumns.length } };
  pageSetup(ws);
}

/** Build the styled template and return its bytes. `referenceColumns` comes from templateReferenceColumns(). */
export async function buildStyledEmployeeTemplate(referenceColumns: string[][]): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'HRMS';
  addReadMe(wb);
  for (const s of TEMPLATE_SHEETS) addDataSheet(wb, s.name, s.columns, s.example);
  addReferenceSheet(wb, referenceColumns);
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}
