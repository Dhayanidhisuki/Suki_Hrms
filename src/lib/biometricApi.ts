/**
 * Client for the biometric controller's HTTP API (the on-premise device
 * server, e.g. http://192.168.1.162:8080). Read-only: it fetches the daily
 * first-in / last-out rollup for a date range.
 *
 *   GET {BIOMETRIC_API_URL}/api/v1/attendance
 *       ?startDate=dd/MM/yyyy HH:mm:ss&endDate=dd/MM/yyyy HH:mm:ss
 *       &includeEvents=true&includeDaily=true
 *   header X-API-Key: {BIOMETRIC_API_KEY}
 *
 * Response: { "daily-attendance": [ { date, userid, username, firstIn, lastOut?, eventCount } ],
 *             "event-ta-date":    [ { userid, username, eventdatetime, entryexittype, mastercontrollerid } ] }
 *   - The daily rollup only covers some enrolled users — on the Suki
 *     controller the Chennai IDs (E022, E029, …) never appear in it although
 *     their raw scans do. So the raw events are fetched too, and any
 *     user/day missing from the rollup is rebuilt from them (first scan in,
 *     last scan out) — see mergeEventDays. Rollup days are used as-is.
 *   - date / firstIn / lastOut are dd/MM/yyyy[ HH:mm:ss] strings (never
 *     parse these with `new Date(str)` — that reads 04/09 as 9 April).
 *   - lastOut is absent when the person punched only once that day — but this
 *     controller often sends lastOut = shiftEndTime on single-punch days; the
 *     parser below discards that phantom out (see phantomOut).
 *   - userid is the device enrolment ID as a string ("105", "099", "E062"),
 *     not our employee code — see resolveDeviceUser in biometricSync.ts.
 *
 * Configuration comes from env only; the key never reaches the browser.
 *
 * TLS: the on-prem controller (e.g. 192.168.1.151:9593) serves this over
 * HTTPS with a self-signed / internal-CA certificate that Node won't trust
 * by default (fetch fails with "unable to verify the first certificate").
 * Set BIOMETRIC_API_ALLOW_SELF_SIGNED=true to accept it — opt-in, and only
 * affects this one client, never global Node TLS behaviour.
 *
 * BIOMETRIC_SOURCE=matrix-api swaps this client for the Matrix COSEC web API
 * (matrixApi.ts, MATRIX_API_URL/USER/PASSWORD): biometricApiConfigured,
 * testDeviceConnection and fetchDeviceDailyAttendance delegate, so every
 * caller (sync route, lookup-user, scheduler, app-sync) switches source
 * without code changes.
 */

import { Agent } from 'undici';

const insecureDispatcher =
  process.env.BIOMETRIC_API_ALLOW_SELF_SIGNED === 'true' ? new Agent({ connect: { rejectUnauthorized: false } }) : undefined;

export interface DeviceDailyRow {
  date: string; // dd/MM/yyyy
  userid: string;
  username: string;
  firstIn?: string; // dd/MM/yyyy HH:mm:ss
  lastOut?: string;
  eventCount?: number;
  shiftEndTime?: string; // dd/MM/yyyy HH:mm:ss — the device's scheduled shift end
}

export interface DevicePunch {
  /** Calendar date of the punch (UTC midnight of that day). */
  date: Date;
  /** Wall-clock punch stored via setUTCHours — same convention as DailyAttendance.inTime. */
  at: Date;
}

export interface ParsedDeviceDay {
  userid: string;
  username: string;
  date: Date; // UTC midnight of the attendance date
  firstIn: DevicePunch | null;
  lastOut: DevicePunch | null;
  eventCount: number;
}

/** BIOMETRIC_SOURCE=matrix-api routes the device feed through the Matrix COSEC API instead of the Suki controller API. */
function matrixSourceEnabled(): boolean {
  return process.env.BIOMETRIC_SOURCE === 'matrix-api';
}

export function biometricApiConfigured(): boolean {
  if (matrixSourceEnabled()) {
    return Boolean(process.env.MATRIX_API_URL && process.env.MATRIX_API_USER && process.env.MATRIX_API_PASSWORD);
  }
  return Boolean(process.env.BIOMETRIC_API_URL && process.env.BIOMETRIC_API_KEY);
}

/** "dd/MM/yyyy[ HH:mm[:ss]]" -> punch, or null when it doesn't parse. */
export function parseDeviceDateTime(s: string | undefined | null): DevicePunch | null {
  if (!s) return null;
  const m = s.trim().match(/^(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2})(?::(\d{2}))?)?$/);
  if (!m) return null;
  const [, dd, mm, yyyy, hh = '0', mi = '0'] = m;
  const day = Number(dd);
  const month = Number(mm);
  const year = Number(yyyy);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  const at = new Date(Date.UTC(year, month - 1, day, Number(hh), Number(mi), 0, 0));
  if (Number.isNaN(date.getTime())) return null;
  return { date, at };
}

function formatDeviceDateTime(d: Date, endOfDay: boolean): string {
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = d.getUTCFullYear();
  return `${dd}/${mm}/${yyyy} ${endOfDay ? '23:59:59' : '00:00:00'}`;
}

