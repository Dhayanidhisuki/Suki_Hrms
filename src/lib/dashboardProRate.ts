/**
 * A payroll run covers a whole month, so a date range that takes only part of
 * it (a day, a week, 01–15 Sep) gets the run pro-rata: days of the month inside
 * the range ÷ days in the month. A full month is 1 — unchanged.
 */
export function monthShare(year: number, month: number, from: string, to: string): { factor: number; days: number; of: number } {
  const of = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const first = `${year}-${String(month).padStart(2, '0')}-01`;
  const last = `${year}-${String(month).padStart(2, '0')}-${String(of).padStart(2, '0')}`;
  const start = from > first ? from : first;
  const end = to < last ? to : last;
  const days = end < start ? 0 : Math.round((Date.parse(end) - Date.parse(start)) / 86_400_000) + 1;
  return { factor: days / of, days, of };
}
