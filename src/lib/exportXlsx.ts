/**
 * Client-side Excel (.xlsx) export for Learning list pages (BRD §46 — export
 * to Excel). Uses the project's existing `xlsx` dependency — mirrors
 * exportCsv's call signature so pages can offer both formats.
 */

import * as XLSX from 'xlsx';
import { neutralizeRows } from './formulaGuard';

function workbook(rows: Record<string, unknown>[], sheetName: string) {
  const ws = XLSX.utils.json_to_sheet(neutralizeRows(rows));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  return wb;
}

export function exportXlsx(filename: string, rows: Record<string, unknown>[], sheetName = 'Export'): void {
  if (rows.length === 0) return;
  XLSX.writeFile(workbook(rows, sheetName), filename);
}

/** The workbook exportXlsx saves, as a Blob — for the Preview button (src/components/ui/FilePreview.tsx). */
export function xlsxBlob(rows: Record<string, unknown>[], sheetName = 'Export'): Blob {
  const bytes = XLSX.write(workbook(rows, sheetName), { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  return new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
