/**
 * Monthly total LOM approval (Approvals > LOM > Monthly Total): the approver
 * sets one figure for the employee's month and it is shared out over the days
 * it came from, because payroll, the payslip and the attendance reports all
 * add up DailyAttendance.lomApprovedMinutes. Pure — no database.
 */

/**
 * Share `total` minutes over days in proportion to each day's own LOM. Whole
 * minutes, adding up to exactly `total`; never more than a day's own figure.
 * A total above the sum of the days is cut to it.
 */
export function shareMinutes(total: number, dayMinutes: number[]): number[] {
  const sum = dayMinutes.reduce((s, m) => s + m, 0);
  const target = Math.min(Math.max(0, Math.round(total)), sum);
  if (sum === 0 || target === 0) return dayMinutes.map(() => 0);
  const exact = dayMinutes.map((m) => (target * m) / sum);
  const out = exact.map(Math.floor);
  let left = target - out.reduce((s, m) => s + m, 0);
  // The largest fractions get the minutes rounding left over.
  const order = exact.map((e, i) => ({ i, frac: e - Math.floor(e) })).sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (const { i } of order) {
    if (left === 0) break;
    if (out[i] < dayMinutes[i]) {
      out[i]++;
      left--;
    }
  }
  return out;
}

/** "5:30" → 330, "5" → 300 (hours). Null when it is not hours or hours:minutes. */
export function parseHours(text: string): number | null {
  const m = /^\s*(\d{1,3})(?::([0-5]?\d))?\s*$/.exec(text);
  return m ? Number(m[1]) * 60 + Number(m[2] ?? 0) : null;
}

/** 330 → "5:30". */
export function formatHours(minutes: number): string {
  const n = Math.max(0, Math.round(minutes));
  return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
}
