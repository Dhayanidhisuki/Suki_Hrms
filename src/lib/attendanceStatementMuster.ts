/**
 * Attendance Statement in muster form (2026-11-29): one block of lines per
 * employee (Status, In, Out, Hrs, Late, Early, OT …), one column per day, the
 * statement's own totals after the days.
 *
 * Shared by the screen grid (src/components/reports/StatementMuster.tsx) and
 * the Excel file, so both show the same value in the same cell. Everything
 * comes from the rows GET /api/reports/attendance/statement already returns —
 * the day's saved status decides the letter, so the letters add up to the
 * Present / Absent / Leave … totals beside them.
 */

import { CODE_STYLE, type CodeStyle } from './attendanceGrid';
import { empId, EMP_ID_LABEL } from './employeeId';
import { reportXlsxBlob, reportXlsxFileName, type ActiveFilter, type Cell } from './reportXlsx';

export interface StatementDay {
  id: number;
  date: string;
  dayOfWeek: string;
  shiftCode: string;
  shiftName: string;
  shiftTime: string;
  status: string;
  inTime: string;
  outTime: string;
  workingMinutes: number;
  workingHours: number;
  lateMinutes: number;
  earlyOutMinutes: number;
  otMinutesCalculated: number;
  otMinutesApproved: number | null;
  otApprovalStatus: string;
  otSettlementType: string;
  lomApprovalStatus: string;
  lomApprovedMinutes: number | null;
  isHolidayWorked: boolean;
  isWeeklyOffWorked: boolean;
  source: string;
  remarks: string | null;
}

export interface StatementRow {
  id: number;
  employeeCode: string;
  oldEmployeeCode: string | null;
  employeeName: string;
  department: string;
  designation: string;
  summary: {
    totalWorkingDays: number;
    payableDays: number;
    presentDays: number;
    absentDays: number;
    leaveDays: number;
    lopDays: number;
    otMinutesTotal: number;
    lateMinutesTotal: number;
    earlyOutMinutesTotal: number;
    holidayWorkedDays: number;
    permissionHours: number;
    permissionExcessHours: number;
    elDays: number;
    clDays: number;
    slDays: number;
    mlDays: number;
    plDays: number;
    compOffDays: number;
    otherLeaveDays: number;
    status: string;
  } | null;
  dailyBreakdown: StatementDay[];
  totalDays: number;
  presentDays: number;
  absentDays: number;
  halfDays: number;
  weeklyOffDays: number;
  holidayDays: number;
  leaveDays: number;
  onDutyDays: number;
  lopDays: number;
  missingPunchDays: number;
  permissionDays: number;
}

// A week / day has no monthly summary: total the days shown instead.
export const otMinOf = (r: StatementRow) => r.summary?.otMinutesTotal ?? r.dailyBreakdown.reduce((a, d) => a + (d.otMinutesCalculated ?? 0), 0);
export const lateMinOf = (r: StatementRow) => r.summary?.lateMinutesTotal ?? r.dailyBreakdown.reduce((a, d) => a + (d.lateMinutes ?? 0), 0);

// ── Lines ──────────────────────────────────────────────────────────────────

export type StatementLineKey = 'status' | 'shift' | 'in' | 'out' | 'hrs' | 'late' | 'early' | 'ot';

export const STATEMENT_LINES: { key: StatementLineKey; label: string; title: string }[] = [
  { key: 'status', label: 'Status', title: 'Attendance status of the day' },
  { key: 'shift', label: 'Shift', title: 'Shift code' },
  { key: 'in', label: 'In', title: 'In time' },
  { key: 'out', label: 'Out', title: 'Out time' },
  { key: 'hrs', label: 'Hrs', title: 'Working hours' },
  { key: 'late', label: 'Late', title: 'Late minutes (after grace)' },
  { key: 'early', label: 'Early', title: 'Early-out minutes' },
  { key: 'ot', label: 'OT', title: 'OT minutes (calculated)' },
];

/** Lines a user may switch off; Status always shows. */
export const OPTIONAL_LINES = STATEMENT_LINES.filter((l) => l.key !== 'status');
export const DEFAULT_LINES: StatementLineKey[] = ['in', 'out', 'hrs', 'late', 'early', 'ot'];

