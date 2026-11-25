/**
 * The bank transfer file's format (Masters > Bank File Templates): which columns
 * a template may ask for and how its rows are written. Pure — no database.
 */

export interface BankColumn {
  field: string;
  label?: string;
  width?: number;
  pad?: 'left' | 'right';
  /** Constant for every row (Client_Code, Product_Code…). Blank = the field's own value, if it has one. */
  value?: string;
}

/** Field → what it holds, as listed on the template form. */
export const BANK_FIELDS: Record<string, string> = {
  employeeCode: 'Emp ID',
  employeeName: 'Name',
  accountNumber: 'Account number',
  ifscCode: 'IFSC',
  bankName: 'Bank',
  branchName: 'Branch',
  netSalary: 'Net salary',
  grossEarnings: 'Gross',
  paymentDate: 'Payment date chosen when the file is made',
  month: 'Month number',
  year: 'Year',
  payrollRunId: 'Payroll run number',
  serialNo: 'Row number',
};

/** Other spellings saved templates use. */
const ALIASES: Record<string, string> = {
  bankaccountno: 'accountNumber',
  accountno: 'accountNumber',
  accountnumber: 'accountNumber',
  bankaccountnumber: 'accountNumber',
  ifsc: 'ifscCode',
  ifsccode: 'ifscCode',
  empid: 'employeeCode',
  employeecode: 'employeeCode',
  name: 'employeeName',
  employeename: 'employeeName',
  beneficiaryname: 'employeeName',
  amount: 'netSalary',
  netpay: 'netSalary',
  netsalary: 'netSalary',
  branch: 'branchName',
  bank: 'bankName',
  slno: 'serialNo',
  serialno: 'serialNo',
};

/** The known field a template's field name means, or null. */
export function bankField(name: string): string | null {
  if (Object.hasOwn(BANK_FIELDS, name)) return name;
  const key = name.toLowerCase().replace(/[^a-z]/g, '');
  return Object.hasOwn(ALIASES, key) ? ALIASES[key] : null;
}

/** The template's columns, or what is wrong with the mapping text. */
export function parseBankColumns(text: string): { columns: BankColumn[] } | { error: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { error: 'Column mapping is not valid JSON' };
  }
  if (!Array.isArray(raw) || raw.length === 0) return { error: 'Column mapping must be a list with at least one column' };
  const columns: BankColumn[] = [];
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i] as Partial<BankColumn> | null;
    if (!c || typeof c !== 'object' || typeof c.field !== 'string' || !c.field.trim()) return { error: `Column ${i + 1} has no field` };
    columns.push({
      field: c.field.trim(),
      label: c.label === undefined ? undefined : String(c.label),
      width: Number(c.width) > 0 ? Math.floor(Number(c.width)) : undefined,
      pad: c.pad === 'left' ? 'left' : c.pad === 'right' ? 'right' : undefined,
      value: c.value === undefined || c.value === null ? undefined : String(c.value),
    });
  }
  return { columns };
}

/** Why a mapping cannot be saved, or null. A column with no value must name a field the file can fill. */
export function columnMappingProblem(text: string): string | null {
  const parsed = parseBankColumns(text);
  if ('error' in parsed) return parsed.error;
  for (const c of parsed.columns) {
    if (c.value === undefined && !bankField(c.field)) {
      return `"${c.field}" is not a known field. Use ${Object.keys(BANK_FIELDS).join(', ')}, or give the column a fixed "value"`;
    }
  }
  return null;
}

/** One row's cells. */
export function bankRow(columns: BankColumn[], values: Record<string, string>): string[] {
  return columns.map((c) => {
    if (c.value) return c.value;
    const field = bankField(c.field);
    return field ? values[field] ?? '' : '';
  });
}

/** "TOTAL|{count}|{total}" — doubled braces and {sum} / {amount} mean the same. */
export function bankFooter(template: string, count: number, total: number): string {
  return template.replace(/\{\{?\s*(count|total|sum|amount)\s*\}?\}/gi, (_, key: string) => (key.toLowerCase() === 'count' ? String(count) : total.toFixed(2)));
}

const oneLine = (s: string) => s.replace(/[\r\n]+/g, ' ');

/** One line of a text file: CSV quotes a cell that holds the separator, TXT drops it, FIXED_WIDTH pads and cuts to the width. */
export function bankLine(cells: string[], columns: BankColumn[], format: string, delimiter: string): string {
  if (format === 'FIXED_WIDTH') {
    return cells
      .map((cell, i) => {
        const w = columns[i]?.width;
        const text = oneLine(cell);
        if (!w) return text;
        return columns[i].pad === 'left' ? text.padStart(w).slice(-w) : text.padEnd(w).slice(0, w);
      })
      .join('');
  }
  if (format === 'CSV') {
    return cells.map((c) => (c.includes(delimiter) || /["\r\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(delimiter);
  }
  return cells.map((c) => oneLine(delimiter ? c.split(delimiter).join(' ') : c)).join(delimiter);
}

export function bankFileExt(format: string): 'xlsx' | 'txt' | 'csv' {
  return format === 'XLSX' ? 'xlsx' : format === 'TXT' || format === 'FIXED_WIDTH' ? 'txt' : 'csv';
}
