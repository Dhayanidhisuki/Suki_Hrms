/**
 * One monthly total → minutes per day, for the Muster bulk upload (2026-11-25):
 * HR has only the month's OT, Permission or LOM, payroll works per day.
 *
 * What a day already has is kept; only the difference is placed. Pure — used in
 * the browser when the sheet is read, so the check step shows every day first.
 */

/** One day of the month, in date order. `minutes` = what it has now; 0 when not worked. */
export interface SpreadDay {
  worked: boolean;
  minutes: number;
  /** Minutes this day should take first (Permission: the day's LOM). */
  want?: number;
}

export type SpreadResult = { ok: true; minutes: number[] } | { ok: false; error: string };

const MAX_PER_DAY = 8 * 60;

/**
 * Places `total` over the worked days.
 *   more than now: days that `want` some first, then days with none — `step`
 *                  minutes a day (more only when the days are too few);
 *   less than now: taken off from the last day backwards.
 */
export function spreadMonthTotal(days: SpreadDay[], total: number, step = 60): SpreadResult {
  const out = days.map((d) => (d.worked ? d.minutes : 0));
  let diff = total - out.reduce((t, v) => t + v, 0);

  if (diff < 0) {
    for (let i = out.length - 1; i >= 0 && diff < 0; i--) {
      const cut = Math.min(out[i], -diff);
      out[i] -= cut;
      diff += cut;
    }
    return { ok: true, minutes: out };
  }

  for (let i = 0; i < days.length && diff > 0; i++) {
    const want = days[i].worked ? Math.max(0, days[i].want ?? 0) : 0;
    const add = Math.min(want, diff, Math.max(0, MAX_PER_DAY - out[i]));
    out[i] += add;
    diff -= add;
  }
  if (diff === 0) return { ok: true, minutes: out };

  const worked = days.map((d, i) => (d.worked ? i : -1)).filter((i) => i >= 0);
  if (!worked.length) return { ok: false, error: 'no worked day in the month to put it on' };
  // Fill empty days first, then top up, `step` minutes a round until it fits.
  const order = [...worked.filter((i) => out[i] === 0), ...worked.filter((i) => out[i] > 0)];
  for (let limit = step; diff > 0; limit += 30) {
    if (limit > MAX_PER_DAY) return { ok: false, error: `more than ${MAX_PER_DAY / 60} hours a day on ${worked.length} worked day${worked.length === 1 ? '' : 's'}` };
    for (const i of order) {
      const add = Math.min(diff, Math.max(0, limit - out[i]));
      out[i] += add;
      diff -= add;
      if (diff === 0) break;
    }
  }
  return { ok: true, minutes: out };
}

/** '5.5', '11', '5:30' hours → minutes; null for blank; NaN for anything else. */
export function parseHoursTotal(raw: string | null | undefined): number | null {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  const t = s.match(/^(\d{1,3}):([0-5]\d)$/);
  if (t) return Number(t[1]) * 60 + Number(t[2]);
  if (!/^\d+(\.\d+)?$/.test(s)) return NaN;
  const minutes = Number(s) * 60;
  return minutes <= 300 * 60 ? Math.round(minutes) : NaN;
}

/** '90', '1:30' → minutes of a monthly total; null for blank; NaN for anything else. */
export function parseMinutesTotal(raw: string | null | undefined): number | null {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  const t = s.match(/^(\d{1,3}):([0-5]\d)$/);
  if (t) return Number(t[1]) * 60 + Number(t[2]);
  return /^\d+(\.0+)?$/.test(s) && Number(s) <= 300 * 60 ? Number(s) : NaN;
}
