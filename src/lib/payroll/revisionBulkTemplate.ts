/**
 * Builds the Salary Revision bulk-upload workbook (2026-11-26): the template HR
 * downloads, and the same layout with a Problems column for "Download rows
 * with problems". Server-only (exceljs must stay out of client bundles — see
 * lib/payroll/incentiveWorkbook.ts).
 *
 * Look: the company letterhead block every report Excel carries
 * (lib/reportBranding.ts, rows 1–4), then the bulk-upload table style of the
 * Employee template (navy Emp ID column, coloured headers, grey read-only
 * columns, frozen header, filter, drop-down for Revision Type). No signature
 * footer: the file is meant to be filled and uploaded again, and the reader
 * would take footer lines for rows.
 */

import ExcelJS from 'exceljs';
import { BRAND_HEADER_ROWS, drawBrandHeader, widenForBrand, type ReportBrand } from '@/lib/reportBranding';
import { addStyledNotesSheet } from '@/lib/employee-bulk-template-xlsx';
import {
  COL,
  FUTURE_MONTHS_WARNING,
  HIGH_INCREMENT_PERCENT,
  ISSUES_COLUMN,
  READ_ONLY_COLUMNS,
  REVISION_TYPES,
  TEMPLATE_COLUMNS,
  TEMPLATE_SHEET,
} from './revisionBulkTypes';

export interface TemplateRow {
  empId: string;
  name: string;
  department: string;
  designation: string;
  currentGross: number | null;
  revisionType: string;
  incrementPercent?: number | null;
  incrementAmount?: number | null;
  revisedGross?: number | null;
  effectiveFrom: Date | null;
  remarks?: string;
  problems?: string;
}

const NAVY = 'FF17365D';
const ACCENT = 'FF1F4E78';
const FILL_HEAD = 'FF548235';
const ORANGE = 'FFF28C28';
const RED_HEAD = 'FFC00000';
const WHITE = 'FFFFFFFF';
const INK = 'FF243447';
const MUTED = 'FF5B6B7C';
const RO_HEAD = 'FF8A96A3';
const RO_TINT = 'FFF2F4F7';
const ID_TINT = 'FFEAF2F8';
const GRID = 'FFD6DEE8';
const ERR_TINT = 'FFFDE7E7';
const FONT = 'Aptos';

const solid = (argb: string): ExcelJS.Fill => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
const thin = { style: 'thin' as const, color: { argb: GRID } };
const GRID_BORDER: Partial<ExcelJS.Borders> = { top: thin, left: thin, bottom: thin, right: thin };

const WIDTHS: Record<string, number> = {
  [COL.empId]: 14,
  [COL.name]: 26,
  [COL.department]: 20,
  [COL.designation]: 22,
  [COL.currentGross]: 14,
  [COL.revisionType]: 18,
  [COL.incrementPercent]: 12,
  [COL.incrementAmount]: 15,
  [COL.revisedGross]: 15,
  [COL.effectiveFrom]: 16,
  [COL.remarks]: 34,
  [ISSUES_COLUMN]: 60,
};
const MONEY = '#,##0';

const NUMBER_CHECK = (title: string): ExcelJS.DataValidation => ({
  type: 'decimal',
  operator: 'greaterThan',
  allowBlank: true,
  formulae: [-1000000000],
  showErrorMessage: true,
  errorTitle: title,
  error: 'Enter a number.',
});
/** Drop-down and type checks on the cells HR fills. */
const VALIDATION: Record<string, ExcelJS.DataValidation> = {
  [COL.revisionType]: {
    type: 'list',
    allowBlank: true,
    formulae: [`"${REVISION_TYPES.map((t) => t.label).join(',')}"`],
    showErrorMessage: true,
    errorTitle: 'Revision Type',
    error: 'Pick Annual Increment, Promotion or Special.',
  },
  [COL.incrementPercent]: NUMBER_CHECK('Increment %'),
  [COL.incrementAmount]: NUMBER_CHECK('Increment Amount'),
  [COL.revisedGross]: NUMBER_CHECK('Revised Gross'),
  [COL.effectiveFrom]: {
    type: 'date',
    operator: 'greaterThan',
    allowBlank: true,
    formulae: [new Date(Date.UTC(2000, 0, 1))],
    showErrorMessage: true,
    errorTitle: 'Effective From',
    error: 'Enter a date as DD-MM-YYYY.',
  },
};

/** Read Me text — what to fill, what is ignored, what happens after upload. */
const READ_ME: (string | null)[][] = [
  ['How to fill', null],
  ['1', 'One row per employee. The Emp ID, name, department, designation and current gross are filled in for you (grey columns are for reading only and are ignored on upload).'],
  ['2', 'Pick the Revision Type from the drop-down: Annual Increment, Promotion or Special.'],
  ['3', 'Fill ONE of Increment %, Increment Amount (₹) or Revised Gross (₹). The one you fill decides how the new gross is worked out. Leave all three blank for anyone who gets no change — that row is skipped.'],
  ['4', 'Effective From as DD-MM-YYYY. A date in a month whose payroll is already run creates an arrear when the revision is approved.'],
  ['5', 'Remarks are optional (up to 500 characters) and are saved on the revision.'],
  [null, null],
  ['After uploading', null],
  ['Review', 'The Salary Revision page reads the file and shows every row with current and revised gross, the arrear estimate and any problem. You can change rows there before sending.'],
  ['Components', 'Salary components are split from the revised gross the same way Add Revision does (Gross % Split rules first, the rest in proportion). You can adjust them per row on screen.'],
  ['Approval', 'Each row becomes its own salary revision and follows the Salary Revision approval chain, exactly like Add Revision.'],
  [null, null],
  ['Rows that stop a revision', null],
  ['', 'Unknown or repeated Emp ID; employee has left; no current salary; a revision already open for the employee; more than one amount filled; revised gross zero or less; no revision type; Effective From missing or not after the current salary start.'],
  ['Rows shown with a warning', null],
  ['', `Salary goes down or does not change; increment above ${HIGH_INCREMENT_PERCENT}%; Effective From more than ${FUTURE_MONTHS_WARNING} months ahead; current gross changed since this file was made; name does not match the Emp ID.`],
];