/**
 * Turns Node's opaque `TypeError: fetch failed` into something an HR admin
 * can act on: the socket-level code (ECONNREFUSED = nothing listening on
 * that port, ETIMEDOUT/EHOSTUNREACH = firewall or host down, ENOTFOUND =
 * bad hostname) plus the host:port it tried.
 */
export function describeFetchError(err: unknown, url: URL, timeoutMs: number): string {
  if (err instanceof Error && err.name === 'AbortError') {
    return `Device API at ${url.host} did not answer within ${Math.round(timeoutMs / 1000)}s (timed out)`;
  }
  const cause = (err as { cause?: { code?: string; message?: string } })?.cause;
  const code = cause?.code;
  const hint =
    code === 'ECONNREFUSED'
      ? 'connection refused — nothing is listening on that port (device API service stopped, or bound to localhost)'
      : code === 'ETIMEDOUT' || code === 'UND_ERR_CONNECT_TIMEOUT' || code === 'EHOSTUNREACH' || code === 'ENETUNREACH'
        ? 'no route / no reply — host down or a firewall is dropping the connection'
        : code === 'ENOTFOUND'
          ? 'hostname does not resolve'
          : code === 'ECONNRESET'
            ? 'connection reset by the device API'
            : null;
  const base = err instanceof Error ? err.message : String(err);
  if (code) return `Cannot reach device API at ${url.host}: ${code}${hint ? ` (${hint})` : ''}`;
  if (cause?.message) return `Cannot reach device API at ${url.host}: ${cause.message}`;
  return `Cannot reach device API at ${url.host}: ${base}`;
}

function buildAttendanceUrl(base: string, rangeStart: Date, rangeEnd: Date, includeEvents = false): URL {
  const url = new URL('/api/v1/attendance', base);
  url.searchParams.set('startDate', formatDeviceDateTime(rangeStart, false));
  url.searchParams.set('endDate', formatDeviceDateTime(rangeEnd, true));
  url.searchParams.set('includeEvents', String(includeEvents));
  url.searchParams.set('includeDaily', 'true');
  return url;
}

/**
 * One GET against the device API with the configured timeout. Network
 * failures are retried (BIOMETRIC_API_RETRIES, default 2, ~2s apart) because
 * the on-prem controller has been observed flapping; HTTP errors are not.
 */
async function deviceGet(url: URL, key: string): Promise<Response> {
  const timeoutMs = Number(process.env.BIOMETRIC_API_TIMEOUT_MS ?? 30000);
  const retries = Math.max(0, Number(process.env.BIOMETRIC_API_RETRIES ?? 2));
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, {
        headers: { 'X-API-Key': key, Accept: 'application/json' },
        signal: controller.signal,
        cache: 'no-store',
        ...(insecureDispatcher ? { dispatcher: insecureDispatcher } : {}),
      } as RequestInit);
    } catch (err) {
      lastErr = err;
      if (attempt < retries) await new Promise((r) => setTimeout(r, 2000));
    } finally {
      clearTimeout(timeout);
    }
  }
  throw new Error(describeFetchError(lastErr, url, timeoutMs) + (retries ? ` — after ${retries + 1} attempts` : ''));
}

export interface DeviceConnectionTest {
  ok: boolean;
  url: string;
  httpStatus: number | null;
  ms: number;
  rows?: number;
  error?: string;
}

/**
 * Lightweight reachability check for the Biometric page's "Test connection"
 * button: one request for today's rollup, no DB writes, no retries.
 */
