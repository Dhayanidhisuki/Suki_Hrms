/**
 * Admin-drawn value layout for a flat/image PDF template.
 *
 * Client-safe (no server imports): used by the visual editor and by the PDF
 * generators. Coordinates are PDF user space — points, origin bottom-left —
 * so what the editor saves is exactly what pdf-lib draws.
 *
 * Table rows: cells named like `earn_1_name` describe ROW 1 only; with a
 * `table` block the generator repeats them down the page by `pitch`.
 */

export type LayoutCell = {
  /** Field key from the doc type's catalog, e.g. employeeName or earn_1_pay. */
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  align?: 'left' | 'right' | 'center';
  size?: number;
  bold?: boolean;
  /** Paint white first — hides a value/label baked into the uploaded PDF. */
  cover?: boolean;
};

export type TemplateLayout = {
  v: 1;
  cells: LayoutCell[];
  /** Repeat the *_1_* row cells `count` times, each `pitch` points lower. */
  table?: { count: number; pitch: number };
};

export type LayoutFieldDef = { name: string; label: string; group: string; defaultAlign?: 'left' | 'right' };

const PAYSLIP_SCALARS: LayoutFieldDef[] = [
  { name: 'month', label: 'Month - Year', group: 'Header' },
  { name: 'companyName', label: 'Company name', group: 'Header' },
  { name: 'titleLine', label: 'Title line (…FOR THE MONTH OF <month>)', group: 'Header' },
  { name: 'employeeName', label: 'Employee name', group: 'Employee' },
  { name: 'employeeCode', label: 'Employee code', group: 'Employee' },
  { name: 'department', label: 'Department', group: 'Employee' },
  { name: 'designation', label: 'Designation', group: 'Employee' },
  { name: 'dateOfJoining', label: 'Date of joining', group: 'Employee' },
  { name: 'uanNumber', label: 'UAN no', group: 'Employee' },
  { name: 'esiNumber', label: 'ESI no', group: 'Employee' },
  { name: 'pfNumber', label: 'PF no', group: 'Employee' },
  { name: 'bankName', label: 'Bank name', group: 'Employee' },
  { name: 'bankAccountNo', label: 'Bank account no', group: 'Employee' },
  { name: 'generatedDate', label: 'Generated date', group: 'Employee' },
  { name: 'workingDays', label: 'Working days (NODW)', group: 'Attendance', defaultAlign: 'right' },
  { name: 'payDays', label: 'Pay days (NOPL)', group: 'Attendance', defaultAlign: 'right' },
  { name: 'lopDays', label: 'LOP days', group: 'Attendance', defaultAlign: 'right' },
  { name: 'nopHolidays', label: 'NOPH (blank — wipes printed value)', group: 'Attendance', defaultAlign: 'right' },
  { name: 'lomDays', label: 'LOM (blank — wipes printed value)', group: 'Attendance', defaultAlign: 'right' },
  { name: 'clBalance', label: 'CL balance', group: 'Attendance' },
  { name: 'fixedGross', label: 'Salary (Fixed) total', group: 'Totals', defaultAlign: 'right' },
  { name: 'grossEarnings', label: 'Gross amount', group: 'Totals', defaultAlign: 'right' },
  { name: 'totalDeductions', label: 'Deduction amount', group: 'Totals', defaultAlign: 'right' },
  { name: 'netSalary', label: 'Net amount', group: 'Totals', defaultAlign: 'right' },
  { name: 'netSalaryWords', label: 'Net amount in words', group: 'Totals' },
];

const PAYSLIP_ROW_FIELDS: LayoutFieldDef[] = [
  { name: 'earn_1_name', label: 'Earning name (row 1)', group: 'Salary table' },
  { name: 'earn_1_fixed', label: 'Earning fixed (row 1)', group: 'Salary table', defaultAlign: 'right' },
  { name: 'earn_1_pay', label: 'Earning paid (row 1)', group: 'Salary table', defaultAlign: 'right' },
  { name: 'ded_1_name', label: 'Deduction name (row 1)', group: 'Salary table' },
  { name: 'ded_1_amt', label: 'Deduction amount (row 1)', group: 'Salary table', defaultAlign: 'right' },
];

/** Fields the visual editor offers per doc type. Only payslip is wired so far. */
export const LAYOUT_FIELDS: Record<string, LayoutFieldDef[]> = {
  PAYSLIP: [...PAYSLIP_SCALARS, ...PAYSLIP_ROW_FIELDS],
};

export const LAYOUT_MAX_CELLS = 120;
export const LAYOUT_MAX_TABLE_ROWS = 40;

const ROW_RE = /^(earn|ded|leave)_1_(.+)$/;

/** Expand row-1 cells into every table row — what generators actually draw. */
export function expandLayout(layout: TemplateLayout): LayoutCell[] {
  const out: LayoutCell[] = [];
  const table = layout.table;
  for (const cell of layout.cells) {
    out.push(cell);
    const m = table && ROW_RE.exec(cell.name);
    if (!m || !table) continue;
    for (let n = 2; n <= table.count; n++) {
      out.push({ ...cell, name: `${m[1]}_${n}_${m[2]}`, y: cell.y - (n - 1) * table.pitch });
    }
  }
  return out;
}

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Parse + sanitise untrusted JSON into a TemplateLayout, or null if unusable. */
export function parseLayout(raw: unknown, docType?: string): TemplateLayout | null {
  let data: unknown = raw;
  if (typeof raw === 'string') {
    try {
      data = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!data || typeof data !== 'object') return null;
  const d = data as { cells?: unknown; table?: unknown };
  if (!Array.isArray(d.cells) || d.cells.length > LAYOUT_MAX_CELLS) return null;
  const allowed = docType && LAYOUT_FIELDS[docType] ? new Set(LAYOUT_FIELDS[docType].map((f) => f.name)) : null;

  const cells: LayoutCell[] = [];
  for (const c of d.cells) {
    if (!c || typeof c !== 'object') return null;
    const cell = c as Record<string, unknown>;
    if (typeof cell.name !== 'string' || !/^[A-Za-z0-9_]{1,60}$/.test(cell.name)) return null;
    if (allowed && !allowed.has(cell.name)) return null;
    if (!num(cell.x) || !num(cell.y) || !num(cell.w) || !num(cell.h)) return null;
    if (cell.w <= 0 || cell.h <= 0 || cell.w > 2000 || cell.h > 2000) return null;
    cells.push({
      name: cell.name,
      x: cell.x,
      y: cell.y,
      w: cell.w,
      h: cell.h,
      align: cell.align === 'right' || cell.align === 'center' ? cell.align : 'left',
      size: num(cell.size) && cell.size >= 4 && cell.size <= 40 ? cell.size : 8,
      bold: cell.bold === true,
      cover: cell.cover === true,
    });
  }

  let table: TemplateLayout['table'];
  if (d.table && typeof d.table === 'object') {
    const t = d.table as Record<string, unknown>;
    if (num(t.count) && num(t.pitch) && t.pitch > 0 && t.pitch < 200) {
      table = { count: Math.min(LAYOUT_MAX_TABLE_ROWS, Math.max(1, Math.round(t.count))), pitch: t.pitch };
    }
  }
  return { v: 1, cells, ...(table ? { table } : {}) };
}