export async function buildRevisionWorkbook(
  brand: ReportBrand | null,
  rows: TemplateRow[],
  o: { title: string; subtitle: string; withProblems?: boolean; blankRows?: number },
): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Suki HRMS';
  wb.created = new Date();

  // A fresh template opens on Read Me; the problems file opens on its rows.
  if (!o.withProblems) addStyledNotesSheet(wb, 'Read Me First', 'Salary Revision — bulk upload', READ_ME);

  const columns = o.withProblems ? [...TEMPLATE_COLUMNS, ISSUES_COLUMN] : [...TEMPLATE_COLUMNS];
  const headerRow = brand ? BRAND_HEADER_ROWS + 2 : 1;
  const ws = wb.addWorksheet(TEMPLATE_SHEET, {
    properties: { tabColor: { argb: ACCENT } },
    views: [{ state: 'frozen', xSplit: 2, ySplit: headerRow, showGridLines: false }],
    pageSetup: { orientation: 'landscape', paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: `${headerRow}:${headerRow}` },
  });
  columns.forEach((c, i) => (ws.getColumn(i + 1).width = WIDTHS[c] ?? 14));

  if (brand) {
    widenForBrand(ws, columns.length);
    drawBrandHeader(wb, ws, brand, { width: columns.length, title: o.title, subtitle: o.subtitle });
  }

  const head = ws.getRow(headerRow);
  head.height = 36;
  columns.forEach((c, i) => {
    const cell = head.getCell(i + 1);
    cell.value = c;
    const readOnly = READ_ONLY_COLUMNS.includes(c);
    const color = i === 0 ? NAVY : c === ISSUES_COLUMN ? RED_HEAD : readOnly ? RO_HEAD : FILL_HEAD;
    cell.font = { name: FONT, size: 10, bold: true, color: { argb: WHITE } };
    cell.fill = solid(color);
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = { right: { style: 'thin', color: { argb: WHITE } }, bottom: { style: 'medium', color: { argb: i === 0 ? ORANGE : WHITE } } };
  });

  const total = rows.length + (o.blankRows ?? 0);
  const first = headerRow + 1;
  for (let k = 0; k < total; k++) {
    const r = rows[k];
    const row = ws.getRow(first + k);
    row.height = 20;
    const values: Record<string, ExcelJS.CellValue> = r
      ? {
          [COL.empId]: r.empId,
          [COL.name]: r.name,
          [COL.department]: r.department,
          [COL.designation]: r.designation,
          [COL.currentGross]: r.currentGross,
          [COL.revisionType]: r.revisionType,
          [COL.incrementPercent]: r.incrementPercent ?? null,
          [COL.incrementAmount]: r.incrementAmount ?? null,
          [COL.revisedGross]: r.revisedGross ?? null,
          [COL.effectiveFrom]: r.effectiveFrom,
          [COL.remarks]: r.remarks ?? null,
          [ISSUES_COLUMN]: r.problems ?? null,
        }
      : {};
    columns.forEach((c, i) => {
      const cell = row.getCell(i + 1);
      cell.value = values[c] ?? null;
      const readOnly = READ_ONLY_COLUMNS.includes(c);
      cell.font = { name: FONT, size: 10, bold: i === 0, color: { argb: i === 0 ? ACCENT : readOnly ? MUTED : c === ISSUES_COLUMN ? RED_HEAD : INK } };
      cell.fill = solid(c === ISSUES_COLUMN ? ERR_TINT : readOnly ? RO_TINT : i === 0 ? ID_TINT : WHITE);
      cell.border = GRID_BORDER;
      const numeric = c === COL.currentGross || c === COL.incrementAmount || c === COL.revisedGross;
      if (numeric) cell.numFmt = MONEY;
      if (c === COL.incrementPercent) cell.numFmt = '0.##';
      if (c === COL.effectiveFrom) cell.numFmt = 'dd-mm-yyyy';
      cell.alignment =
        c === COL.effectiveFrom || c === COL.revisionType
          ? { horizontal: 'center', vertical: 'middle' }
          : numeric || c === COL.incrementPercent
            ? { horizontal: 'right', vertical: 'middle' }
            : { horizontal: 'left', vertical: 'middle', indent: 1, wrapText: c === ISSUES_COLUMN };
      const check = VALIDATION[c];
      if (check) cell.dataValidation = check;
      if (c === ISSUES_COLUMN && r?.problems) row.height = Math.max(20, 15 * Math.ceil(r.problems.length / 70));
    });
  }

  const last = first + Math.max(total, 1) - 1;
  ws.autoFilter = { from: { row: headerRow, column: 1 }, to: { row: Math.max(last, headerRow + 1), column: columns.length } };

  if (o.withProblems) addStyledNotesSheet(wb, 'Read Me First', 'Salary Revision — bulk upload', READ_ME);
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}
