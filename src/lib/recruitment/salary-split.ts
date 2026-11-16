/**
 * Salary breakdown maths for job openings and applicants' draft salaries
 * (docs/RECRUITMENT_AUTO_OPENINGS_PLAN_2026-11-13.md, Chart 3). Pure — no DB.
 *
 *   resplit       — total gross edited: every component re-split by the
 *                   Gross % Split master (earlier hand edits are replaced).
 *   adjustOthers  — one component edited, gross stays the same: the difference
 *                   is spread over the other components in proportion to their
 *                   master %. Fails if any component would go below 0.
 *   changeGross   — one component edited, only it changes; gross moves by the
 *                   difference.
 *   costOf        — employer PF / ESI → monthly CTC → annual CTC, the same
 *                   formula as the employee master (employerCost in
 *                   src/lib/letters/employee-letter-sources.ts).
 *
 * Amounts are whole rupees, as in the offer-letter breakup.
 */

export interface SplitRule {
  salaryComponentId: number;
  code: string;
  name: string;
  percent: number;
}

export interface SalaryLine {
  salaryComponentId: number;
  code: string;
  name: string;
  amount: number;
}

export interface StatutorySetup {
  /** Employer PF: rate %, monthly wage ceiling (0 = none), per-component wage rules (empty = whole gross). */
  pf: { employerRate: number; ceiling: number; rules: Map<number, { calculationType: string; value: number }> } | null;
  /** Employer ESI: rate %, applies only while gross ≤ the monthly wage ceiling. */
  esi: { employerRate: number; ceiling: number } | null;
}

export interface SalaryTotals {
  monthlyGross: number;
  employerPf: number;
  employerEsi: number;
  monthlyCtc: number;
  annualCtc: number;
}

export type AdjustResult = { ok: true; lines: SalaryLine[] } | { ok: false; reason: string };

const whole = (n: number) => Math.round(n);
export const grossOf = (lines: SalaryLine[]) => lines.reduce((s, l) => s + l.amount, 0);

/** Puts the rounding difference on the largest line so the lines add up to `target` exactly. */
function settle(lines: SalaryLine[], target: number, among: SalaryLine[] = lines): void {
  const diff = target - grossOf(lines);
  if (diff === 0 || among.length === 0) return;
  const biggest = among.reduce((a, b) => (b.amount > a.amount ? b : a));
  biggest.amount += diff;
}

/** Every component re-split from the total gross by the master percentages. */
export function resplit(monthlyGross: number, rules: SplitRule[]): SalaryLine[] {
  const gross = whole(monthlyGross);
  const total = rules.reduce((s, r) => s + r.percent, 0);
  if (rules.length === 0 || total <= 0) return [];
  const lines = rules.map((r) => ({
    salaryComponentId: r.salaryComponentId,
    code: r.code,
    name: r.name,
    amount: whole((gross * r.percent) / total),
  }));
  settle(lines, gross);
  return lines;
}

/** One component set to `newAmount`; the others absorb the difference by master %, gross unchanged. */
export function adjustOthers(lines: SalaryLine[], rules: SplitRule[], salaryComponentId: number, newAmount: number): AdjustResult {
  const target = lines.find((l) => l.salaryComponentId === salaryComponentId);
  if (!target) return { ok: false, reason: 'That component is not in this salary.' };
  const amount = whole(newAmount);
  if (amount < 0) return { ok: false, reason: 'An amount cannot be below 0.' };
  const gross = grossOf(lines);
  const others = lines.filter((l) => l !== target);
  if (others.length === 0) return { ok: false, reason: 'There are no other components to adjust.' };

  const diff = amount - target.amount;
  const percentOf = new Map(rules.map((r) => [r.salaryComponentId, r.percent]));
  let weights = others.map((o) => percentOf.get(o.salaryComponentId) ?? 0);
  if (weights.every((w) => w <= 0)) weights = others.map((o) => o.amount); // no master % for the others → by current amount
  const weightTotal = weights.reduce((s, w) => s + w, 0);
  if (weightTotal <= 0) return { ok: false, reason: 'The other components have nothing to adjust.' };

  const next = lines.map((l) => ({ ...l }));
  const nextTarget = next.find((l) => l.salaryComponentId === salaryComponentId)!;
  nextTarget.amount = amount;
  const nextOthers = next.filter((l) => l !== nextTarget);
  nextOthers.forEach((o, i) => {
    o.amount = whole(o.amount - (diff * weights[i]) / weightTotal);
  });
  settle(next, gross, nextOthers);

  const negative = nextOthers.find((o) => o.amount < 0);
  if (negative) {
    return { ok: false, reason: `Not enough left in the other components — ${negative.name} would go below 0. Use "Increase gross" instead.` };
  }
  return { ok: true, lines: next };
}

/** Only this component changes; gross moves by the difference. */
export function changeGross(lines: SalaryLine[], salaryComponentId: number, newAmount: number): AdjustResult {
  if (!lines.some((l) => l.salaryComponentId === salaryComponentId)) return { ok: false, reason: 'That component is not in this salary.' };
  const amount = whole(newAmount);
  if (amount < 0) return { ok: false, reason: 'An amount cannot be below 0.' };
  return { ok: true, lines: lines.map((l) => (l.salaryComponentId === salaryComponentId ? { ...l, amount } : { ...l })) };
}

/** Employer PF and ESI on top of the gross, then monthly and annual CTC. */
export function costOf(lines: SalaryLine[], setup: StatutorySetup): SalaryTotals {
  const monthlyGross = grossOf(lines);
  let employerPf = 0;
  if (setup.pf && setup.pf.employerRate > 0) {
    const rules = setup.pf.rules;
    const pfBase =
      rules.size > 0
        ? lines.reduce((s, l) => {
            const r = rules.get(l.salaryComponentId);
            if (!r) return s;
            return s + (r.calculationType === 'inr' ? r.value : l.amount * (r.value / 100));
          }, 0)
        : monthlyGross;
    const wage = setup.pf.ceiling > 0 ? Math.min(pfBase, setup.pf.ceiling) : pfBase;
    employerPf = wage > 0 ? whole(wage * (setup.pf.employerRate / 100)) : 0;
  }
  const esiApplies = setup.esi != null && setup.esi.employerRate > 0 && monthlyGross > 0 && (setup.esi.ceiling <= 0 || monthlyGross <= setup.esi.ceiling);
  const employerEsi = esiApplies ? whole(monthlyGross * (setup.esi!.employerRate / 100)) : 0;
  const monthlyCtc = monthlyGross + employerPf + employerEsi;
  return { monthlyGross, employerPf, employerEsi, monthlyCtc, annualCtc: monthlyCtc * 12 };
}

/** What the Save dialog shows for a one-component edit: both options side by side. */
export function previewComponentEdit(lines: SalaryLine[], rules: SplitRule[], setup: StatutorySetup, salaryComponentId: number, newAmount: number) {
  const before = costOf(lines, setup);
  const adjust = adjustOthers(lines, rules, salaryComponentId, newAmount);
  const gross = changeGross(lines, salaryComponentId, newAmount);
  return {
    before,
    adjustOthers: adjust.ok ? { ok: true as const, lines: adjust.lines, totals: costOf(adjust.lines, setup) } : adjust,
    changeGross: gross.ok ? { ok: true as const, lines: gross.lines, totals: costOf(gross.lines, setup) } : gross,
  };
}
