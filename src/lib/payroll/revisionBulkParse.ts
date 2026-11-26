/**
 * Reads a filled Salary Revision bulk-upload file into BulkRowInput rows.
 * Runs in the browser (SheetJS). The header row is found by its "Emp ID" cell,
 * so the letterhead rows above it never matter; columns are matched by name,
 * so a reordered or trimmed sheet still reads.
 */

import * as XLSX from 'xlsx';
import { COL, TEMPLATE_SHEET, MAX_BULK_ROWS, revisionTypeCode, type BulkRowInput } from './revisionBulkTypes';
import type { RevisionMethod } from './revisionSplit';

export interface ParsedUpload {
  rows: BulkRowInput[];
  /** Rows with an Emp ID but no amount — nothing to revise, left out. */
  skippedNoAmount: number;
}

const norm = (s: unknown) => String(s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

/** A number typed any usual way: "4,500", "₹4500", "10%", " 12.5 ". null = blank, NaN = not a number. */
export function readNumber(v: unknown): number | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : NaN;
  const s = String(v).replace(/[₹,%\s]/g, '').replace(/^rs\.?/i, '');
  if (s === '') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

const pad = (n: number) => String(n).padStart(2, '0');
function iso(y: number, m: number, d: number): string {
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return '';
  return `${y}-${pad(m)}-${pad(d)}`;
}

/** YYYY-MM-DD from an Excel date serial, a Date, or text like 01-04-2026, 1/4/2026, 2026-04-01. '' when unreadable. */
export function readDate(v: unknown): string {
  if (v === null || v === undefined || v === '') return '';
  if (typeof v === 'number') {
    const p = XLSX.SSF.parse_date_code(v);
    return p ? iso(p.y, p.m, p.d) : '';
  }
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? '' : iso(v.getFullYear(), v.getMonth() + 1, v.getDate());
  const s = String(v).trim();
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s);
  if (m) return iso(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(s);
  if (m) return iso(Number(m[3]), Number(m[2]), Number(m[1]));
  const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  m = /^(\d{1,2})[-\s/]([a-z]{3})[a-z]*[-\s/](\d{4})$/i.exec(s);
  if (m && MONTHS.includes(m[2].toLowerCase())) return iso(Number(m[3]), MONTHS.indexOf(m[2].toLowerCase()) + 1, Number(m[1]));
  return '';
}

/** Rows of one sheet as raw cell values (numbers stay numbers, dates stay serials). */
function sheetRows(ws: XLSX.WorkSheet): unknown[][] {
  return XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, defval: null, blankrows: true });
}

export function parseRevisionWorkbook(buf: ArrayBuffer): ParsedUpload {
  const wb = XLSX.read(buf, { type: 'array' });
  const names = [TEMPLATE_SHEET, ...wb.SheetNames.filter((n) => n !== TEMPLATE_SHEET)].filter((n) => wb.Sheets[n]);

  for (const name of names) {
    const grid = sheetRows(wb.Sheets[name]);
    const headerIdx = grid.findIndex((r) => r.some((c) => norm(c) === norm(COL.empId)));
    if (headerIdx < 0) continue;
    const header = grid[headerIdx].map(norm);
    // By exact name, else by the start of it ("Increment %" also matches "Increment % (of gross)").
    const col = (label: string) => {
      const want = norm(label);
      const exact = header.indexOf(want);
      if (exact >= 0) return exact;
      const short = want.replace(/\s*\(.*\)$/, '');
      return header.findIndex((h) => h === short || h.startsWith(short));
    };
    const at = {
      empId: col(COL.empId),
      name: col(COL.name),
      currentGross: col(COL.currentGross),
      revisionType: col(COL.revisionType),
      incrementPercent: col(COL.incrementPercent),
      incrementAmount: col(COL.incrementAmount),
      revisedGross: col(COL.revisedGross),
      effectiveFrom: col(COL.effectiveFrom),
      remarks: col(COL.remarks),
    };
    const get = (r: unknown[], i: number) => (i >= 0 ? r[i] : null);

    const rows: BulkRowInput[] = [];
    let skippedNoAmount = 0;
    for (let i = headerIdx + 1; i < grid.length; i++) {
      const r = grid[i];
      const empId = String(get(r, at.empId) ?? '').trim();
      if (!empId) continue;
      const amounts: { method: RevisionMethod; label: string; raw: unknown }[] = [
        { method: 'PERCENTAGE', label: 'Increment %', raw: get(r, at.incrementPercent) },
        { method: 'FIXED_AMOUNT', label: 'Increment Amount', raw: get(r, at.incrementAmount) },
        { method: 'REVISED_GROSS', label: 'Revised Gross', raw: get(r, at.revisedGross) },
      ];
      const filled = amounts.map((a) => ({ ...a, n: readNumber(a.raw) })).filter((a) => a.n !== null);
      if (filled.length === 0) {
        skippedNoAmount++;
        continue;
      }
      const readErrors: string[] = [];
      let method: RevisionMethod | null = null;
      let value: number | null = null;
      if (filled.length > 1) {
        readErrors.push(`${filled.map((a) => `${a.label} (${String(a.raw).trim()})`).join(' and ')} are both filled — keep one`);
      } else if (Number.isNaN(filled[0].n)) {
        readErrors.push(`${filled[0].label} "${String(filled[0].raw).trim()}" is not a number`);
        method = filled[0].method;
      } else {
        method = filled[0].method;
        value = filled[0].n;
      }
      const dateRaw = get(r, at.effectiveFrom);
      const effectiveFrom = readDate(dateRaw);
      if (!effectiveFrom && dateRaw !== null && String(dateRaw).trim() !== '') {
        readErrors.push(`Effective From "${String(dateRaw).trim()}" is not a date — use DD-MM-YYYY`);
      }
      const typeRaw = String(get(r, at.revisionType) ?? '').trim();
      const revisionType = revisionTypeCode(typeRaw);
      if (typeRaw && !revisionType) readErrors.push(`Revision Type "${typeRaw}" is not one of Annual Increment, Promotion, Special`);
      const fileGross = readNumber(get(r, at.currentGross));

      rows.push({
        key: `r${i + 1}`,
        row: i + 1,
        empId,
        name: String(get(r, at.name) ?? '').trim() || undefined,
        fileCurrentGross: fileGross === null || Number.isNaN(fileGross) ? null : fileGross,
        revisionType,
        method,
        value,
        effectiveFrom,
        remarks: String(get(r, at.remarks) ?? '').trim().slice(0, 500),
        readErrors: readErrors.length ? readErrors : undefined,
      });
      if (rows.length > MAX_BULK_ROWS) {
        throw new Error(`The file has more than ${MAX_BULK_ROWS} rows to revise. Split it into smaller files.`);
      }
    }
    return { rows, skippedNoAmount };
  }
  throw new Error('No "Emp ID" column found. Use the template from Bulk Upload › Download template.');
}
