/**
 * Server-side styled-workbook builder.
 *
 * exceljs lives here and nowhere near a client bundle. Importing it into a
 * 'use client' page — even behind a dynamic import — pulled stream/fs/zlib
 * into the client chunk and broke the bundle outright: the affected pages
 * rendered their SSR HTML and never hydrated, so no effect ran, no data was
 * fetched, and they sat on "Loading..." forever. Pointing the import at the
 * package's browser build did not help either.
 *
 * The page posts its SheetSpec to /api/reports/payroll/export-xlsx, which
 * calls this. One spec still drives both the .xlsx and the .csv.
 */

import ExcelJS from 'exceljs';
import type { SheetSpec, Cell } from './incentiveExport';
import { BRAND_HEADER_ROWS, drawBrandFooter, drawBrandHeader, widenForBrand, type ReportBrand } from '@/lib/reportBranding';

export const MONEY_FMT = '#,##0.00';
export const DATE_FMT = 'dd-mm-yyyy';

const INK = 'FF1F2937';
const MUTED = 'FF6B7280';
const HEADER_BG = 'FF166534';
const BORDER = 'FFD1D5DB';
const STRIPE = 'FFF9FAFB';
const TOTAL_BG = 'FFECFDF5';

/**
 * Build the workbook and return its bytes.
 *
 * Numbers stay numbers so Excel can sum them and carry a display format;
 * blank numerics arrive as null rather than '', because one empty string
 * turns a numeric column into text and Excel stops totalling it.
 */
export async function buildStyledWorkbook(spec: SheetSpec, brand?: ReportBrand | null): Promise<ArrayBuffer> {
  const {
    name = 'Sheet1', titleRows, header, rows, totalRow, widths,
    numericColumns = [], dateColumns = [], freezeColumns = 0,
  } = spec;

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Suki HRMS';
  wb.created = new Date();

  // With the company's brand: its letterhead block (logo, name, address, Suki
  // mark) + the report title take rows 1–4, then a one-line gap. The spec's
  // title rows then only supply the title (first line) and period (the rest).
  const titleLines = titleRows.map((t) => String(t[0] ?? '').trim()).filter(Boolean);
  const headerRowIdx = brand ? BRAND_HEADER_ROWS + 2 : titleRows.length + 1;
  const ws = wb.addWorksheet(name, {
    views: [{ state: 'frozen', xSplit: freezeColumns, ySplit: headerRowIdx }],
    pageSetup: {
      orientation: header.length > 6 ? 'landscape' : 'portrait',
      paperSize: 9, // A4
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      printTitlesRow: `${headerRowIdx}:${headerRowIdx}`,
    },
    headerFooter: { oddFooter: '&RPage &P of &N' },
  });

  ws.columns = widths.map((width) => ({ width }));

  if (brand) {
    widenForBrand(ws, header.length);
    drawBrandHeader(wb, ws, brand, { width: header.length, title: titleLines[0] ?? name, subtitle: titleLines.slice(1).join(' · ') });
    ws.addRow([]); // gap between the letterhead and the table
  }

  (brand ? [] : titleRows).forEach((t, i) => {
    const row = ws.addRow([t[0] ?? '']);
    ws.mergeCells(i + 1, 1, i + 1, header.length);
    const cell = row.getCell(1);
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
    cell.font = i === 0
      ? { bold: true, size: 14, color: { argb: INK } }
      : i === titleRows.length - 1
        ? { bold: true, size: 11, color: { argb: INK } }
        : { size: 10, color: { argb: MUTED } };
    row.height = i === 0 ? 22 : 16;
  });

  const hdr = ws.addRow(header);
  hdr.height = 26;
  hdr.eachCell((cell) => {
    cell.font = { bold: true, size: 10, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEADER_BG } };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    cell.border = {
      top: { style: 'thin', color: { argb: BORDER } },
      bottom: { style: 'medium', color: { argb: HEADER_BG } },
      left: { style: 'thin', color: { argb: BORDER } },
      right: { style: 'thin', color: { argb: BORDER } },
    };
  });

  const numeric = new Set(numericColumns);
  const dates = new Set(dateColumns);

  rows.forEach((r, i) => {
    const row = ws.addRow(r as Cell[]);
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      const c = colNumber - 1;
      cell.font = { size: 10, color: { argb: INK } };
      cell.border = {
        top: { style: 'hair', color: { argb: BORDER } },
        bottom: { style: 'hair', color: { argb: BORDER } },
        left: { style: 'hair', color: { argb: BORDER } },
        right: { style: 'hair', color: { argb: BORDER } },
      };
      // Banding keeps a 20-column row trackable across the page.
      if (i % 2 === 1) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: STRIPE } };
      if (numeric.has(c)) {
        cell.numFmt = MONEY_FMT;
        cell.alignment = { horizontal: 'right' };
      } else if (dates.has(c)) {
        cell.numFmt = DATE_FMT;
        cell.alignment = { horizontal: 'center' };
      }
    });
  });

  if (totalRow) {
    const row = ws.addRow(totalRow as Cell[]);
    row.height = 20;
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      const c = colNumber - 1;
      cell.font = { bold: true, size: 10, color: { argb: INK } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: TOTAL_BG } };
      cell.border = {
        top: { style: 'double', color: { argb: HEADER_BG } },
        bottom: { style: 'thin', color: { argb: BORDER } },
      };
      if (numeric.has(c)) {
        cell.numFmt = MONEY_FMT;
        cell.alignment = { horizontal: 'right' };
      }
    });
  }

  // Sort/filter dropdowns over the header and data only, never the titles.
  if (rows.length > 0) {
    ws.autoFilter = {
      from: { row: headerRowIdx, column: 1 },
      to: { row: headerRowIdx + rows.length, column: header.length },
    };
  }

  // Signature lines and the system-generated note, under the last row.
  if (brand) drawBrandFooter(ws, brand, { afterRow: ws.rowCount, width: header.length });

  // ArrayBuffer: a valid Response BodyInit as-is, and exceljs reads it back
  // via Buffer.from() in tests without a cast at every call site.
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}
