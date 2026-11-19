import { neutralizeFormula } from './formulaGuard';
import { objectRowsToTable, reportXlsxBlob } from './reportXlsx';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';

export interface ExportOptions {
  filename: string;
  data: Record<string, unknown>[];
  columns?: string[];
  title?: string;
  format: 'csv' | 'excel' | 'pdf';
}

function escapeCSV(value: unknown): string {
  if (value === null || value === undefined) return '';
  const str = String(neutralizeFormula(value));
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function generateCSV(options: Omit<ExportOptions, 'format'>): string {
  const { data, columns } = options;

  if (data.length === 0) return '';

  const keys = columns || Object.keys(data[0]);
  const header = keys.map(k => escapeCSV(k)).join(',');
  const rows = data.map(row =>
    keys.map(key => escapeCSV(row[key])).join(',')
  );

  return [header, ...rows].join('\n');
}

export function downloadFile(content: string | ArrayBuffer | Blob, filename: string, mimeType: string = 'text/plain') {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mimeType });
  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);

  link.setAttribute('href', url);
  link.setAttribute('download', filename);
  link.style.visibility = 'hidden';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 60_000); // Safari cancels the download if revoked at once
}

/**
 * The formatted report workbook (src/lib/reportXlsx.ts): company letterhead
 * with the client logo left and the Suki logo right, styled header row,
 * signature footer. exceljs never writes a value as a formula.
 */
async function excelBlob(options: Omit<ExportOptions, 'format'>): Promise<Blob> {
  const { data, columns, title, filename } = options;
  const table = objectRowsToTable(data);
  const keep = columns?.length ? columns.map((c) => table.headers.indexOf(c)) : null;
  const headers = keep ? columns! : table.headers;
  const rows = keep ? table.rows.map((r) => keep.map((i) => (i < 0 ? null : r[i]))) : table.rows;
  const fallback = filename.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  return reportXlsxBlob(headers, rows, { title: title || fallback });
}

export function exportToExcel(options: Omit<ExportOptions, 'format'>): Promise<void> {
  return excelBlob(options)
    .then((blob) => downloadFile(blob, `${options.filename}.xlsx`))
    .catch((err) => console.error('Excel export failed', err));
}

function pdfDocument(options: Omit<ExportOptions, 'format'>) {
  const { data, columns, title } = options;

  const doc = new jsPDF({ orientation: 'l', unit: 'mm', format: 'a4' });
  const keys = columns || Object.keys(data[0] || {});

  if (title) {
    doc.setFontSize(14);
    doc.text(title, 15, 15);
  }

  // jspdf-autotable's RowInput only accepts string/number/boolean/null cells,
  // not arbitrary unknown values — stringify anything else (dates, etc.).
  const tableData = data.map((row) =>
    keys.map((key) => {
      const v = row[key];
      if (v === null || v === undefined) return null;
      return typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean' ? v : String(v);
    })
  );

  autoTable(doc, {
    head: [keys],
    body: tableData,
    startY: title ? 25 : 15,
    theme: 'grid',
    margin: 10,
    styles: { cellPadding: 3, fontSize: 10 },
  });

  return doc;
}

export function exportToPDF(options: Omit<ExportOptions, 'format'>) {
  pdfDocument(options).save(`${options.filename}.pdf`);
}

export function handleExport(options: ExportOptions) {
  switch (options.format) {
    case 'csv':
      const csv = generateCSV(options);
      downloadFile(csv, `${options.filename}.csv`, 'text/csv;charset=utf-8;');
      break;
    case 'excel':
      exportToExcel(options);
      break;
    case 'pdf':
      exportToPDF(options);
      break;
  }
}

/**
 * The same file handleExport would save, as a Blob plus its file name — for the
 * Preview button (src/components/ui/FilePreview.tsx), which shows it before
 * anything is downloaded. Pass `() => exportBlob(opts).then((f) => f.blob)` as its source.
 */
export async function exportBlob(options: ExportOptions): Promise<{ blob: Blob; filename: string }> {
  switch (options.format) {
    case 'csv':
      return { blob: new Blob([generateCSV(options)], { type: 'text/csv;charset=utf-8' }), filename: `${options.filename}.csv` };
    case 'excel':
      return { blob: await excelBlob(options), filename: `${options.filename}.xlsx` };
    case 'pdf':
      return { blob: pdfDocument(options).output('blob'), filename: `${options.filename}.pdf` };
  }
}
