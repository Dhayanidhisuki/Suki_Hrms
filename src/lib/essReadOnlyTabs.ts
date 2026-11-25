/**
 * Pure formatting helpers for the read-only ESS My Profile tabs (Job &
 * Employment, Salary, Benefits, Assets, Projects, Training, KPI / KRA).
 * No DB / React imports, so they unit-test on their own.
 */

/** "—" for empty values, so a blank field never renders as nothing. */
export const DASH = '—';

/** dd/mm/yyyy (en-IN, UTC so a date-only column never shifts a day). */
export function fmtDate(v: unknown): string {
  if (!v) return DASH;
  const d = new Date(String(v));
  return Number.isNaN(d.getTime()) ? DASH : d.toLocaleDateString('en-IN', { timeZone: 'UTC' });
}

export function fmtBool(v: unknown): string {
  return v ? 'Yes' : 'No';
}

/** Indian-grouped number with up to 2 decimals; "—" for null / non-numeric. */
export function fmtMoney(v: unknown): string {
  if (v === null || v === undefined || v === '') return DASH;
  const n = Number(v);
  if (!Number.isFinite(n)) return DASH;
  return n.toLocaleString('en-IN', { maximumFractionDigits: 2 });
}

export function fmtPercent(v: unknown): string {
  if (v === null || v === undefined || v === '') return DASH;
  const n = Number(v);
  return Number.isFinite(n) ? `${Math.round(n * 100) / 100}%` : DASH;
}

export function fmtText(v: unknown): string {
  if (v === null || v === undefined) return DASH;
  const s = String(v).trim();
  return s || DASH;
}

/** "Kumar R (E012)" — name plus the Emp ID. */
export function fmtPerson(p: { firstName?: string | null; lastName?: string | null; employeeCode?: string | null; oldEmployeeCode?: string | null } | null | undefined): string {
  if (!p) return DASH;
  const name = [p.firstName, p.lastName].filter(Boolean).join(' ').trim();
  const code = p.oldEmployeeCode === undefined ? p.employeeCode?.trim() || '' : p.oldEmployeeCode?.trim() || '';
  if (!name && !code) return DASH;
  return code ? `${name} (${code})`.trim() : name;
}

const LABELS: Record<string, Record<string, string>> = {
  status: { active: 'Active', 'on-leave': 'On Leave', terminated: 'Terminated', resigned: 'Resigned' },
  shiftAssignment: { GENERAL: 'General Shift (fixed)', ROTATIONAL: 'Rotational Shift (cycles weekly)' },
  wageType: { monthly: 'Monthly', daily: 'Daily', hourly: 'Hourly' },
  paymentMode: { bank: 'Bank', cash: 'Cash', cheque: 'Cheque' },
};

/** Display label for a stored enum value (same wording as the admin dropdowns). */
export function labelFor(kind: keyof typeof LABELS, value: unknown): string {
  if (value === null || value === undefined || value === '') return DASH;
  const key = String(value);
  return LABELS[kind][key] ?? key;
}

export interface SalaryComponentLine {
  name: string;
  code: string;
  type: string;
  amount: number;
}

/** Splits a revision's components into earnings / deductions / other, keeping order. */
export function splitSalaryComponents(lines: SalaryComponentLine[]): {
  earnings: SalaryComponentLine[];
  deductions: SalaryComponentLine[];
  other: SalaryComponentLine[];
  earningsTotal: number;
  deductionsTotal: number;
} {
  const earnings = lines.filter((l) => l.type === 'earning');
  const deductions = lines.filter((l) => l.type === 'deduction');
  const other = lines.filter((l) => l.type !== 'earning' && l.type !== 'deduction');
  const sum = (xs: SalaryComponentLine[]) => Math.round(xs.reduce((s, l) => s + l.amount, 0) * 100) / 100;
  return { earnings, deductions, other, earningsTotal: sum(earnings), deductionsTotal: sum(deductions) };
}
