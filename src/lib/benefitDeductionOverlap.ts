/**
 * Masters > Benefit Components: spot a benefit that charges employees for the
 * same thing as a Masters > Deduction Rate (e.g. canteen set up in both).
 * Payroll applies both — the benefit to its enrolled employees, the rate to
 * every employee — so those employees lose the amount twice a month.
 *
 * Display-only check for the Benefit Components page; payroll is unchanged.
 */

export interface OverlapBenefit {
  id: number;
  name: string;
  isActive: boolean;
  /** Code of the salary component the benefit pays through, if linked. */
  salaryComponentCode: string | null;
  /** True when that salary component is a deduction (money taken from pay). */
  deductsFromPay: boolean;
}

export interface OverlapRate {
  id: number;
  code: string;
  name: string;
  isActive: boolean;
  isLop: boolean;
  effectiveTo: string | null;
}

export interface BenefitDeductionOverlap {
  benefit: OverlapBenefit;
  rate: OverlapRate;
  /** Same payslip line (rate code = the benefit's salary component code), or the names name the same thing. */
  reason: 'same-component' | 'similar-name';
}

/** Words that say how something is charged, not what it is for. */
const FILLER = new Set([
  'deduction', 'deductions', 'ded', 'allowance', 'allow', 'token', 'tokens', 'charge', 'charges',
  'recovery', 'rate', 'rates', 'amount', 'monthly', 'fee', 'fees', 'cost', 'the', 'and', 'for',
]);

/** "Canteen Deduction" → {canteen}; "Canteen Token" → {canteen}. */
export function keyWords(name: string): Set<string> {
  return new Set(
    name
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 3 && !FILLER.has(w)),
  );
}

/** A rate payroll still deducts: active, not a LOP rate, not ended before today. */
function rateInForce(rate: OverlapRate, today: Date): boolean {
  if (!rate.isActive || rate.isLop) return false;
  if (!rate.effectiveTo) return true;
  const end = new Date(rate.effectiveTo);
  return Number.isNaN(end.getTime()) || end.getTime() >= Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
}

export function findBenefitDeductionOverlaps(
  benefits: OverlapBenefit[],
  rates: OverlapRate[],
  today: Date = new Date(),
): BenefitDeductionOverlap[] {
  const live = rates.filter((r) => rateInForce(r, today));
  const found: BenefitDeductionOverlap[] = [];
  for (const benefit of benefits) {
    if (!benefit.isActive || !benefit.deductsFromPay) continue;
    const words = keyWords(benefit.name);
    const component = benefit.salaryComponentCode?.toUpperCase() ?? null;
    for (const rate of live) {
      if (component && rate.code.toUpperCase() === component) {
        found.push({ benefit, rate, reason: 'same-component' });
      } else if ([...keyWords(rate.name)].some((w) => words.has(w))) {
        found.push({ benefit, rate, reason: 'similar-name' });
      }
    }
  }
  return found;
}
