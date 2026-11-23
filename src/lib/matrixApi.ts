/**
 * Client for the Matrix COSEC web API — used instead of biometricApi.ts when
 * BIOMETRIC_SOURCE=matrix-api (Neo Heights: COSEC server published on
 * http://<ip>:81/cosec, api user via HTTP Basic auth).
 *
 *   GET {MATRIX_API_URL}/api.svc/v2/attendance-daily
 *       ?action=get;date-range=ddmmyyyy-ddmmyyyy
 *   Authorization: Basic base64(MATRIX_API_USER:MATRIX_API_PASSWORD)
 *
 * Response is pipe-delimited text ending in a literal <EOT> marker:
 *   UserID|UserName|ProcessDate|Punch1|Punch2|WorkingShift|LateIn|EarlyOut|Overtime|WorkTime
 *   009|MAHESH KUMAR|07/11/2026|07/11/2026 09:25:31|07/11/2026 13:24:43|GS|25|0|0|239
 *   <EOT>
 *
 *   - One row per enrolled user per day, including users with no punches —
 *     those rows are dropped (a punch-less device row carries nothing the
 *     attendance merge can use).
 *   - Punch1/Punch2 are the day's first and last scans; Punch2 is empty on
 *     single-punch days, which surfaces as a MissingPunch downstream.
 *   - ProcessDate/PunchN are dd/MM/yyyy[ HH:mm:ss] — the same format the Suki
 *     controller uses, so parseDeviceDateTime is reused verbatim.
 *   - Other COSEC versions (KUN, 61.12.35.92:89) put WorkingShift before the
 *     punches and send time-only Punch1_Time/OutPunch_Time — columns are read
 *     from the header row; see columnsFromHeader / parsePunchCell.
 *   - Failure responses are plain text "failed: <code> : <message>" — never
 *     pipe rows — and are thrown as errors.
 *   - userid is the COSEC enrolment ID ("009", "164A", "HK2"); it resolves to
 *     an employee via resolveDeviceUser in biometricSync.ts (oldEmployeeCode).
 *
 * The service's only other methods (WCF help: Ping, V2/DataTransfer,
 * V2/FaceRecognition, V2/MultipleAPI) and api.svc/v2/events aren't needed for
 * the daily rollup — events has no documented 'get' action and returned
 * "Invalid command" for every verb tried.
 */

import { parseDeviceDateTime, type DeviceConnectionTest, type DevicePunch, type ParsedDeviceDay } from './biometricApi';

export function matrixApiConfigured(): boolean {
  return Boolean(process.env.MATRIX_API_URL && process.env.MATRIX_API_USER && process.env.MATRIX_API_PASSWORD);
}

function authHeader(): string {
  return 'Basic ' + Buffer.from(`${process.env.MATRIX_API_USER}:${process.env.MATRIX_API_PASSWORD}`).toString('base64');
}

/** "ddmmyyyy" — the literal format the COSEC date-range parameter requires. */
function formatCosecDate(d: Date): string {
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  return `${dd}${mm}${d.getUTCFullYear()}`;
}

/** One GET against the COSEC API with timeout + retry on network failures only. */
async function cosecGet(url: URL): Promise<Response> {
  const timeoutMs = Number(process.env.MATRIX_API_TIMEOUT_MS ?? 30000);
  const retries = Math.max(0, Number(process.env.MATRIX_API_RETRIES ?? 2));
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, {
        headers: { Authorization: authHeader(), Accept: 'text/plain' },
        signal: controller.signal,
        cache: 'no-store',
      });
    } catch (err) {
      lastErr = err;
      if (attempt < retries) await new Promise((r) => setTimeout(r, 2000));
    } finally {
      clearTimeout(timeout);
    }
  }
  const base = lastErr instanceof Error ? lastErr.message : String(lastErr);
  throw new Error(`Cannot reach COSEC API at ${url.host}: ${base}${retries ? ` — after ${retries + 1} attempts` : ''}`);
}

/**
 * Column positions, read from the header row. COSEC versions differ:
 *   Neo Heights: UserID|UserName|ProcessDate|Punch1|Punch2|WorkingShift|…
 *                (punches are full "dd/MM/yyyy HH:mm:ss")
 *   KUN:         UserID|UserName|ProcessDate|WorkingShift|Punch1_Time|OutPunch_Time|…
 *                (punches are time-only "HH:mm:ss")
 * Without a header the Neo Heights positions are assumed.
 */
interface CosecColumns { userid: number; username: number; processDate: number; punchIn: number; punchOut: number }

const DEFAULT_COLUMNS: CosecColumns = { userid: 0, username: 1, processDate: 2, punchIn: 3, punchOut: 4 };

