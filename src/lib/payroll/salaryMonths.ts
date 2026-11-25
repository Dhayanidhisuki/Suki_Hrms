/**
 * Salary months behind a date range, and what their payroll lines add up to
 * per payment status — for Payroll Overview. Pure: safe in client components.
 */

import { cyclesBetween, cycleLabel, type CycleRule } from '../salaryCycle';
import { PAY_STAGES, payStage, type PayStage } from './payStage';

export interface SalaryMonth {
  year: number;
  month: number;
  /** First and last date, "YYYY-MM-DD". */
  from: string;
  to: string;
  /** "26 Oct – 25 Nov 2026" */
  dates: string;
}

/** Every salary month the dates touch, oldest first. */
export function salaryMonthsBetween(from: string, to: string, rule: CycleRule | null): SalaryMonth[] {
  return cyclesBetween(new Date(`${from}T00:00:00.000Z`), new Date(`${to}T00:00:00.000Z`), rule).map((c) => ({
    year: c.year,
    month: c.month,
    from: c.start.toISOString().slice(0, 10),
    to: c.end.toISOString().slice(0, 10),
    dates: cycleLabel(c),
  }));
}

export interface StageTotal {
  stage: PayStage;
  employees: number;
  earnings: number;
  net: number;
}

interface StageLine {
  status: string;
  payStatus?: string | null;
  grossEarnings: unknown;
  otherEarningsTotal: unknown;
  netSalary: unknown;
}

/** Line statuses that have a payment stage; anything else is left out rather than read as Credited. */
const STAGED = new Set(['OK', 'HOLD', 'PROCESSED', 'PAID']);

/** Employees, earnings and net per payment status, in workflow order, without empty ones. */
export function stageTotals(lines: StageLine[]): StageTotal[] {
  const by = new Map<PayStage, StageTotal>();
  for (const l of lines) {
    if (!STAGED.has(l.status)) continue;
    const stage = payStage(l);
    const t = by.get(stage) ?? { stage, employees: 0, earnings: 0, net: 0 };
    t.employees += 1;
    t.earnings += Number(l.grossEarnings) + Number(l.otherEarningsTotal);
    t.net += Number(l.netSalary);
    by.set(stage, t);
  }
  return PAY_STAGES.filter((s) => by.has(s)).map((s) => by.get(s)!);
}

/** Hold reasons with how many employees each, most first. */
export function countReasons(reasons: (string | null)[]): { reason: string; employees: number }[] {
  const by = new Map<string, number>();
  for (const r of reasons) by.set(r?.trim() || 'No reason given', (by.get(r?.trim() || 'No reason given') ?? 0) + 1);
  return [...by.entries()].map(([reason, employees]) => ({ reason, employees })).sort((a, b) => b.employees - a.employees);
}
