import * as XLSX from 'xlsx';
import { neutralizeFormula, neutralizeRows } from './formulaGuard';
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

export function downloadFile(content: string | ArrayBuffer, filename: string, mimeType: string = 'text/plain') {
  const blob = new Blob([content], { type: mimeType });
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

function excelWorkbook(options: Omit<ExportOptions, 'format'>) {
  const { data, title } = options;
  const ws = XLSX.utils.json_to_sheet(neutralizeRows(data as Record<string, unknown>[]));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, title || 'Sheet1');
  return wb;
}

export function exportToExcel(options: Omit<ExportOptions, 'format'>) {
  XLSX.writeFile(excelWorkbook(options), `${options.filename}.xlsx`);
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
    case 'excel': {
      const bytes = XLSX.write(excelWorkbook(options), { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
      return {
        blob: new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
        filename: `${options.filename}.xlsx`,
      };
    }
    case 'pdf':
      return { blob: pdfDocument(options).output('blob'), filename: `${options.filename}.pdf` };
  }
}
