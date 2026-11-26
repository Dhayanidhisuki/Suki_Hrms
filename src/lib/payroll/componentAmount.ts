/**
 * One salary-structure component's amount for the month (payrollCalculation.ts).
 *
 *  - hourly wage: rate × payable days × 8
 *  - daily wage:  rate × payable days
 *  - monthly:     amount × payable / total days, unless the component has
 *                 Pay Components > "Cut for LOP days" off (e.g. a Medical
 *                 Insurance premium) — then the full amount every month.
 */
export function componentMonthAmount(
  amount: number,
  o: { wageType: 'monthly' | 'daily' | 'hourly'; payableDays: number; lopFactor: number; cutForLop: boolean },
): number {
  if (o.wageType === 'hourly') return amount * o.payableDays * 8;
  if (o.wageType === 'daily') return amount * o.payableDays;
  return o.cutForLop ? amount * o.lopFactor : amount;
}
