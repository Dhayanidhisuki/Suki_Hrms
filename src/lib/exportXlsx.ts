/**
 * Client-side Excel (.xlsx) export for Learning list pages (BRD §46 — export
 * to Excel). Mirrors exportCsv's call signature so pages can offer both
 * formats. The file is the formatted report workbook (src/lib/reportXlsx.ts):
 * company letterhead with the client logo left and the Suki logo right,
 * styled header row, signature footer.
 *
 * exceljs writes every value as a text or number cell — never a formula — so
 * a value such as "=HYPERLINK(...)" opens as plain text.
 */

import { saveBlob } from './downloadUrl';
import { objectRowsToTable, reportXlsxBlob } from './reportXlsx';

/** "training-compliance.xlsx" → "Training Compliance", for a sheet with no better title. */
function titleFrom(name: string): string {
  return name.replace(/\.xlsx?$/i, '').replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()).trim();
}

export async function exportXlsx(filename: string, rows: Record<string, unknown>[], sheetName = 'Export'): Promise<void> {
  if (rows.length === 0) return;
  const blob = await xlsxBlob(rows, sheetName === 'Export' ? titleFrom(filename) : sheetName);
  saveBlob(blob, /\.xlsx$/i.test(filename) ? filename : `${filename}.xlsx`);
}

/** The workbook exportXlsx saves, as a Blob — for the Preview button (src/components/ui/FilePreview.tsx). */
export async function xlsxBlob(rows: Record<string, unknown>[], sheetName = 'Export'): Promise<Blob> {
  const { headers, rows: cells } = objectRowsToTable(rows);
  return reportXlsxBlob(headers, cells, { title: sheetName });
}
