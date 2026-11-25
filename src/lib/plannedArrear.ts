/**
 * The payroll month a salary revision's arrear is planned for
 * (SalaryRevisionRequest.plannedArrearYear / plannedArrearMonth).
 */

import { z } from 'zod';
import { prisma } from './prisma';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const periodLabel = (p: { year: number; month: number }) => `${MONTHS[p.month - 1]} ${p.year}`;
/** Months since year 0 — for comparing periods. */
export const periodIndex = (p: { year: number; month: number }) => p.year * 12 + p.month - 1;

export interface Period {
  year: number;
  month: number;
}

/** { year, month }, or null to clear it. */
export const plannedPeriodSchema = z
  .object({ year: z.number().int().min(2000).max(2100), month: z.number().int().min(1).max(12) })
  .nullable();

/** Body of POST /api/payroll/revisions/[id]/approve. `plannedArrear` left out = unchanged. */
export const approveRevisionSchema = z.object({ plannedArrear: plannedPeriodSchema.optional() });

export function plannedPeriod(r: { plannedArrearYear: number | null; plannedArrearMonth: number | null } | null | undefined): Period | null {
  return r?.plannedArrearYear != null && r.plannedArrearMonth != null ? { year: r.plannedArrearYear, month: r.plannedArrearMonth } : null;
}

const CLOSED_RUN = ['APPROVED', 'LOCKED', 'POSTED'];

/** Why an arrear cannot be planned for this month, else null. */
export async function plannedPeriodError(companyId: number, effectiveFrom: Date, period: Period): Promise<string | null> {
  const effective = { year: effectiveFrom.getUTCFullYear(), month: effectiveFrom.getUTCMonth() + 1 };
  if (periodIndex(period) < periodIndex(effective)) {
    return `The arrear month can't be before the effective month (${periodLabel(effective)}).`;
  }
  const run = await prisma.payrollRun.findFirst({ where: { companyId, year: period.year, month: period.month }, select: { status: true } });
  if (run && CLOSED_RUN.includes(run.status)) {
    return `${periodLabel(period)} payroll is already ${run.status.toLowerCase()} — choose a later month.`;
  }
  return null;
}