export async function testDeviceConnection(): Promise<DeviceConnectionTest> {
  if (matrixSourceEnabled()) {
    const { testMatrixConnection } = await import('./matrixApi');
    return testMatrixConnection();
  }
  const base = process.env.BIOMETRIC_API_URL;
  const key = process.env.BIOMETRIC_API_KEY;
  if (!base || !key) return { ok: false, url: base ?? '', httpStatus: null, ms: 0, error: 'BIOMETRIC_API_URL / BIOMETRIC_API_KEY are not configured' };
  const today = new Date();
  const day = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
  const url = buildAttendanceUrl(base, day, day);
  const timeoutMs = Number(process.env.BIOMETRIC_API_TIMEOUT_MS ?? 30000);
  const started = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { 'X-API-Key': key, Accept: 'application/json' },
      signal: controller.signal,
      cache: 'no-store',
      ...(insecureDispatcher ? { dispatcher: insecureDispatcher } : {}),
    } as RequestInit);
    const ms = Date.now() - started;
    if (!res.ok) return { ok: false, url: url.host, httpStatus: res.status, ms, error: `Device API responded ${res.status} ${res.statusText}` };
    const body = (await res.json().catch(() => null)) as { 'daily-attendance'?: unknown[] } | null;
    const rows = Array.isArray(body?.['daily-attendance']) ? body['daily-attendance'].length : undefined;
    return { ok: true, url: url.host, httpStatus: res.status, ms, rows };
  } catch (err) {
    return { ok: false, url: url.host, httpStatus: null, ms: Date.now() - started, error: describeFetchError(err, url, timeoutMs) };
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Fetches and parses the daily rollup for [rangeStart, rangeEnd] (both UTC
 * midnight dates, inclusive). Throws on network / HTTP / shape errors so the
 * caller can record a failed run.
 */
export async function fetchDeviceDailyAttendance(rangeStart: Date, rangeEnd: Date): Promise<ParsedDeviceDay[]> {
  if (matrixSourceEnabled()) {
    const { fetchMatrixDailyAttendance } = await import('./matrixApi');
    return fetchMatrixDailyAttendance(rangeStart, rangeEnd);
  }
  const base = process.env.BIOMETRIC_API_URL;
  const key = process.env.BIOMETRIC_API_KEY;
  if (!base || !key) throw new Error('BIOMETRIC_API_URL / BIOMETRIC_API_KEY are not configured');

  const url = buildAttendanceUrl(base, rangeStart, rangeEnd, true);
  const res = await deviceGet(url, key);
  if (!res.ok) throw new Error(`Device API responded ${res.status} ${res.statusText}`);

  const body = (await res.json()) as { 'daily-attendance'?: DeviceDailyRow[]; 'event-ta-date'?: DeviceEventRow[] };
  const rows = body['daily-attendance'];
  if (!Array.isArray(rows)) throw new Error('Device API response has no "daily-attendance" array');

  return mergeEventDays(parseDailyRows(rows), Array.isArray(body['event-ta-date']) ? body['event-ta-date'] : []);
}

export interface DeviceEventRow {
  userid: string;
  username?: string;
  eventdatetime: string; // dd/MM/yyyy HH:mm:ss
}

/** Scans this close to the first one count as repeats, not an out-punch. */
const REPEAT_SCAN_WINDOW_MS = 5 * 60 * 1000;

/** "E062" / "062" / "62" all key the same person — mirrors normaliseDeviceUserId in biometricSync.ts. */
function deviceUserKey(userid: string): string {
  return userid.trim().toUpperCase().replace(/^E/, '').replace(/^0+(?=\d)/, '');
}

/**
 * Adds a day for every user/date that has raw scans but no rollup row:
 * first scan is the in-punch, last scan the out-punch (none when there was
 * only one scan, so the day surfaces as a MissingPunch). Rollup days win
 * wherever both exist, so their behaviour is unchanged.
 */
export function mergeEventDays(daily: ParsedDeviceDay[], events: DeviceEventRow[]): ParsedDeviceDay[] {
  const covered = new Set(daily.map((d) => `${deviceUserKey(d.userid)}|${d.date.toISOString().slice(0, 10)}`));
  const byDay = new Map<string, { userid: string; username: string; date: Date; scans: DevicePunch[] }>();
  for (const e of events) {
    const scan = parseDeviceDateTime(e.eventdatetime);
    if (!scan || !e.userid) continue;
    const userid = String(e.userid).trim();
    const key = `${deviceUserKey(userid)}|${scan.date.toISOString().slice(0, 10)}`;
    if (covered.has(key)) continue;
    const day = byDay.get(key) ?? { userid, username: String(e.username ?? '').trim(), date: scan.date, scans: [] };
    day.scans.push(scan);
    byDay.set(key, day);
  }
  const fromEvents: ParsedDeviceDay[] = [...byDay.values()].map((d) => {
    const scans = d.scans.sort((a, b) => a.at.getTime() - b.at.getTime());
    const first = scans[0];
    const last = scans[scans.length - 1];
    return {
      userid: d.userid,
      username: d.username,
      date: d.date,
      firstIn: first,
      // Re-scans right after arriving (09:36, 09:37) are not an out-punch.
      lastOut: last.at.getTime() - first.at.getTime() > REPEAT_SCAN_WINDOW_MS ? last : null,
      eventCount: scans.length,
    };
  });
  return [...daily, ...fromEvents];
}

function parseDailyRows(rows: DeviceDailyRow[]): ParsedDeviceDay[] {
  const parsed: ParsedDeviceDay[] = [];
  for (const r of rows) {
    const day = parseDeviceDateTime(r.date);
    if (!day || !r.userid) continue; // unparseable row — skipped, counted by the caller via rowsFetched vs parsed
    const eventCount = Number(r.eventCount ?? 0) || 0;
    // The controller reports lastOut = the scheduled shift end on many
    // single-punch days (an auto punch-out, not a real scan). With only one
    // event there is no real out-punch, so drop it and let the day surface as
    // a MissingPunch for a mis-punch correction instead of paying phantom
    // hours/OT. Multi-event days are left as reported.
    const phantomOut = eventCount <= 1 && !!r.lastOut && !!r.shiftEndTime && r.lastOut.trim() === r.shiftEndTime.trim();
    parsed.push({
      userid: String(r.userid).trim(),
      username: String(r.username ?? '').trim(),
      date: day.date,
      firstIn: parseDeviceDateTime(r.firstIn),
      lastOut: phantomOut ? null : parseDeviceDateTime(r.lastOut),
      eventCount,
    });
  }
  return parsed;
}
