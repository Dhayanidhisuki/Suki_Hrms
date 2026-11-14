/**
 * Shared request handling for the salary-breakdown endpoints (job opening
 * salary and applicant draft salary). Both speak the same shape so the
 * SalaryBreakdownEditor component works against either:
 *
 *   GET            → SalaryState
 *   POST /preview  { salaryComponentId, amount } → both options for the Save dialog
 *   PUT            { mode: 'resplit', monthlyGross, remarks? }
 *                | { mode: 'adjust_others' | 'change_gross', salaryComponentId, amount, remarks? }
 */

import { z } from 'zod';
import { adjustOthers, changeGross, costOf, previewComponentEdit, resplit, type SalaryLine, type SalaryTotals, type SplitRule, type StatutorySetup } from './salary-split';

export interface SalaryState {
  lines: SalaryLine[];
  totals: SalaryTotals | null;
  rules: SplitRule[];
  readOnly: boolean;
  /** Read-only reason shown in the editor (e.g. "Locked — converted to employee"). */
  readOnlyReason?: string | null;
  /** The job opening's own salary, for "above the opening" warnings on an applicant draft. */
  reference?: { monthlyGross: number | null; annualCtc: number | null } | null;
}

export const previewSchema = z.object({
  salaryComponentId: z.coerce.number().int().positive(),
  amount: z.coerce.number().min(0).max(100_000_000),
});

export const editSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('resplit'), monthlyGross: z.coerce.number().min(0).max(100_000_000), remarks: z.string().trim().max(500).nullish() }),
  z.object({
    mode: z.enum(['adjust_others', 'change_gross']),
    salaryComponentId: z.coerce.number().int().positive(),
    amount: z.coerce.number().min(0).max(100_000_000),
    remarks: z.string().trim().max(500).nullish(),
  }),
]);
export type SalaryEdit = z.infer<typeof editSchema>;

export function stateOf(lines: SalaryLine[], rules: SplitRule[], statutory: StatutorySetup, extra: Partial<SalaryState> = {}): SalaryState {
  return { lines, totals: lines.length ? costOf(lines, statutory) : null, rules, readOnly: false, ...extra };
}

export function preview(lines: SalaryLine[], rules: SplitRule[], statutory: StatutorySetup, salaryComponentId: number, amount: number) {
  return previewComponentEdit(lines, rules, statutory, salaryComponentId, amount);
}

/** Applies an edit; returns the new lines and the log action, or an error message. */
export function applyEdit(
  current: SalaryLine[],
  rules: SplitRule[],
  edit: SalaryEdit
): { ok: true; lines: SalaryLine[]; action: 'RESPLIT' | 'ADJUST_OTHERS' | 'CHANGE_GROSS'; salaryComponentId: number | null } | { ok: false; error: string } {
  if (edit.mode === 'resplit') {
    if (rules.length === 0) return { ok: false, error: 'Set up Masters → Gross % Split first — there are no components to split the gross into.' };
    return { ok: true, lines: resplit(edit.monthlyGross, rules), action: 'RESPLIT', salaryComponentId: null };
  }
  if (current.length === 0) return { ok: false, error: 'Enter the monthly gross first.' };
  const r = edit.mode === 'adjust_others' ? adjustOthers(current, rules, edit.salaryComponentId, edit.amount) : changeGross(current, edit.salaryComponentId, edit.amount);
  if (!r.ok) return { ok: false, error: r.reason };
  return { ok: true, lines: r.lines, action: edit.mode === 'adjust_others' ? 'ADJUST_OTHERS' : 'CHANGE_GROSS', salaryComponentId: edit.salaryComponentId };
}

export const linesJson = (lines: SalaryLine[]) => JSON.stringify(lines.map((l) => ({ salaryComponentId: l.salaryComponentId, code: l.code, name: l.name, amount: l.amount })));
