/**
 * Reads a filled Muster sheet (rows as SheetJS gives them) into bulk upload
 * items: one per day code, plus the month's OT / Permission / LOM totals placed
 * on the worked days (attendanceSpread.ts). Pure, so it is tested without a page.
 */

import { musterLeaveEntries, parseMusterCell } from '@/lib/attendanceMusterCodes';
import { parseHoursTotal, parseMinutesTotal, spreadMonthTotal } from '@/lib/attendanceSpread';

export type BulkItem = Record<string, unknown> & { row?: number };

/** One employee's month for the muster sheet. */
export interface MusterTemplateRow {
  empId: string;
  name: string;
  shift?: string | null;
  /** One code per day ('' = nothing saved). */
  cells: string[];
  /** Weekly off / holiday days (1-based), shaded grey. */
  offDays?: number[];
  /** "CL 3 · SL 2.5", for reading. */
  leaveBalance?: string | null;
  /** Saved minutes per day: their sum is the month's total in the sheet, and a changed total is placed on top of them. */
  otMinutes?: (number | null)[];
  permissionMinutes?: (number | null)[];
  lomMinutes?: (number | null)[];
}

export const sumOf = (a: (number | null)[] | undefined) => (a ?? []).reduce<number>((t, v) => t + (v ?? 0), 0);
const OT_STATUSES = new Set(['Present', 'OnDuty']);
const WORKED_STATUSES = new Set(['Present', 'HalfDay', 'OnDuty', 'Permission', 'MissingPunch']);

/** Per-day tabs of sheets downloaded before the monthly totals → the field the API takes. */
export const MINUTE_TABS = [['OT (min)', 'ot'], ['Permission (min)', 'permission'], ['LOM (min)', 'lom']] as const;

const ddmmyyyy = (iso: string) => `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)}`;

