/**
 * Employee × day attendance grid as a file (2026-11-19): one row per
 * employee, one narrow column per day holding a status code (P, A, L, WO …)
 * coloured like the screen, totals after the days, the company letterhead
 * above and the signature footer below.
 *
 * Used by Workforce > Monthly Attendance (Export Excel — the same grid as the
 * page) and Reports > Attendance > Muster Report (Excel and PDF).
 * Runs in the browser; exceljs / jspdf load only when a file is built.
 */

import { reportXlsxBlob, reportXlsxFileName, type ActiveFilter, type Cell } from './reportXlsx';
import { getReportBrand } from './reportBrandingClient';
import { generatedAt } from './reportBranding';
import { dayStatus, type DayStatusBucket } from './attendanceDayStatus';

export interface CodeStyle {
  label: string;
  /** "#RRGGBB" */
  fill: string;
  color: string;
  bold?: boolean;
}

/** One colour per code, shared by both files so a code reads the same everywhere. */
export const CODE_STYLE: Record<string, CodeStyle> = {
  P: { label: 'Present', fill: '#EAF3DE', color: '#27500A' },
  WFH: { label: 'Work from home', fill: '#EDE9FE', color: '#4C1D95' },
  EO: { label: 'Early out', fill: '#FAEEDA', color: '#633806' },
  HD: { label: 'Half day', fill: '#FAEEDA', color: '#633806' },
  '½': { label: 'Half day', fill: '#FAEEDA', color: '#633806' },
  A: { label: 'Absent', fill: '#E24B4A', color: '#FFFFFF', bold: true },
  LOP: { label: 'Loss of pay', fill: '#A32D2D', color: '#FFFFFF', bold: true },
  MP: { label: 'Missing punch', fill: '#F09595', color: '#501313', bold: true },
  L: { label: 'Leave', fill: '#EEEDFE', color: '#3C3489' },
  OD: { label: 'On duty', fill: '#E1F5EE', color: '#085041' },
  WO: { label: 'Weekly off', fill: '#F1EFE8', color: '#5F5E5A' },
  HO: { label: 'Holiday', fill: '#E6F1FB', color: '#0C447C' },
  H: { label: 'Holiday', fill: '#E6F1FB', color: '#0C447C' },
};

