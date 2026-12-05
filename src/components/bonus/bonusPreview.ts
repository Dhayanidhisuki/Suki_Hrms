/**
 * Bonus viewer maths (Masters › Bonus, "Preview how it works"). Pure, no
 * database: the same rules payroll uses, for one made-up employee.
 *   - Annual bonus: src/lib/bonusCalculation.ts (eligibility, BASIC_PROJECTION,
 *     ACTUAL_NET_PAY, whole-rupee rounding).
 *   - Attendance bonus: the AttendanceBonusConfig block in
 *     src/lib/payrollCalculation.ts (each ticked "zero" rule, minimum payable
 *     days %, optional pro-rata). Rounded to the rupee here; payroll rounds by
 *     the company's rounding setting.
 */

export interface BonusRateLite {
  calculationType: string;
  ratePercent: number;
  wageEligibilityCeiling: number;
  calculationWageCeiling: number;
  minWorkingDays: number;
}

export interface AnnualInput {
  /** Monthly gross salary. */
  gross: number;
  /** Monthly Basic. */
  basic: number;
  /** Days since joining, on the calculation date. */
  daysWorked: number;
  /** Net pay actually paid this accounting year (ACTUAL_NET_PAY only). */
  netPayYear: number;
}

export interface AnnualResult {
  eligible: boolean;
  /** Why not, when not eligible. */
  notEligible: 'WAGE' | 'SERVICE' | null;
  byNetPay: boolean;
  /** The monthly Basic that counts (capped at the calculation ceiling). */
  countedBasic: number;
  /** The year's wage the rate is applied to. */
  annualWage: number;
  bonus: number;
}

export function annualBonus(rate: BonusRateLite, input: AnnualInput): AnnualResult {
  const byNetPay = rate.calculationType === 'ACTUAL_NET_PAY';
  const countedBasic = Math.min(Math.max(0, input.basic), Number(rate.calculationWageCeiling));
  const notEligible =
    input.gross > Number(rate.wageEligibilityCeiling) ? 'WAGE'
    : input.daysWorked < Number(rate.minWorkingDays) ? 'SERVICE'
    : null;
  if (notEligible) return { eligible: false, notEligible, byNetPay, countedBasic, annualWage: 0, bonus: 0 };
  const annualWage = Math.round(byNetPay ? Math.max(0, input.netPayYear) : countedBasic * 12);
  return { eligible: true, notEligible: null, byNetPay, countedBasic, annualWage, bonus: Math.round((annualWage * Number(rate.ratePercent)) / 100) };
}

export interface AttendanceBonusLite {
  bonusAmount: number;
  requiresZeroLop: boolean;
  requiresZeroLate: boolean;
  requiresZeroEarlyOut: boolean;
  requiresZeroCl: boolean;
  prorateByPayableDays: boolean;
  minPayableDaysPercent: number;
  isActive: boolean;
}

/** One day of the example month. CL is paid leave, so it stays a payable day. */
export type DayMark = 'P' | 'LOP' | 'LATE' | 'EARLY' | 'CL';

export interface AttendanceCheck {
  label: string;
  ok: boolean;
}

export interface AttendanceResult {
  lop: number;
  late: number;
  early: number;
  cl: number;
  payableDays: number;
  payablePercent: number;
  /** Each rule the company ticked, plus the minimum payable days. */
  checks: AttendanceCheck[];
  paid: boolean;
  amount: number;
  /** Why nothing is paid, in a few words; null when paid. */
  why: string | null;
}

export function attendanceBonus(cfg: AttendanceBonusLite, days: DayMark[]): AttendanceResult {
  const count = (m: DayMark) => days.filter((d) => d === m).length;
  const lop = count('LOP');
  const late = count('LATE');
  const early = count('EARLY');
  const cl = count('CL');
  const total = days.length;
  const payableDays = total - lop;
  const payablePercent = total > 0 ? (payableDays / total) * 100 : 0;
  const minPct = Number(cfg.minPayableDaysPercent) || 0;
  const checks: AttendanceCheck[] = [
    ...(cfg.requiresZeroLop ? [{ label: 'No LOP days', ok: lop === 0 }] : []),
    ...(cfg.requiresZeroLate ? [{ label: 'Never late', ok: late === 0 }] : []),
    ...(cfg.requiresZeroEarlyOut ? [{ label: 'Never left early', ok: early === 0 }] : []),
    ...(cfg.requiresZeroCl ? [{ label: 'No casual leave', ok: cl === 0 }] : []),
    { label: `At least ${minPct}% of days payable`, ok: payablePercent >= minPct },
  ];
  const amount = Number(cfg.bonusAmount) || 0;
  const why =
    !cfg.isActive ? 'the attendance bonus is switched off'
    : amount <= 0 ? 'the bonus amount is ₹0'
    : checks.find((c) => !c.ok)?.label.replace(/^./, (c) => c.toLowerCase()) ?? null;
  if (why) return { lop, late, early, cl, payableDays, payablePercent, checks, paid: false, amount: 0, why: why.startsWith('the ') ? why : `needs: ${why}` };
  const paidAmount = Math.round(cfg.prorateByPayableDays && total > 0 ? (amount * payableDays) / total : amount);
  return { lop, late, early, cl, payableDays, payablePercent, checks, paid: true, amount: paidAmount, why: null };
}

/** Next mark when a day is tapped. */
export const NEXT_MARK: Record<DayMark, DayMark> = { P: 'LOP', LOP: 'LATE', LATE: 'EARLY', EARLY: 'CL', CL: 'P' };