/** The lines to draw, in their fixed order. */
export function shownLines(picked: readonly StatementLineKey[]) {
  return STATEMENT_LINES.filter((l) => l.key === 'status' || picked.includes(l.key));
}

// ── Status letters ─────────────────────────────────────────────────────────

const CODE_BY_STATUS: Record<string, string> = {
  Present: 'P',
  Absent: 'A',
  HalfDay: '½',
  Leave: 'L',
  OnDuty: 'OD',
  WeeklyOff: 'WO',
  Holiday: 'HO',
  LOP: 'LOP',
  MissingPunch: 'MP',
  Permission: 'PR',
};

export const STATEMENT_CODE_STYLE: Record<string, CodeStyle> = {
  ...CODE_STYLE,
  PR: { label: 'Permission', fill: '#FAEEDA', color: '#633806' },
};

export const STATEMENT_LEGEND = ['P', 'A', '½', 'L', 'OD', 'PR', 'WO', 'HO', 'LOP', 'MP'];

export const statementCode = (status: string) => CODE_BY_STATUS[status] ?? status;

const time = (t: string) => (!t || t === '—' ? '' : t.slice(0, 5));

/** What one line shows for one day; '' when there is nothing to show. */
export function lineValue(d: StatementDay | undefined, key: StatementLineKey): string | number {
  if (!d) return '';
  switch (key) {
    case 'status': return statementCode(d.status);
    case 'shift': return d.shiftCode === '—' ? '' : d.shiftCode;
    case 'in': return time(d.inTime);
    case 'out': return time(d.outTime);
    case 'hrs': return d.workingMinutes > 0 ? d.workingHours : '';
    case 'late': return d.lateMinutes > 0 ? d.lateMinutes : '';
    case 'early': return d.earlyOutMinutes > 0 ? d.earlyOutMinutes : '';
    case 'ot': return d.otMinutesCalculated > 0 ? d.otMinutesCalculated : '';
  }
}

/** Hover text for a day: the details that have no line of their own. */
export function dayNote(d: StatementDay): string {
  const parts = [`${d.date} (${d.dayOfWeek}): ${d.status}`];
  if (d.shiftCode !== '—') parts.push(`Shift ${d.shiftCode}${d.shiftTime !== '—' ? ` ${d.shiftTime}` : ''}`);
  if (d.otMinutesCalculated > 0 || d.otMinutesApproved != null) {
    parts.push(`OT ${d.otMinutesCalculated} min${d.otMinutesApproved != null ? `, approved ${d.otMinutesApproved}` : ''}${d.otApprovalStatus !== '—' ? ` (${d.otApprovalStatus})` : ''}${d.otSettlementType !== '—' ? `, ${d.otSettlementType}` : ''}`);
  }
  if (d.lomApprovalStatus !== '—' && d.lomApprovalStatus !== 'not_applicable') {
    parts.push(`LOM ${d.lomApprovalStatus}${d.lomApprovedMinutes ? ` (${d.lomApprovedMinutes} min)` : ''}`);
  }
  if (d.isHolidayWorked) parts.push('Holiday worked');
  if (d.isWeeklyOffWorked) parts.push('Weekly off worked');
  if (d.remarks) parts.push(d.remarks);
  return parts.join(' · ');
}

// ── Totals (the same figures the list shows) ───────────────────────────────

export const STATEMENT_TOTALS: { key: string; label: string; get: (r: StatementRow) => number; tone?: 'good' | 'bad' }[] = [
  { key: 'days', label: 'Days', get: (r) => r.totalDays },
  { key: 'present', label: 'Present', get: (r) => r.presentDays, tone: 'good' },
  { key: 'absent', label: 'Absent', get: (r) => r.absentDays, tone: 'bad' },
  { key: 'leave', label: 'Leave', get: (r) => r.leaveDays },
  { key: 'lop', label: 'LOP', get: (r) => r.lopDays, tone: 'bad' },
  { key: 'wo', label: 'W/Off', get: (r) => r.weeklyOffDays },
  { key: 'ho', label: 'Holiday', get: (r) => r.holidayDays },
  { key: 'ot', label: 'OT Min', get: (r) => otMinOf(r) },
  { key: 'late', label: 'Late Min', get: (r) => lateMinOf(r) },
];

