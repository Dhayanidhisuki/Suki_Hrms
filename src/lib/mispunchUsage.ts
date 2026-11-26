/**
 * How much of the monthly mis-punch limit an employee has used, for the salary
 * month (cycle) a date falls in — one shared count for missing-punch and
 * wrong-time requests (Masters > Mis-Punch Policy). Used by the submit guard,
 * ESS and the approval screens; batched so a list of N requests costs a few
 * queries, not N.
 */

import { prisma } from './prisma';
import { cycleOf, cycleLabel, type SalaryCycle } from './salaryCycle';
import { cycleRuleForCompany } from './salaryCycleDb';
import { getMispunchPolicy, type MispunchPolicyValues } from './mispunchPolicy';
import { usageOf, type Usage } from './mispunchRules';

export interface MonthUsage extends Usage {
  /** "26 Oct – 25 Nov 2026" or "1 Oct – 31 Oct 2026". */
  period: string;
  year: number;
  month: number;
}

const key = (employeeId: number, c: Pick<SalaryCycle, 'year' | 'month'>) => `${employeeId}|${c.year}-${c.month}`;

/**
 * Usage for each (employee, date) pair, keyed `employeeId|YYYY-M` of the
 * salary month — use `usageKey` to look one up. All employees must belong to
 * `companyId`.
 */
export async function mispunchUsageFor(
  companyId: number,
  items: { employeeId: number; date: Date }[],
  policy?: MispunchPolicyValues,
): Promise<Map<string, MonthUsage>> {
  const out = new Map<string, MonthUsage>();
  if (items.length === 0) return out;
  const [rule, pol] = await Promise.all([cycleRuleForCompany(companyId), policy ? Promise.resolve(policy) : getMispunchPolicy(companyId)]);

  const cycles = new Map<string, { employeeId: number; cycle: SalaryCycle }>();
  for (const it of items) {
    const cycle = cycleOf(it.date, rule);
    cycles.set(key(it.employeeId, cycle), { employeeId: it.employeeId, cycle });
  }
  const all = [...cycles.values()];
  const from = new Date(Math.min(...all.map((c) => c.cycle.start.getTime())));
  const to = new Date(Math.max(...all.map((c) => c.cycle.endExclusive.getTime())));
  const rows = await prisma.mispunchCorrection.findMany({
    where: { employeeId: { in: [...new Set(all.map((c) => c.employeeId))] }, date: { gte: from, lt: to } },
    select: { employeeId: true, date: true, status: true, correctionType: true },
  });
  const byKey = new Map<string, typeof rows>();
  for (const r of rows) {
    const k = key(r.employeeId, cycleOf(r.date, rule));
    const list = byKey.get(k);
    if (list) list.push(r);
    else byKey.set(k, [r]);
  }
  for (const [k, { cycle }] of cycles) {
    out.set(k, { ...usageOf(byKey.get(k) ?? [], pol), period: cycleLabel(cycle), year: cycle.year, month: cycle.month });
  }
  return out;
}

/** The key `mispunchUsageFor` stores a date's usage under. */
export async function usageKeyResolver(companyId: number): Promise<(employeeId: number, date: Date) => string> {
  const rule = await cycleRuleForCompany(companyId);
  return (employeeId, date) => key(employeeId, cycleOf(date, rule));
}

/** One employee, one date. */
export async function mispunchUsage(companyId: number, employeeId: number, date: Date, policy?: MispunchPolicyValues): Promise<MonthUsage> {
  const map = await mispunchUsageFor(companyId, [{ employeeId, date }], policy);
  return [...map.values()][0];
}
