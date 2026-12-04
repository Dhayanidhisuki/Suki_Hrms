/**
 * Salary Details maths — the structure-time preview of PF/ESI/PT/other
 * deductions, employer cost and CTC. Moved out of the employee profile page
 * unchanged so the Salary Details tab and its dialogs share one formula.
 * Same rules payrollCalculation.ts uses for a real run; this is a preview
 * only (no LOP/attendance context).
 */

export interface SalaryComponentMeta { id: number; code: string; name: string; type: string; grossTier: string; percentOfGross: number | null; defaultAmount?: string | number | null; includeInPf: boolean; includeInEsi: boolean; isInsurance?: boolean }

export interface DeductionContext {
  pfApplicable: boolean;
  esiApplicable: boolean;
  bonusApplicable: boolean;
  /** Job Info's Insurance Applicable — the insurance deduction pre-fills only when on. */
  insuranceApplicable?: boolean;
  /** The employee's insurance slab from Job Info (e.g. 1000 / 600); null = use the component's Default Amount. */
  insuranceAmount?: number | null;
  pfRestrictionAmount: number | null;
  pfRateComponentIds: number[];
  pfRateComponents?: { salaryComponentId: number; calculationType: string; value: number }[];
  pfRate: { employeeContributionRate: number; employerContributionRate: number; wageCeilingMonthly: number } | null;
  esiRate: { employeeContributionRate: number; employerContributionRate: number; wageCeilingMonthly: number } | null;
  professionalTaxApplicable: boolean;
  ptSlabs: { code: string; minSalary: number; maxSalary: number | null; monthlyAmount: number }[];
  // Mirrors payrollCalculation.ts's state-wise PT resolution — when the
  // employee's work-unit state maps to a slab code, only that slab pool applies.
  stateSlabCode: string | null;
  bonusRate: { ratePercent: number; calculationWageCeiling: number } | null;
  // Average of this employee's actual monthly Earned Basic across every
  // processed payroll month this FY — null when none processed yet.
  avgMonthlyEarnedBasic: number | null;
  deductionRates: { code: string; name: string; deductionType: 'PERCENT' | 'FLAT'; rateValue: number; excluded: boolean; overrideAmount: number | null }[];
}

export function round2(n: number) {
  return Math.round(n * 100) / 100;
}

// Yearly figure from a monthly one. A yearly amount entered as ÷12 (e.g.
// 5,00,000 Variable Pay → 41,666.67/month) comes back a few paise off when
// multiplied up again; anything within that rounding error snaps to the rupee.
export function annualOf(monthly: number) {
  const yearly = monthly * 12;
  const rupees = Math.round(yearly);
  return Math.abs(yearly - rupees) <= 0.12 ? rupees : round2(yearly);
}

export function monthlyOf(yearly: number) {
  return round2(yearly / 12);
}

export const fmtINR = (n: number) => n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Bonus (report) = average of this FY's processed-month Earned Basic × 12 ×
// Bonus Rate %. Null (nothing to show) when no payroll month is processed yet.
export function computeBonusPreview(deductionContext: DeductionContext | null): number | null {
  if (!deductionContext?.bonusApplicable || !deductionContext?.bonusRate || deductionContext.avgMonthlyEarnedBasic == null) return null;
  return round2(deductionContext.avgMonthlyEarnedBasic * 12 * (deductionContext.bonusRate.ratePercent / 100));
}

// CTC's Bonus figure — a projection: Basic × 12 × Rate %. Added to Annual
// CTC only, never to the monthly figure.
export function computeBonusProjection(basic: number, deductionContext: DeductionContext | null): number {
  if (!deductionContext?.bonusApplicable || !deductionContext?.bonusRate) return 0;
  return round2(basic * 12 * (deductionContext.bonusRate.ratePercent / 100));
}

export type CalcRow = { salaryComponentId: string; amount: string; source: 'fixed' | 'manual'; type: string; name?: string };

/**
 * PF/ESI/PT/Deduction-Rate preview. `rowsIn` must carry each row's `type`
 * ('earning' | 'deduction').
 */
