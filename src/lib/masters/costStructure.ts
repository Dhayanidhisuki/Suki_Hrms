/**
 * Pure rules behind Masters → Cost Centres & Projects (no DB, no React — unit
 * tested in tests/unit/cost-structure.test.ts):
 *   - which cost centre an employee's salary belongs to for a payroll month;
 *   - an employee's month-wise project split worked out from their dated
 *     project assignments (Payroll → Project Allocations → Fill from
 *     assignments).
 */

export interface DatedCostCentre {
  effectiveFrom: Date;
  effectiveTo: Date | null;
  costCentreId: number | null;
}

/**
 * The cost centre in force on `asOf`. A month from before the employee was
 * ever tagged takes their first tag, so tagging people for the first time
 * today does not leave every earlier month "Unassigned".
 */
export function costCentreOn(rows: DatedCostCentre[], asOf: Date): number | null {
  const t = asOf.getTime();
  // A row superseded the same day ends before it starts and never applied.
  const byStart = rows.filter((r) => r.effectiveTo === null || r.effectiveTo.getTime() >= r.effectiveFrom.getTime()).sort((a, b) => a.effectiveFrom.getTime() - b.effectiveFrom.getTime());
  const covering = byStart.filter((r) => r.effectiveFrom.getTime() <= t && (r.effectiveTo === null || r.effectiveTo.getTime() >= t));
  const current = covering[covering.length - 1];
  if (current?.costCentreId != null) return current.costCentreId;
  // Tagged earlier and cleared since: genuinely unassigned in this month.
  if (byStart.some((r) => r.effectiveFrom.getTime() <= t && r.costCentreId != null)) return null;
  return byStart.find((r) => r.effectiveFrom.getTime() > t && r.costCentreId != null)?.costCentreId ?? null;
}

export interface DatedShare {
  projectId: number;
  percent: number;
  from: Date;
  to: Date | null;
}

export interface MonthShare {
  projectId: number;
  percentage: number;
}

const DAY_MS = 86_400_000;

/**
 * Project split for the period [start, end] (inclusive), weighted by days —
 * 100% on X to the 15th and on Y after it becomes about half and half. Only
 * days with at least one assignment count, so someone who joins a project
 * mid-month is still allocated in full. Returns null when the employee has no
 * assignment in the period, or on any assigned day they are below 100%: a
 * month's allocation must total exactly 100% (Payroll's own rule).
 */
export function monthProjectShares(assignments: DatedShare[], start: Date, end: Date): MonthShare[] | null {
  const weight = new Map<number, number>();
  let assignedDays = 0;
  for (let t = start.getTime(); t <= end.getTime(); t += DAY_MS) {
    const live = assignments.filter((a) => a.from.getTime() <= t && (a.to === null || a.to.getTime() >= t));
    if (live.length === 0) continue;
    const total = live.reduce((s, a) => s + a.percent, 0);
    if (Math.abs(total - 100) > 0.01) return null;
    assignedDays += 1;
    for (const a of live) weight.set(a.projectId, (weight.get(a.projectId) ?? 0) + a.percent);
  }
  if (assignedDays === 0) return null;

  const shares = [...weight.entries()].map(([projectId, w]) => ({ projectId, percentage: Math.round((w / assignedDays) * 100) / 100 }));
  // Put the rounding residue on the largest share so the row totals 100 exactly.
  const residue = Math.round((100 - shares.reduce((s, x) => s + x.percentage, 0)) * 100) / 100;
  if (residue !== 0) {
    const largest = shares.reduce((m, x) => (x.percentage > m.percentage ? x : m), shares[0]);
    largest.percentage = Math.round((largest.percentage + residue) * 100) / 100;
  }
  return shares.filter((s) => s.percentage > 0);
}

export interface CostLine {
  costCentreId: number | null;
  gross: number;
  shares: { projectId: number; percentage: number }[];
}

/** Cost centre × project amounts; key `${costCentreId ?? 0}:${projectId ?? 0}`, 0 = none. */
export function costMatrix(lines: CostLine[]): Map<string, number> {
  const cells = new Map<string, number>();
  const add = (cc: number | null, project: number | null, amount: number) => {
    if (!amount) return;
    const key = `${cc ?? 0}:${project ?? 0}`;
    cells.set(key, (cells.get(key) ?? 0) + amount);
  };
  for (const l of lines) {
    let used = 0;
    for (const s of l.shares) {
      used += s.percentage;
      add(l.costCentreId, s.projectId, (l.gross * s.percentage) / 100);
    }
    if (used < 100 - 0.005) add(l.costCentreId, null, (l.gross * (100 - used)) / 100);
  }
  return cells;
}