function columnsFromHeader(header: string): CosecColumns {
  const names = header.split('|').map((h) => h.trim().toLowerCase());
  const find = (...candidates: string[]) => {
    for (const c of candidates) {
      const i = names.indexOf(c);
      if (i >= 0) return i;
    }
    return -1;
  };
  const cols: CosecColumns = {
    userid: find('userid'),
    username: find('username'),
    processDate: find('processdate'),
    punchIn: find('punch1', 'punch1_time'),
    punchOut: find('punch2', 'punch2_time', 'outpunch_time'),
  };
  // Header present but unrecognised — fall back rather than drop every row.
  return Object.values(cols).some((i) => i < 0) ? DEFAULT_COLUMNS : cols;
}

/**
 * A punch cell: either a full "dd/MM/yyyy HH:mm[:ss]" or a bare "HH:mm[:ss]"
 * on the row's ProcessDate. `notBefore` rolls a bare time to the next day when
 * it is earlier than the in-punch (a night shift whose out-punch is past
 * midnight).
 */
function parsePunchCell(cell: string | undefined, processDay: Date, notBefore?: DevicePunch | null): DevicePunch | null {
  const full = parseDeviceDateTime(cell);
  if (full) return full;
  const m = String(cell ?? '').trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) return null;
  const hh = Number(m[1]);
  const mi = Number(m[2]);
  if (hh > 23 || mi > 59) return null;
  let at = new Date(processDay.getTime() + (hh * 60 + mi) * 60_000);
  if (notBefore && at.getTime() < notBefore.at.getTime()) at = new Date(at.getTime() + 86_400_000);
  const date = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()));
  return { date, at };
}

/** Parses the pipe-delimited attendance-daily body into device days. */
export function parseCosecDaily(body: string): ParsedDeviceDay[] {
  const days: ParsedDeviceDay[] = [];
  let cols = DEFAULT_COLUMNS;
  for (const line of body.split(/\r?\n/)) {
    const row = line.trim();
    if (!row || row === '<EOT>') continue;
    if (/^userid\|/i.test(row)) {
      cols = columnsFromHeader(row);
      continue;
    }
    const cells = row.split('|');
    const userid = cells[cols.userid];
    const username = cells[cols.username];
    const day = parseDeviceDateTime(cells[cols.processDate]);
    if (!day) continue;
    const firstIn = parsePunchCell(cells[cols.punchIn], day.date);
    let lastOut = parsePunchCell(cells[cols.punchOut], day.date, firstIn);
    if (!userid || !day || (!firstIn && !lastOut)) continue;
    if (lastOut && firstIn && lastOut.at.getTime() === firstIn.at.getTime()) lastOut = null;
    days.push({
      userid: userid.trim(),
      username: String(username ?? '').trim(),
      date: day.date,
      firstIn,
      lastOut,
      eventCount: (firstIn ? 1 : 0) + (lastOut ? 1 : 0),
    });
  }
  return days;
}

/**
 * Fetches the COSEC daily attendance rollup for [rangeStart, rangeEnd]
 * (UTC midnights, inclusive). Throws on network / HTTP / protocol errors.
 */
export async function fetchMatrixDailyAttendance(rangeStart: Date, rangeEnd: Date): Promise<ParsedDeviceDay[]> {
  const base = process.env.MATRIX_API_URL;
  if (!matrixApiConfigured() || !base) throw new Error('MATRIX_API_URL / MATRIX_API_USER / MATRIX_API_PASSWORD are not configured');
  // String concat, not new URL(path, base): base already ends in /cosec and a
  // leading-slash path would drop it and hit /api.svc at the server root.
  const url = new URL(`${base.replace(/\/+$/, '')}/api.svc/v2/attendance-daily`);
  url.search = `action=get;date-range=${formatCosecDate(rangeStart)}-${formatCosecDate(rangeEnd)}`;
  const res = await cosecGet(url);
  if (!res.ok) throw new Error(`COSEC API responded ${res.status} ${res.statusText}`);
  const body = await res.text();
  if (body.startsWith('failed:')) throw new Error(`COSEC API: ${body.trim()}`);
  return parseCosecDaily(body);
}

/** Reachability check for the Biometric page's "Test connection" button. */
export async function testMatrixConnection(): Promise<DeviceConnectionTest> {
  const base = process.env.MATRIX_API_URL;
  if (!matrixApiConfigured() || !base) {
    return { ok: false, url: base ?? '', httpStatus: null, ms: 0, error: 'MATRIX_API_URL / MATRIX_API_USER / MATRIX_API_PASSWORD are not configured' };
  }
  const started = Date.now();
  try {
    const today = new Date();
    const day = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate()));
    const rows = await fetchMatrixDailyAttendance(day, day);
    return { ok: true, url: new URL(base).host, httpStatus: 200, ms: Date.now() - started, rows: rows.length };
  } catch (err) {
    return { ok: false, url: new URL(base).host, httpStatus: null, ms: Date.now() - started, error: err instanceof Error ? err.message : String(err) };
  }
}
