/**
 * Loads what salary-split.ts needs for a company: the Gross % Split master
 * and the current PF / ESI rate masters (same picks as the Salary Details API
 * and payroll: active, effectiveTo = null, latest first).
 */

import { prisma } from '@/lib/prisma';
import type { SalaryLine, SplitRule, StatutorySetup } from './salary-split';

export async function loadSalarySetup(companyId: number): Promise<{ rules: SplitRule[]; statutory: StatutorySetup }> {
  const [splitRules, pfRate, esiRate] = await Promise.all([
    prisma.grossSplitRule.findMany({
      where: { companyId, isActive: true, percentOfGross: { gt: 0 }, salaryComponent: { isActive: true, deletedAt: null } },
      include: { salaryComponent: { select: { code: true, name: true } } },
      orderBy: { percentOfGross: 'desc' },
    }),
    prisma.pfRate.findFirst({ where: { isActive: true, effectiveTo: null }, orderBy: { effectiveFrom: 'desc' } }),
    prisma.esiRate.findFirst({ where: { isActive: true, effectiveTo: null }, orderBy: { effectiveFrom: 'desc' } }),
  ]);
  const pfRules = pfRate
    ? new Map(
        (
          await prisma.pfRateComponent.findMany({
            where: { pfRateId: pfRate.id },
            select: { salaryComponentId: true, calculationType: true, value: true },
          })
        ).map((r) => [r.salaryComponentId, { calculationType: r.calculationType, value: Number(r.value) }] as const)
      )
    : new Map<number, { calculationType: string; value: number }>();
  return {
    rules: splitRules.map((r) => ({
      salaryComponentId: r.salaryComponentId,
      code: r.salaryComponent.code,
      name: r.salaryComponent.name,
      percent: Number(r.percentOfGross),
    })),
    statutory: {
      pf: pfRate ? { employerRate: Number(pfRate.employerContributionRate), ceiling: Number(pfRate.wageCeilingMonthly), rules: pfRules } : null,
      esi: esiRate ? { employerRate: Number(esiRate.employerContributionRate), ceiling: Number(esiRate.wageCeilingMonthly) } : null,
    },
  };
}

/** DB rows (component + amount) → SalaryLine[], in master order (rules first, then any others). */
export function toLines(
  rows: { salaryComponentId: number; amount: unknown; salaryComponent: { code: string; name: string } }[],
  rules: SplitRule[]
): SalaryLine[] {
  const order = new Map(rules.map((r, i) => [r.salaryComponentId, i]));
  return rows
    .map((r) => ({ salaryComponentId: r.salaryComponentId, code: r.salaryComponent.code, name: r.salaryComponent.name, amount: Number(r.amount) }))
    .sort((a, b) => (order.get(a.salaryComponentId) ?? 999) - (order.get(b.salaryComponentId) ?? 999));
}
