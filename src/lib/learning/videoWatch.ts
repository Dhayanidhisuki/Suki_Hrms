/**
 * Video watch tracking for course video lessons (Online Learning BRD FR-6–8).
 *
 *   The player reports the ranges that were actually played ([[start, end], …]
 *   in seconds). Skipped parts are never in a range, and replaying a part only
 *   re-covers a range that is already there, so merging the ranges and adding
 *   up their lengths gives "watched once, skips excluded".
 *
 *   The server cannot see the video, so it also caps how fast the watched time
 *   may grow: never more than WATCH_RATE_CAP × the wall-clock time since the
 *   last accepted report (plus a small allowance). 2× playback stays inside it;
 *   posting a whole video's ranges at once does not.
 *
 * Pure functions — no database — so they are unit tested directly.
 */

export type Segment = [number, number];

/** Default share of a video that must be played before the lesson counts. */
export const DEFAULT_REQUIRED_WATCH_PCT = 90;
/** Watched time may grow at most this many times faster than real time (2× playback + slack). */
export const WATCH_RATE_CAP = 2.5;
/** Seconds of watched time allowed on top of the rate cap (timer jitter, first report). */
export const WATCH_ALLOWANCE_SECONDS = 15;
/** Ranges shorter than this are dropped (seek noise). */
const MIN_SEGMENT = 0.25;
/** A merged list never keeps more than this many ranges (the JSON column stays small). */
const MAX_SEGMENTS = 500;

export function requiredWatchPct(raw: number | null | undefined): number {
  const n = Number(raw);
  return Number.isFinite(n) && n >= 1 && n <= 100 ? Math.round(n) : DEFAULT_REQUIRED_WATCH_PCT;
}

/** Cleans a client list: numbers only, start < end, clamped to [0, duration]. */
export function sanitizeSegments(raw: unknown, duration: number): Segment[] {
  if (!Array.isArray(raw) || !(duration > 0)) return [];
  const out: Segment[] = [];
  for (const r of raw.slice(0, MAX_SEGMENTS * 2)) {
    if (!Array.isArray(r) || r.length < 2) continue;
    const a = Math.max(0, Math.min(duration, Number(r[0])));
    const b = Math.max(0, Math.min(duration, Number(r[1])));
    if (!Number.isFinite(a) || !Number.isFinite(b) || b - a < MIN_SEGMENT) continue;
    out.push([a, b]);
  }
  return out;
}

/** Sorts and merges overlapping or touching ranges (gaps under half a second are joined). */
export function mergeSegments(segments: Segment[]): Segment[] {
  const sorted = segments.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  const out: Segment[] = [];
  for (const [a, b] of sorted) {
    const last = out[out.length - 1];
    if (last && a <= last[1] + 0.5) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out.slice(0, MAX_SEGMENTS).map(([a, b]) => [Math.round(a * 100) / 100, Math.round(b * 100) / 100]);
}

export function watchedSeconds(segments: Segment[]): number {
  return mergeSegments(segments).reduce((s, [a, b]) => s + (b - a), 0);
}

export function parseSegments(raw: string | null | undefined): Segment[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? sanitizeSegments(v, Number.MAX_SAFE_INTEGER) : [];
  } catch {
    return [];
  }
}

export function watchPercent(segments: Segment[], duration: number): number {
  if (!(duration > 0)) return 0;
  // A video's last fraction of a second often never fires a time update — round
  // up within one second of the end so a full watch reads 100 %.
  const w = watchedSeconds(segments);
  const pct = w >= duration - 1 ? 100 : (w / duration) * 100;
  return Math.min(100, Math.round(pct * 100) / 100);
}

export interface WatchState {
  segments: Segment[];
  durationSeconds: number | null;
  lastWatchAt: Date | null;
}

export interface WatchReport {
  segments: unknown;
  positionSeconds: unknown;
  durationSeconds: unknown;
}

export interface WatchOutcome {
  segments: Segment[];
  durationSeconds: number | null;
  watchPct: number;
  positionSeconds: number;
  /** false when the new ranges grew faster than real time allows — they are not stored. */
  accepted: boolean;
  /** When to stamp as the last accepted report (unchanged when not accepted, except the first report). */
  lastWatchAt: Date | null;
}

/** Folds a player report into the stored state. */
export function applyWatchReport(prev: WatchState, report: WatchReport, now: Date): WatchOutcome {
  const reported = Number(report.durationSeconds);
  // The longest duration seen wins — a report of a tiny duration cannot shrink the video.
  const duration = Math.max(prev.durationSeconds ?? 0, Number.isFinite(reported) && reported > 0 ? reported : 0) || null;
  const pos = Number(report.positionSeconds);
  const positionSeconds = Math.max(0, Math.floor(Number.isFinite(pos) ? Math.min(pos, duration ?? pos) : 0));
  if (!duration) {
    return { segments: prev.segments, durationSeconds: null, watchPct: 0, positionSeconds, accepted: false, lastWatchAt: prev.lastWatchAt ?? now };
  }

  const before = mergeSegments(prev.segments);
  const merged = mergeSegments([...before, ...sanitizeSegments(report.segments, duration)]);
  const added = watchedSeconds(merged) - watchedSeconds(before);
  const elapsed = prev.lastWatchAt ? Math.max(0, (now.getTime() - prev.lastWatchAt.getTime()) / 1000) : 0;
  const allowed = WATCH_ALLOWANCE_SECONDS + WATCH_RATE_CAP * elapsed;
  const accepted = added <= allowed;
  const segments = accepted ? merged : before;
  return {
    segments,
    durationSeconds: duration,
    watchPct: watchPercent(segments, duration),
    positionSeconds,
    accepted,
    // Rejected reports keep the old stamp, so the next one has more time to cover the same ranges.
    lastWatchAt: accepted || !prev.lastWatchAt ? now : prev.lastWatchAt,
  };
}
