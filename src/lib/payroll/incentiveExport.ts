/**
 * Shared export formatting for the incentive reports, so the OT & Other
 * Incentive Register and the Double Machine / Other Incentives screen produce
 * the same file instead of drifting apart.
 *
 * This module is client-safe and holds no spreadsheet library. The styled
 * .xlsx is produced server-side by src/lib/payroll/incentiveWorkbook.ts via
 * /api/reports/payroll/export-xlsx, because exceljs cannot be bundled into a
 * client chunk: it drags in stream/fs/zlib, which broke the client bundle so
 * badly that the importing pages rendered their SSR HTML and never hydrated —
 * no effects, no data fetch, a permanent "Loading...".
 *
 * exceljs rather than xlsx because the xlsx community build silently drops
 * cell styles and freeze panes on write, confirmed by a round-trip test.
 */

import { fetchCurrentUser } from '@/lib/currentUser';

/** Two-decimal thousands separator. Renders 4400 as 4,400.00. */
export const MONEY_FMT = '#,##0.00';
/** The format the manual register used. */
export const DATE_FMT = 'dd-mm-yyyy';

const INK = 'FF1F2937';
const MUTED = 'FF6B7280';
const HEADER_BG = 'FF166534';
const BORDER = 'FFD1D5DB';
const STRIPE = 'FFF9FAFB';
const TOTAL_BG = 'FFECFDF5';

export type Cell = string | number | Date | null;

export interface SheetSpec {
  /** Sheet tab name. */
  name?: string;
  /** Rows above the header — company, address, report title. */
  titleRows: string[][];
  header: string[];
  rows: Cell[][];
  /** Appended below the data, already labelled (e.g. ['Total', ...]). */
  totalRow?: Cell[];
  /** Per-column character widths, same order as `header`. */
  widths: number[];
  /** Zero-based indexes of columns holding money or hours. */
  numericColumns?: number[];
  /** Zero-based indexes of columns holding dates. */
  dateColumns?: number[];
  /** Identity columns to keep on screen when scrolling right. */
  freezeColumns?: number;
}

/**
 * RFC 4180 cell - embedded quotes doubled. Client-side twin of the server
 * helper in otIncentiveRegister.ts; separate only because that module imports
 * prisma and cannot enter a client bundle.
 */
export function csvCell(value: unknown): string {
  if (value instanceof Date) return `"${value.toISOString().slice(0, 10)}"`;
  return `"${String(value ?? '').replace(/"/g, '""')}"`;
}

export function csvLine(values: unknown[]): string {
  return values.map(csvCell).join(',');
}

/** Full CSV document, carrying the same title rows as the spreadsheet. */
export function buildCsv(spec: Pick<SheetSpec, 'titleRows' | 'header' | 'rows' | 'totalRow'>): string {
  return [
    ...spec.titleRows.map((t) => csvLine(t)),
    csvLine(spec.header),
    ...spec.rows.map((r) => csvLine(r)),
    ...(spec.totalRow ? [csvLine(spec.totalRow)] : []),
  ].join('\n');
}

function triggerDownload(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 60_000); // Safari cancels the download if revoked at once
}

/**
 * Post the spec to the server and return the styled workbook it builds — the
 * file downloadXlsx saves, as a Blob for the in-app Preview (FilePreview.tsx).
 */
export async function xlsxBlob(filename: string, spec: SheetSpec): Promise<Blob> {
  // Named in the file's "system generated … by" line.
  const me = await fetchCurrentUser().catch(() => null);
  const res = await fetch('/api/reports/payroll/export-xlsx', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...spec, filename, generatedBy: me?.employeeName || me?.email || '' }),
  });
  if (!res.ok) throw new Error('Could not build the Excel file');
  return res.blob();
}

/** Post the spec to the server and download the styled workbook it returns. */
export async function downloadXlsx(filename: string, spec: SheetSpec): Promise<void> {
  triggerDownload(filename, await xlsxBlob(filename, spec));
}

/** The file downloadCsv saves, as a Blob for the in-app Preview. */
export function csvBlob(csv: string): Blob {
  // BOM so Excel reads UTF-8 correctly rather than mojibake.
  return new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8;' });
}

export function downloadCsv(filename: string, csv: string): void {
  triggerDownload(filename, csvBlob(csv));
}