export function computeDeductionsShared(gross: string, rowsIn: CalcRow[], deductionContext: DeductionContext | null) {
  const additionalEarnings = rowsIn.reduce((sum, r) => {
    if (r.source !== 'manual') return sum;
    return r.type === 'earning' ? sum + (Number(r.amount) || 0) : sum;
  }, 0);
  const actual = (Number(gross) || 0) + additionalEarnings;

  // PF wage base = PF-Rate-attached component sum (full Actual Gross when the
  // rate has no components), capped by the lower of the statutory ceiling and
  // the employee's PF Restriction Amount. 0 = no cap.
  const pfComponentIds = new Set((deductionContext?.pfRateComponentIds ?? []).map(String));
  const pfRuleById = new Map((deductionContext?.pfRateComponents ?? []).map((c) => [String(c.salaryComponentId), c]));
  const pfComponentSum = rowsIn.reduce((sum, r) => {
    if (!pfComponentIds.has(r.salaryComponentId) || r.type !== 'earning') return sum;
    const rule = pfRuleById.get(r.salaryComponentId);
    if (!rule) return sum + (Number(r.amount) || 0);
    return sum + (rule.calculationType === 'inr' ? rule.value : (Number(r.amount) || 0) * (rule.value / 100));
  }, 0);
  const pfCaps = [deductionContext?.pfRate?.wageCeilingMonthly ?? 0, deductionContext?.pfRestrictionAmount ?? 0].filter((v) => v > 0);
  const pfWageCap = pfCaps.length > 0 ? Math.min(...pfCaps) : Number.POSITIVE_INFINITY;
  const pfWage = Math.min(pfComponentIds.size > 0 ? pfComponentSum : actual, pfWageCap);
  const pfApplies = Boolean(deductionContext?.pfApplicable && deductionContext?.pfRate && pfWage > 0);
  const pfEmployee = pfApplies ? Math.round(pfWage * (deductionContext!.pfRate!.employeeContributionRate / 100)) : 0;
  const pfEmployer = pfApplies ? Math.round(pfWage * (deductionContext!.pfRate!.employerContributionRate / 100)) : 0;

  // ESI: employee flag + active rate. The wage ceiling is a run-time check
  // against earned gross, so over-ceiling is only flagged, not dropped.
  const esiEligible = Boolean(deductionContext?.esiApplicable && deductionContext?.esiRate && actual > 0);
  const esiOverCeiling = esiEligible && actual > deductionContext!.esiRate!.wageCeilingMonthly;
  const esiEmployee = esiEligible ? round2(actual * (deductionContext!.esiRate!.employeeContributionRate / 100)) : 0;
  const esiEmployer = esiEligible ? round2(actual * (deductionContext!.esiRate!.employerContributionRate / 100)) : 0;

  const ptPool = deductionContext?.stateSlabCode
    ? (deductionContext?.ptSlabs ?? []).filter((s) => s.code === deductionContext.stateSlabCode)
    : (deductionContext?.ptSlabs ?? []);
  const ptSlab = deductionContext?.professionalTaxApplicable
    ? ptPool.find((s) => actual >= s.minSalary && (s.maxSalary === null || actual <= s.maxSalary))
    : undefined;
  const ptEligible = Boolean(deductionContext?.professionalTaxApplicable && ptSlab != null);
  const ptEmployee = ptSlab ? round2(ptSlab.monthlyAmount) : 0;

  const otherDeductions = (deductionContext?.deductionRates ?? []).map((dr) => ({
    code: dr.code,
    name: dr.name,
    amount: dr.excluded ? 0 : dr.overrideAmount != null ? dr.overrideAmount : round2(dr.deductionType === 'PERCENT' ? actual * (dr.rateValue / 100) : dr.rateValue),
    excluded: dr.excluded,
    overrideAmount: dr.overrideAmount,
  }));

  // Deduction components on the revision itself (e.g. Medical Insurance).
  const componentDeductions = rowsIn
    .filter((r) => r.type === 'deduction' && (Number(r.amount) || 0) > 0)
    .map((r) => ({ key: `comp-${r.salaryComponentId}`, name: r.name ?? 'Deduction', amount: round2(Number(r.amount) || 0) }));

  const total = round2(pfEmployee + esiEmployee + ptEmployee + otherDeductions.reduce((s, d) => s + d.amount, 0) + componentDeductions.reduce((s, d) => s + d.amount, 0));
  const employerTotal = round2(pfEmployer + esiEmployer);
  return { actual: round2(actual), pfEmployee, esiEmployee, esiEligible, esiOverCeiling, ptEmployee, ptEligible, otherDeductions, componentDeductions, total, pfEmployer, esiEmployer, employerTotal };
}

export type Deductions = ReturnType<typeof computeDeductionsShared>;

export interface SalaryBreakdown {
  fixedGross: number;
  additionalGross: number;
  actualGross: number;
  d: Deductions;
  net: number;
  ctcOnly: { key: string; name: string; amount: number }[];
  ctcOnlyTotal: number;
  basic: number;
  monthlyCtc: number;
  bonusYearly: number;
  annualCtc: number;
}

/**
 * Whole revision → Net and CTC. Monthly CTC = Actual Gross + CTC-only
 * components + employer PF/ESI (what the CTC row stores); Annual CTC adds the
 * yearly Bonus projection on top of Monthly × 12.
 */
export function salaryBreakdown(
  fixedGross: string,
  rows: CalcRow[],
  ctcOnly: { key: string; name: string; amount: number }[],
  basicComponentId: string | null,
  deductionContext: DeductionContext | null
): SalaryBreakdown {
  const d = computeDeductionsShared(fixedGross, rows, deductionContext);
  const fixed = round2(Number(fixedGross) || 0);
  const ctcOnlyTotal = round2(ctcOnly.reduce((s, c) => s + c.amount, 0));
  const basic = Number(rows.find((r) => r.salaryComponentId === basicComponentId)?.amount) || 0;
  const monthlyCtc = round2(d.actual + ctcOnlyTotal + d.employerTotal);
  const bonusYearly = computeBonusProjection(basic, deductionContext);
  return {
    fixedGross: fixed,
    additionalGross: round2(d.actual - fixed),
    actualGross: d.actual,
    d,
    net: round2(d.actual - d.total),
    ctcOnly,
    ctcOnlyTotal,
    basic,
    monthlyCtc,
    bonusYearly,
    annualCtc: round2(annualOf(monthlyCtc) + bonusYearly),
  };
}
