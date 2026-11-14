import { neutralizeFormula } from './formulaGuard';
/**
 * Client-side CSV export for Learning list pages (BRD §44 — export).
 * Converts an array of flat objects to a .csv download — opens in Excel.
 */

/** The CSV exportCsv saves, as a Blob — for the Preview button (src/components/ui/FilePreview.tsx). */
export function csvBlob(rows: Record<string, unknown>[]): Blob {
  const headers = rows.length ? Object.keys(rows[0]) : [];
  const escape = (v: unknown) => {
    const s = v == null ? '' : String(neutralizeFormula(v));
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [
    headers.join(','),
    ...rows.map((r) => headers.map((h) => escape(r[h])).join(',')),
  ];
  return new Blob(['﻿' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
}

export function exportCsv(filename: string, rows: Record<string, unknown>[]): void {
  if (rows.length === 0) return;
  const url = URL.createObjectURL(csvBlob(rows));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000); // Safari cancels the download if revoked at once
}
