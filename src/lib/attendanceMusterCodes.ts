/**
 * Day codes for the muster-format attendance sheet (2026-11-20): one row per
 * employee, one column per day, each cell a short code picked from a drop-down.
 * Shared by the sheet builder (server) and the upload parser (browser), so the
 * codes offered and the codes read back can never drift apart.
 */

export const MUSTER_STATUS_CODES = [
  { code: 'P', status: 'Present', label: 'Present' },
  { code: 'A', status: 'Absent', label: 'Absent' },
  { code: 'HD', status: 'HalfDay', label: 'Half day' },
  { code: 'OD', status: 'OnDuty', label: 'On duty' },
  { code: 'LOP', status: 'LOP', label: 'Loss of pay' },
  { code: 'WO', status: 'WeeklyOff', label: 'Weekly off' },
  { code: 'HO', status: 'Holiday', label: 'Holiday' },
  { code: 'PR', status: 'Permission', label: 'Permission' },
  { code: 'MP', status: 'MissingPunch', label: 'Missing punch' },
  { code: 'L', status: 'Leave', label: 'Leave already entered (kept as it is)' },
] as const;

const CODE_BY_STATUS = new Map<string, string>(MUSTER_STATUS_CODES.map((c) => [c.status, c.code]));
const STATUS_BY_CODE = new Map<string, string>(MUSTER_STATUS_CODES.map((c) => [c.code, c.status]));

export interface MusterLeaveIn {
  code: string;
  name: string;
}
export interface MusterLeaveEntry {
  /** Full day, e.g. "CL" ("L-LOP" when the leave code clashes with a status code). */
  full: string;
  /** Half day, e.g. "CL/2". */
  half: string;
  name: string;
}

/** Leave types as drop-down codes: `CL` for a full day, `CL/2` for half a day. */
export function musterLeaveEntries(leaves: MusterLeaveIn[]): MusterLeaveEntry[] {
  const seen = new Set<string>();
  const out: MusterLeaveEntry[] = [];
  for (const l of leaves) {
    const raw = String(l.code ?? '').trim().toUpperCase();
    if (!raw) continue;
    const full = STATUS_BY_CODE.has(raw) ? `L-${raw}` : raw;
    if (seen.has(full)) continue;
    seen.add(full);
    out.push({ full, half: `${full}/2`, name: l.name });
  }
  return out;
}

/** A saved day's status → the code shown in the sheet ('' for no record). */
export function musterCodeForStatus(status: string | null | undefined): string {
  if (!status || status === 'NoRecord') return '';
  return CODE_BY_STATUS.get(status) ?? status;
}

export type MusterCell =
  | { status: string; leaveType?: string; halfDay?: boolean }
  | null;

/**
 * One cell → what the bulk API takes. Blank → null (day skipped). Unknown text
 * is passed on as the status, so the server's own aliases ("Present", "wo"…)
 * still work and anything else shows up as an error row in the preview.
 */
export function parseMusterCell(raw: unknown, leaves: MusterLeaveEntry[]): MusterCell {
  const text = String(raw ?? '').trim();
  if (!text) return null;
  const up = text.toUpperCase().replace(/\s+/g, '');
  const status = STATUS_BY_CODE.get(up);
  if (status) return { status };
  for (const l of leaves) {
    if (up === l.full) return { status: 'Leave', leaveType: l.full.replace(/^L-/, ''), halfDay: false };
    if (up === l.half || up === `${l.full}½`) return { status: 'Leave', leaveType: l.full.replace(/^L-/, ''), halfDay: true };
  }
  return { status: text };
}
