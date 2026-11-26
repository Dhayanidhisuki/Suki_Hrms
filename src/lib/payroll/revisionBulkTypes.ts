/**
 * Shapes and labels for the Salary Revision bulk upload (2026-11-26), shared by
 * the page (src/components/payroll/RevisionBulkUpload.tsx), the file reader
 * (revisionBulkParse.ts) and the server (revisionBulk.ts + the
 * /api/payroll/revisions/bulk routes). No server imports here.
 */

import type { RevisionMethod, SplitRow } from './revisionSplit';

export const REVISION_TYPES = [
  { code: 'ANNUAL_INCREMENT', label: 'Annual Increment' },
  { code: 'PROMOTION', label: 'Promotion' },
  { code: 'SPECIAL', label: 'Special' },
] as const;
export type RevisionTypeCode = (typeof REVISION_TYPES)[number]['code'];

export const revisionTypeLabel = (code: string) => REVISION_TYPES.find((t) => t.code === code)?.label ?? code;

/** A revision type code from what was typed in the file: a label or a code, any case. */
export function revisionTypeCode(text: string): RevisionTypeCode | '' {
  const t = text.trim().toLowerCase().replace(/[\s_-]+/g, ' ');
  if (!t) return '';
  const hit = REVISION_TYPES.find((r) => r.label.toLowerCase() === t || r.code.toLowerCase().replace(/_/g, ' ') === t);
  return hit?.code ?? '';
}

/** Template sheet and its columns, in order. The file reader finds them by name. */
export const TEMPLATE_SHEET = 'Salary Revision';
export const COL = {
  empId: 'Emp ID',
  name: 'Employee Name',
  department: 'Department',
  designation: 'Designation',
  currentGross: 'Current Gross (₹)',
  revisionType: 'Revision Type',
  incrementPercent: 'Increment %',
  incrementAmount: 'Increment Amount (₹)',
  revisedGross: 'Revised Gross (₹)',
  effectiveFrom: 'Effective From (DD-MM-YYYY)',
  remarks: 'Remarks',
} as const;
export const TEMPLATE_COLUMNS = Object.values(COL);
/** Columns 2–5 are for reading only; the importer ignores them (except as cross-checks). */
export const READ_ONLY_COLUMNS: readonly string[] = [COL.name, COL.department, COL.designation, COL.currentGross];
/** Extra last column on the "rows with problems" file. */
export const ISSUES_COLUMN = 'Problems';

/** Increments above this % get a warning. */
export const HIGH_INCREMENT_PERCENT = 30;
/** Effective dates further ahead than this many months get a warning. */
export const FUTURE_MONTHS_WARNING = 3;
/** Most rows one upload may hold. */
export const MAX_BULK_ROWS = 2000;

export const METHOD_LABEL: Record<RevisionMethod, string> = {
  PERCENTAGE: '%',
  FIXED_AMOUNT: '₹ +',
  REVISED_GROSS: 'New gross',
};

/** One row as read from the file (and as edited on screen). Sent to the check / create routes. */
export interface BulkRowInput {
  /** Stable id for the row on screen. */
  key: string;
  /** Excel row number, for messages. */
  row: number;
  empId: string;
  /** Name in the file — only a cross-check. */
  name?: string;
  /** Current gross in the file — only a cross-check. */
  fileCurrentGross?: number | null;
  revisionType: RevisionTypeCode | '';
  method: RevisionMethod | null;
  value: number | null;
  /** YYYY-MM-DD, or '' when missing / unreadable. */
  effectiveFrom: string;
  remarks: string;
  /** Component amounts HR changed on screen; left out = split automatically. */
  components?: { salaryComponentId: number; revisedAmount: number }[];
  /** Problems found while reading the file (e.g. two amount columns filled). Cleared once HR edits the row. */
  readErrors?: string[];
}

export interface ArrearEstimate {
  /** Net arrear over all affected months. */
  total: number;
  months: number;
  /** "Apr 2026" … "Oct 2026". */
  from: string;
  to: string;
}

/** What the server says about one row. */
export interface BulkRowResult {
  key: string;
  employeeId: number | null;
  employeeCode: string;
  employeeName: string;
  department: string;
  designation: string;
  currentGross: number | null;
  revisedGross: number | null;
  incrementAmount: number | null;
  incrementPercent: number | null;
  components: SplitRow[];
  arrear: ArrearEstimate | null;
  errors: string[];
  warnings: string[];
  notes: string[];
}

export interface BulkCheckResponse {
  results: BulkRowResult[];
  /** Salary Revision approval flow is on hold: drafts only. */
  flowOnHold: boolean;
}

export interface BulkCreateResponse {
  results: { key: string; ok: boolean; id?: number; status?: string; error?: string }[];
}

export type RowState = 'error' | 'warning' | 'ready';
export const rowState = (r: Pick<BulkRowResult, 'errors' | 'warnings'>): RowState =>
  r.errors.length ? 'error' : r.warnings.length ? 'warning' : 'ready';