const WEEKDAY = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export const daysIn = (year: number, month: number) => new Date(year, month, 0).getDate();
export const isoDay = (year: number, month: number, day: number) => `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
export const monthTitle = (year: number, month: number) => `${MONTHS[month - 1]} ${year}`;

// ── Day classification (same rules as the Monthly Attendance grid) ─────────

export interface GridDay {
  date: string;
  status: string;
  inTime: string | null;
  outTime: string | null;
  workingMinutes: number;
  earlyOutMinutes: number;
  otMinutesCalculated: number;
  otMinutesApproved: number | null;
}

/**
 * The bucket a day cell shows. A declared holiday reads as Holiday unless the
 * employee worked it or has leave / on-duty / permission on it; a day with no
 * record is a weekly off or holiday when it is one, else 'none'.
 */
export function cellBucket(rec: GridDay | undefined, o: { holiday: boolean; weeklyOff: boolean }): DayStatusBucket {
  if (rec) {
    if (o.holiday && !rec.inTime && !rec.outTime && rec.status !== 'Leave' && rec.status !== 'OnDuty' && rec.status !== 'Permission') return 'holiday';
    return dayStatus(rec);
  }
  if (o.weeklyOff) return 'weekly-off';
  if (o.holiday) return 'holiday';
  return 'none';
}

/** Muster letters: every day a person was at work is P; OD, ½, A, L … for the rest. */
export function musterCode(rec: GridDay | undefined, bucket: DayStatusBucket): string {
  if (rec?.status === 'OnDuty') return 'OD';
  switch (bucket) {
    case 'present':
    case 'overtime':
    case 'permission':
    case 'early-out':
      return 'P';
    case 'half-day': return '½';
    case 'absent': return 'A';
    case 'lop': return 'LOP';
    case 'missing-punch': return 'MP';
    case 'leave': return 'L';
    case 'weekly-off': return 'WO';
    case 'holiday': return 'HO';
    default: return '';
  }
}

// ── The file ────────────────────────────────────────────────────────────────

export interface GridColumn {
  header: string;
  /** Excel width in characters. */
  width?: number;
}

export interface AttendanceGridSheet {
  title: string;
  subtitle?: string;
  filters?: ActiveFilter[];
  year: number;
  month: number;
  /** The day columns as YYYY-MM-DD when they are not the calendar month's (salary cycle). */
  dates?: string[];
  /** Columns before the days (Emp ID, Name …). */
  lead: GridColumn[];
  /** Columns after the days (totals). */
  tail: GridColumn[];
  rows: { lead: Cell[]; days: string[]; tail: Cell[] }[];
  /** A line under the grid with one value per day, e.g. how many were present. */
  dayTotals?: { label: string; values: Cell[] };
  /** Codes to explain under the title, in this order. */
  legend: string[];
}

function legendText(codes: string[]): string {
  return `Legend: ${codes.map((c) => `${c} ${CODE_STYLE[c]?.label ?? c}`).join(' · ')}`;
}

function table(s: AttendanceGridSheet) {
  const dates = s.dates ?? Array.from({ length: daysIn(s.year, s.month) }, (_, i) => isoDay(s.year, s.month, i + 1));
  const n = dates.length;
  const dayHeads = dates.map((iso) => `${Number(iso.slice(8, 10))}\n${WEEKDAY[new Date(`${iso}T00:00:00Z`).getUTCDay()]}`);
  const headers = [...s.lead.map((c) => c.header), ...dayHeads, ...s.tail.map((c) => c.header)];
  const rows: Cell[][] = s.rows.map((r) => [...r.lead, ...Array.from({ length: n }, (_, i) => r.days[i] || null), ...r.tail]);
  if (s.dayTotals) {
    rows.push([s.dayTotals.label, ...s.lead.slice(1).map(() => null), ...s.dayTotals.values, ...s.tail.map(() => null)]);
  }
  return { n, headers, rows };
}

export async function attendanceGridXlsxBlob(s: AttendanceGridSheet): Promise<Blob> {
  const { n, headers, rows } = table(s);
  const first = s.lead.length;
  const last = first + n - 1;
  return reportXlsxBlob(headers, rows, {
    title: s.title,
    subtitle: [s.subtitle, legendText(s.legend)].filter(Boolean).join(' · '),
    filters: s.filters,
    columns: [
      ...s.lead.map((c) => ({ width: c.width })),
      ...Array.from({ length: n }, () => ({ width: 4.6, center: true })),
      ...s.tail.map((c) => ({ width: c.width ?? 8, center: true, numFmt: 'General' })),
    ],
    cellStyle: (col, value) => {
      if (col < first || col > last || typeof value !== 'string') return null;
      return CODE_STYLE[value] ?? null;
    },
  });
}

export function attendanceGridFileName(s: AttendanceGridSheet, ext: 'xlsx' | 'pdf'): string {
  return reportXlsxFileName({ title: s.title, filters: s.filters }).replace(/\.xlsx$/, `.${ext}`);
}

const hexRgb = (hex: string): [number, number, number] => {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
};

/** The same grid as a landscape PDF (A3 for a full month), with the letterhead and signature lines. */
export async function attendanceGridPdfBlob(s: AttendanceGridSheet): Promise<Blob> {
  const [{ jsPDF }, autoTable, brand] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable').then((m) => m.default),
    getReportBrand(),
  ]);
  const { n, headers, rows } = table(s);
  const doc = new jsPDF({ orientation: 'l', unit: 'mm', format: headers.length > 30 ? 'a3' : 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const M = 8;

  let y = M + 2;
  if (brand?.logo) {
    try {
      const h = 14;
      const w = Math.min(40, (brand.logo.width / brand.logo.height) * h);
      doc.addImage(`data:image/${brand.logo.extension};base64,${brand.logo.base64}`, brand.logo.extension.toUpperCase(), M, M, w, h);
    } catch {
      /* a bad logo never stops the report */
    }
  }
  if (brand?.sukiLogo) {
    try {
      const h = 7;
      const w = (brand.sukiLogo.width / brand.sukiLogo.height) * h;
      doc.addImage(`data:image/${brand.sukiLogo.extension};base64,${brand.sukiLogo.base64}`, brand.sukiLogo.extension.toUpperCase(), W - M - w, M, w, h);
    } catch {
      /* ignore */
    }
  }
  const center = (text: string, size: number, bold = false, gray = false) => {
    if (!text) return;
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(size);
    doc.setTextColor(gray ? 107 : 31, gray ? 114 : 41, gray ? 128 : 55);
    doc.text(text, W / 2, y, { align: 'center', maxWidth: W - 2 * M - 90 });
    y += size * 0.45 + 1;
  };
  center(brand?.name ?? '', 14, true);
  center(brand?.address ?? '', 8, false, true);
  center(s.title, 11, true);
  const filterText = s.filters?.length ? `Filtered by ${s.filters.map((f) => `${f.label}: ${f.value}`).join(' · ')}` : '';
  center([s.subtitle, filterText].filter(Boolean).join(' · '), 8, false, true);
  center(legendText(s.legend), 7, false, true);

  const first = s.lead.length;
  const last = first + n - 1;
  // jspdf's built-in font has no "½": draw half days as "HD" in the PDF.
  const pdfText = (v: Cell) => (v === '½' ? 'HD' : v == null ? '' : String(v));
  autoTable(doc, {
    head: [headers.map((h) => h)],
    body: rows.map((r) => r.map(pdfText)),
    startY: y + 1,
    theme: 'grid',
    margin: { left: M, right: M },
    styles: { fontSize: 6.5, cellPadding: 0.8, halign: 'center', valign: 'middle', lineColor: [215, 222, 234], lineWidth: 0.1, overflow: 'linebreak' },
    headStyles: { fillColor: [30, 58, 138], textColor: 255, fontStyle: 'bold', fontSize: 6.5 },
    columnStyles: Object.fromEntries(s.lead.map((_, i) => [i, { halign: 'left' as const }])),
    didParseCell: (d) => {
      if (d.section !== 'body') return;
      const raw = rows[d.row.index]?.[d.column.index];
      if (d.row.index === rows.length - 1 && s.dayTotals) {
        d.cell.styles.fontStyle = 'bold';
        d.cell.styles.fillColor = [232, 238, 251];
        return;
      }
      if (d.column.index < first || d.column.index > last || typeof raw !== 'string') return;
      const st = CODE_STYLE[raw];
      if (!st) return;
      d.cell.styles.fillColor = hexRgb(st.fill);
      d.cell.styles.textColor = hexRgb(st.color);
      if (st.bold) d.cell.styles.fontStyle = 'bold';
    },
  });

  // Signature lines and the system-generated note.
  const docWithTable = doc as unknown as { lastAutoTable?: { finalY: number } };
  let fy = (docWithTable.lastAutoTable?.finalY ?? y) + 16;
  const H = doc.internal.pageSize.getHeight();
  if (fy > H - 20) {
    doc.addPage();
    fy = M + 16;
  }
  const labels = ['Prepared by', 'Checked by', brand?.signatoryTitle || 'Authorised Signatory'];
  const seg = (W - 2 * M) / 3;
  doc.setDrawColor(31, 41, 55);
  doc.setTextColor(31, 41, 55);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  labels.forEach((t, i) => {
    const x0 = M + i * seg + 10;
    const x1 = M + (i + 1) * seg - 10;
    doc.line(x0, fy, x1, fy);
    doc.text(t, (x0 + x1) / 2, fy + 4, { align: 'center' });
  });
  if (brand?.signatoryName) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.text(brand.signatoryName, M + 2.5 * seg, fy + 8, { align: 'center' });
  }
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(8);
  doc.setTextColor(107, 114, 128);
  doc.text(`This is a system generated report, generated on ${generatedAt()}${brand?.generatedBy ? ` by ${brand.generatedBy}` : ''}.`, M, fy + 14);

  // Page numbers.
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(107, 114, 128);
    doc.text(`${s.title} · Page ${p} of ${pages}`, W - M, H - 4, { align: 'right' });
  }
  return doc.output('blob');
}