// ── Dates ──────────────────────────────────────────────────────────────────

/** Every day from `from` to `to`, inclusive ("YYYY-MM-DD"). */
export function datesBetween(from: string, to: string): string[] {
  const out: string[] = [];
  const end = new Date(`${to}T00:00:00Z`).getTime();
  for (let t = new Date(`${from}T00:00:00Z`).getTime(); t <= end && out.length < 62; t += 86400000) {
    out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out;
}

export const weekdayOf = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay();

// ── Excel ──────────────────────────────────────────────────────────────────

const WEEKDAY = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

export interface StatementMusterSheet {
  title: string;
  subtitle?: string;
  filters?: ActiveFilter[];
  dates: string[];
  lines: readonly StatementLineKey[];
  rows: StatementRow[];
}

/**
 * The muster as a workbook: Emp ID, Name, Department and Line before the days,
 * one row per line per employee, totals on each employee's Status row. Filter
 * the Line column in Excel to see one line (say, only In times) for everyone.
 */
export async function statementMusterXlsxBlob(s: StatementMusterSheet): Promise<Blob> {
  const lines = shownLines(s.lines);
  const LEAD = 4;
  const LINE_COL = 3;
  const n = s.dates.length;
  const withStatus = s.rows.some((r) => r.summary);
  const headers = [
    EMP_ID_LABEL, 'Name', 'Department', 'Line',
    ...s.dates.map((iso) => `${Number(iso.slice(8, 10))}\n${WEEKDAY[weekdayOf(iso)]}`),
    ...STATEMENT_TOTALS.map((t) => t.label),
    ...(withStatus ? ['Month Status'] : []),
  ];
  const rows: Cell[][] = [];
  for (const r of s.rows) {
    const byDate = new Map(r.dailyBreakdown.map((d) => [d.date, d]));
    for (const line of lines) {
      const first = line.key === 'status';
      rows.push([
        empId(r), r.employeeName, r.department, line.label,
        ...s.dates.map((iso) => { const v = lineValue(byDate.get(iso), line.key); return v === '' ? null : v; }),
        ...STATEMENT_TOTALS.map((t) => (first ? t.get(r) : null)),
        ...(withStatus ? [first ? r.summary?.status ?? '—' : null] : []),
      ]);
    }
  }
  const legend = `Legend: ${STATEMENT_LEGEND.map((c) => `${c} ${STATEMENT_CODE_STYLE[c]?.label ?? c}`).join(' · ')}`;
  return reportXlsxBlob(headers, rows, {
    title: s.title,
    subtitle: [s.subtitle, legend].filter(Boolean).join(' · '),
    filters: s.filters,
    columns: [
      { width: 11 }, { width: 24 }, { width: 18 }, { width: 7 },
      ...Array.from({ length: n }, () => ({ width: 6.4, center: true, numFmt: 'General' })),
      ...STATEMENT_TOTALS.map(() => ({ width: 8.5, center: true, numFmt: 'General' })),
      ...(withStatus ? [{ width: 13, center: true }] : []),
    ],
    cellStyle: (col, value, row) => {
      const line = row[LINE_COL];
      // Each employee's block starts at its Status row: make that row's name cells bold.
      if (col < LEAD) return line === 'Status' ? { bold: true } : null;
      if (col >= LEAD + n || value == null) return null;
      if (line === 'Status') return typeof value === 'string' ? STATEMENT_CODE_STYLE[value] ?? null : null;
      if (line === 'Late' || line === 'Early') return { color: '#A32D2D' };
      if (line === 'OT') return { color: '#27500A' };
      return null;
    },
  });
}

export function statementMusterFileName(s: Pick<StatementMusterSheet, 'title' | 'filters'>): string {
  return reportXlsxFileName({ title: s.title, filters: s.filters });
}
