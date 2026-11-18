/**
 * Where one employee's salary stands for the month — the single status that
 * Salary Processing and Reports > Payroll both show (2026-11-18 flow):
 *
 *   PENDING      calculated, not processed yet            (line.status OK)
 *   HOLD         held before processing — by HR, or       (line.status HOLD)
 *                attendance not verified
 *   IN_PROGRESS  processed into a batch, sent to Reports  (PROCESSED + payStatus IN_PROGRESS)
 *   PAY_HOLD     finance held the payment in that batch   (PROCESSED + payStatus HOLD)
 *   CREDITED     salary credited                          (PROCESSED + payStatus CREDITED,
 *                                                          or PROCESSED from before batches)
 *
 * Pure — safe in client components.
 */

export type PayStage = 'PENDING' | 'HOLD' | 'IN_PROGRESS' | 'PAY_HOLD' | 'CREDITED';

export const PAY_STAGES: PayStage[] = ['PENDING', 'HOLD', 'IN_PROGRESS', 'PAY_HOLD', 'CREDITED'];

export const PAY_STAGE_LABEL: Record<PayStage, string> = {
  PENDING: 'Pending',
  HOLD: 'On Hold',
  IN_PROGRESS: 'In Progress',
  PAY_HOLD: 'Payment Hold',
  CREDITED: 'Credited',
};

export const PAY_STAGE_TONE: Record<PayStage, 'info' | 'danger' | 'warning' | 'success' | 'neutral'> = {
  PENDING: 'info',
  HOLD: 'danger',
  IN_PROGRESS: 'warning',
  PAY_HOLD: 'danger',
  CREDITED: 'success',
};

/** Line statuses the credit step works on. */
export const PAY_STATUSES = ['IN_PROGRESS', 'HOLD', 'CREDITED'] as const;
export type PayStatus = (typeof PAY_STATUSES)[number];

export function payStage(l: { status: string; payStatus?: string | null }): PayStage {
  if (l.status === 'OK') return 'PENDING';
  if (l.status === 'HOLD') return 'HOLD';
  if (l.payStatus === 'IN_PROGRESS') return 'IN_PROGRESS';
  if (l.payStatus === 'HOLD') return 'PAY_HOLD';
  return 'CREDITED';
}

/** A batch is Completed once every employee in it is Credited. */
export function batchStatus(stages: PayStage[]): 'IN_PROGRESS' | 'COMPLETED' {
  return stages.length > 0 && stages.every((s) => s === 'CREDITED') ? 'COMPLETED' : 'IN_PROGRESS';
}

/** Counts per stage for a list of lines. */
export function countStages(lines: { status: string; payStatus?: string | null }[]): Record<PayStage, number> {
  const c: Record<PayStage, number> = { PENDING: 0, HOLD: 0, IN_PROGRESS: 0, PAY_HOLD: 0, CREDITED: 0 };
  for (const l of lines) c[payStage(l)]++;
  return c;
}

/** One batch as both pages show it: size, net pay, counts per status, Completed or not. */
export function summariseBatch(b: {
  id: number;
  batchNo: number;
  createdAt: Date | string;
  lines: { status: string; payStatus: string | null; netSalary: unknown; circulatedAt: Date | string | null }[];
}) {
  return {
    id: b.id,
    batchNo: b.batchNo,
    createdAt: b.createdAt,
    employees: b.lines.length,
    net: b.lines.reduce((t, l) => t + Number(l.netSalary ?? 0), 0),
    counts: countStages(b.lines),
    circulated: b.lines.filter((l) => l.circulatedAt).length,
    status: batchStatus(b.lines.map(payStage)),
  };
}
export type BatchSummary = ReturnType<typeof summariseBatch>;