/** Excel cell → text: serial dates → DD-MM-YYYY, day fractions → HH:MM. */
export function cellText(v: unknown, kind: 'date' | 'time' | 'text'): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'number') {
    if (kind === 'time') {
      const mins = Math.round((v % 1) * 24 * 60);
      return `${String(Math.floor(mins / 60) % 24).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
    }
    if (kind === 'date') {
      const d = new Date(Math.round((v - 25569) * 86400 * 1000));
      return `${String(d.getUTCDate()).padStart(2, '0')}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${d.getUTCFullYear()}`;
    }
  }
  if (v instanceof Date) return kind === 'time' ? `${String(v.getHours()).padStart(2, '0')}:${String(v.getMinutes()).padStart(2, '0')}` : ddmmyyyy(v.toISOString());
  return String(v).trim();
}

/** Excel serial day → YYYY-MM-DD (the muster sheet's row 1 holds real dates). */
export const serialIso = (v: unknown): string | null => {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  return new Date(Math.round((v - 25569) * 86400 * 1000)).toISOString().slice(0, 10);
};

/** Muster sheet rows → bulk items, one per filled day cell (matching days are skipped server-side). */
export function readMuster(
  rows: unknown[][],
  /** The OT / Permission / LOM tabs, when the file has them. */
  minuteTabs: { field: (typeof MINUTE_TABS)[number][1]; rows: unknown[][] }[],
  leaves: ReturnType<typeof musterLeaveEntries>,
  expect?: { year: number; month: number; dates?: string[] },
  /** Every employee's saved month, to place a changed monthly total on. */
  saved: MusterTemplateRow[] = [],
): { items: BulkItem[]; problems: string[] } {
  const head = rows[0] ?? [];
  const text = head.map((h) => String(h ?? '').trim().toLowerCase());
  const empCol = text.indexOf('emp id');
  const shiftCol = text.indexOf('shift');
  const remarksCol = text.indexOf('remarks');
  if (empCol < 0) throw new Error('This file has no Emp ID column — download the muster sheet from here and fill that one.');
  const dayCols = head.map((h, i) => ({ i, iso: serialIso(h) })).filter((d): d is { i: number; iso: string } => !!d.iso);
  if (!dayCols.length) throw new Error('No dates found in row 1 — download the muster sheet from here and fill that one.');
  if (expect) {
    const want = `${expect.year}-${String(expect.month).padStart(2, '0')}`;
    const got = dayCols[0].iso.slice(0, 7);
    if (expect.dates ? dayCols.some((d) => !expect.dates!.includes(d.iso)) : got !== want) {
      if (expect.dates) throw new Error(`This sheet’s dates are not in the month shown. Switch the page to that month, or download the sheet again.`);
      const [y, m] = got.split('-').map(Number);
      const label = new Date(y, m - 1, 1).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
      throw new Error(`This sheet is for ${label}. Switch the page to that month, or download the sheet again.`);
    }
  }
  // Minutes by employee and date; rows of these tabs may be in any order.
  const minutes = new Map<string, Record<string, string>>();
  for (const { field, rows: tab } of minuteTabs) {
    const th = tab[0] ?? [];
    const tEmp = th.findIndex((h) => String(h ?? '').trim().toLowerCase() === 'emp id');
    if (tEmp < 0) continue;
    const tDays = th.map((h, i) => ({ i, iso: serialIso(h) })).filter((d): d is { i: number; iso: string } => !!d.iso);
    if (tDays.some((d) => !dayCols.some((x) => x.iso === d.iso))) throw new Error('The OT, Permission and LOM tabs are for other dates than the Muster tab — download the sheet again.');
    for (const r of tab.slice(1)) {
      const empId = cellText(r[tEmp], 'text').toUpperCase();
      if (!empId) continue;
      for (const { i, iso } of tDays) {
        const v = cellText(r[i], 'text');
        if (v) minutes.set(`${empId}|${iso}`, { ...minutes.get(`${empId}|${iso}`), [field]: v });
      }
    }
  }

  // The month's totals, typed beside Remarks (not in files that carry the per-day tabs).
  const totalCols = minuteTabs.length ? [] : ([
    { field: 'ot', name: 'OT (hours)', parse: parseHoursTotal, days: (s: MusterTemplateRow) => s.otMinutes },
    { field: 'permission', name: 'Permission (min)', parse: parseMinutesTotal, days: (s: MusterTemplateRow) => s.permissionMinutes },
    { field: 'lom', name: 'LOM (min)', parse: parseMinutesTotal, days: (s: MusterTemplateRow) => s.lomMinutes },
  ] as const).map((t) => ({ ...t, col: text.indexOf(t.name.toLowerCase()), was: text.indexOf(`as downloaded: ${t.name.toLowerCase()}`) })).filter((t) => t.col >= 0);
  const savedBy = new Map(saved.map((s) => [s.empId.trim().toUpperCase(), s]));
  const today = new Date().toLocaleDateString('en-CA');
  const problems: string[] = [];

  const out: BulkItem[] = [];
  rows.slice(1).forEach((r, i) => {
    const empId = cellText(r[empCol], 'text');
    if (!empId) return;
    const before = out.length;
    const shift = shiftCol >= 0 ? cellText(r[shiftCol], 'text') || null : null;
    const remarks = remarksCol >= 0 ? cellText(r[remarksCol], 'text') || null : null;
    for (const { i: c, iso } of dayCols) {
      const cell = parseMusterCell(r[c], leaves);
      const typed = minutes.get(`${empId.toUpperCase()}|${iso}`);
      if (!cell && !typed) continue;
      out.push({
        row: i + 2,
        employeeCode: empId,
        date: ddmmyyyy(iso),
        status: cell?.status ?? '',
        ...typed,
        ...(cell?.leaveType ? { leaveType: cell.leaveType, halfDay: !!cell.halfDay } : {}),
        ...(shift ? { shift } : {}),
        ...(remarks ? { remarks } : {}),
        keepIfSame: true,
      });
    }

    // Monthly totals → minutes per day.
    for (const t of totalCols) {
      const raw = cellText(r[t.col], 'text');
      if (!raw || (t.was >= 0 && raw === cellText(r[t.was], 'text'))) continue;
      const total = t.parse(raw);
      const mine = savedBy.get(empId.toUpperCase());
      const who = `${empId}${mine ? ` ${mine.name}` : ''}`;
      if (total === null) continue;
      if (Number.isNaN(total)) { problems.push(`${who}: ${t.name} "${raw}" not understood${t.field === 'ot' ? ' — hours, like 5.5' : ' — whole minutes, like 90'}`); continue; }
      if (!mine) { problems.push(`${who}: not in this month’s list, so its ${t.name} was not read`); continue; }
      // By date, so a moved or deleted day column cannot shift the saved figures.
      const at = dayCols.map(({ iso }, d) => expect?.dates?.indexOf(iso) ?? d);
      const now = at.map((d) => (t.days(mine) ?? [])[d] ?? 0);
      const savedLom = at.map((d) => mine.lomMinutes?.[d] ?? 0);
      if (t.was < 0 && total === sumOf(t.days(mine))) continue;
      // The day's status after this sheet: its code, else the saved one.
      const statusOf = dayCols.map(({ i: c }, d) => (parseMusterCell(r[c], leaves) ?? parseMusterCell(mine.cells[at[d]], leaves))?.status ?? '');
      const past = dayCols.map(({ iso }) => iso <= today);
      const worked = (set: Set<string>) => statusOf.map((s, d) => past[d] && set.has(s));
      let can = worked(t.field === 'ot' ? OT_STATUSES : WORKED_STATUSES);
      if (t.field === 'ot' && !can.some(Boolean)) can = worked(WORKED_STATUSES);
      const placed = spreadMonthTotal(
        dayCols.map((_, d) => ({ worked: can[d], minutes: can[d] ? now[d] : 0, want: t.field === 'permission' && can[d] ? savedLom[d] : 0 })),
        total,
      );
      if (!placed.ok) { problems.push(`${who}: ${t.name} ${raw} — ${placed.error}`); continue; }
      dayCols.forEach(({ iso }, d) => {
        const had = now[d];
        // LOM: every day that has some is decided, so payroll deducts exactly the total.
        if (t.field === 'lom' ? !had && !placed.minutes[d] : placed.minutes[d] === had) return;
        if (!can[d]) return; // the day's new code already drops its minutes
        let item = out.slice(before).find((x) => x.date === ddmmyyyy(iso));
        if (!item) {
          item = { row: i + 2, employeeCode: empId, date: ddmmyyyy(iso), status: '', keepIfSame: true };
          out.push(item);
        }
        item[t.field] = String(placed.minutes[d]);
        if (t.field === 'lom') item.decideLom = true;
      });
    }
  });
  if (!out.length && !problems.length) throw new Error('No day codes or totals are filled in this file.');
  return { items: out, problems };
}
