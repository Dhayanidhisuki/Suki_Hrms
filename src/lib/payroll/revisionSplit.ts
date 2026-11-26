/**
 * Salary revision arithmetic shared by the Add Revision form, the revision
 * create route and the bulk upload (2026-11-26). Pure — no database, no React —
 * so the browser and the server compute the same revised gross and the same
 * component split.
 */

export type RevisionMethod = 'PERCENTAGE' | 'FIXED_AMOUNT' | 'REVISED_GROSS';

export interface RevisionFigures {
  incrementPercent: number;
  incrementAmount: number;
  revisedGross: number;
}

/**
 * Whichever two of increment % / increment amount / revised gross were not
 * typed, from the one that was. Same rounding the create route has always used.
 */
export function revisionFigures(method: RevisionMethod, value: number, currentGross: number): RevisionFigures {
  const pct = (amount: number) => (currentGross > 0 ? Number(((amount / currentGross) * 100).toFixed(2)) : 0);
  if (method === 'PERCENTAGE') {
    const incrementAmount = Math.round(currentGross * (value / 100));
    return { incrementPercent: value, incrementAmount, revisedGross: currentGross + incrementAmount };
  }
  if (method === 'FIXED_AMOUNT') {
    return { incrementPercent: pct(value), incrementAmount: value, revisedGross: currentGross + value };
  }
  return { incrementPercent: pct(value - currentGross), incrementAmount: value - currentGross, revisedGross: value };
}

/** One component on the employee's current salary structure. */
export interface CurrentComponent {
  salaryComponentId: number;
  amount: number;
  name: string;
  type: string;
  /** An earning that makes up the gross (CTC-only earnings are paid outside it). */
  inGross: boolean;
}

export interface SplitRow {
  salaryComponentId: number;
  name: string;
  isEarning: boolean;
  currentAmount: number;
  revisedAmount: number;
  /** Set when the amount follows the company's Gross % Split rule. */
  splitPercent?: number;
}

/**
 * The revised component amounts for a revised gross:
 *  - a component with an active Gross % Split rule (Masters > Common Logic)
 *    gets that % of the revised gross;
 *  - the other gross earnings share what is left, in proportion to their
 *    current amounts, so the earnings still add up to the revised gross;
 *  - deductions / employer contributions scale with the overall ratio;
 *  - a split component the employee does not have yet is added only when no
 *    other earning could take its share;
 *  - rounding leaves a rupee or two, which the largest earning takes.
 */
export function splitRevisedComponents(
  current: CurrentComponent[],
  currentGross: number,
  revisedGross: number,
  splitPercents: Record<number, number>,
  splitNames: Record<number, string> = {},
): SplitRow[] {
  const overallRatio = currentGross > 0 ? revisedGross / currentGross : 1;
  const nonPercentEarningCurrentSum = current.reduce(
    (sum, c) => (c.inGross && splitPercents[c.salaryComponentId] == null ? sum + c.amount : sum),
    0,
  );
  const has = new Set(current.map((c) => c.salaryComponentId));
  const added = nonPercentEarningCurrentSum > 0 ? [] : Object.keys(splitPercents).map(Number).filter((id) => !has.has(id));
  const percentComponentsSum = [...current.map((c) => c.salaryComponentId), ...added].reduce((sum, id) => {
    const p = splitPercents[id];
    return p != null ? sum + Math.round(revisedGross * (p / 100)) : sum;
  }, 0);
  const remainder = revisedGross - percentComponentsSum;
  const nonPercentEarningRatio = nonPercentEarningCurrentSum > 0 ? remainder / nonPercentEarningCurrentSum : 0;

  const rows: SplitRow[] = current.map((c) => {
    const percent = splitPercents[c.salaryComponentId];
    let revisedAmount: number;
    if (percent != null) revisedAmount = Math.round(revisedGross * (percent / 100));
    else if (c.inGross) revisedAmount = Math.round(c.amount * nonPercentEarningRatio);
    else revisedAmount = Math.round(c.amount * overallRatio);
    return {
      salaryComponentId: c.salaryComponentId,
      name: `${c.name} (${c.type})`,
      isEarning: c.inGross,
      currentAmount: c.amount,
      revisedAmount,
      splitPercent: percent,
    };
  });
  for (const id of added) {
    rows.push({
      salaryComponentId: id,
      name: `${splitNames[id] ?? 'Component'} (earning, new)`,
      isEarning: true,
      currentAmount: 0,
      revisedAmount: Math.round(revisedGross * (splitPercents[id] / 100)),
      splitPercent: splitPercents[id],
    });
  }
  const gap = revisedGross - rows.reduce((sum, x) => sum + (x.isEarning ? x.revisedAmount : 0), 0);
  if (gap !== 0 && Math.abs(gap) <= rows.length) {
    const largest = rows.filter((x) => x.isEarning).sort((a, b) => b.revisedAmount - a.revisedAmount)[0];
    if (largest) largest.revisedAmount = Math.round((largest.revisedAmount + gap) * 100) / 100;
  }
  return rows;
}

/** Sum of the gross earnings in a split, to 2 decimals. */
export const earningsTotal = (rows: Pick<SplitRow, 'isEarning' | 'revisedAmount'>[]) =>
  Math.round(rows.reduce((sum, c) => sum + (c.isEarning ? c.revisedAmount : 0), 0) * 100) / 100;
