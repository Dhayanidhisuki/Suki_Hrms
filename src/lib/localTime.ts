/**
 * Local-clock helpers for the visitor pass forms. `toISOString()` is UTC, so
 * it returns yesterday's date for the first 5½ hours of an IST day — these
 * read the browser's local date/time instead.
 */

const pad = (n: number) => String(n).padStart(2, '0');

export function localDateIso(d: Date = new Date()): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function localHHMM(d: Date = new Date()): string {
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** "HH:MM" + n minutes, clamped to the same day (23:59 max). */
export function addMinutes(hhmm: string, n: number): string {
  const [h, m] = hhmm.split(':').map(Number);
  const total = Math.min(h * 60 + m + n, 23 * 60 + 59);
  return `${pad(Math.floor(total / 60))}:${pad(total % 60)}`;
}

/**
 * Default planned times for a pass requested right now: check-in is the next
 * 5-minute mark (so it can't expire while the form is being filled), check-out
 * is an hour later.
 */
export function defaultVisitTimes(now: Date = new Date()): { inTime: string; outTime: string } {
  const current = localHHMM(now);
  const rounded = Math.ceil((now.getHours() * 60 + now.getMinutes() + 1) / 5) * 5;
  const inTime = rounded >= 24 * 60 ? current : `${pad(Math.floor(rounded / 60))}:${pad(rounded % 60)}`;
  const outTime = addMinutes(inTime, 60);
  return { inTime, outTime: outTime > inTime ? outTime : inTime };
}
