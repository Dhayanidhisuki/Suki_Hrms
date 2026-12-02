/**
 * Bulk attendance changes (2026-11-18) — one engine for:
 *   - Daily Attendance: select rows → change status;
 *   - Monthly Attendance: select employee-days → change status;
 *   - Excel bulk upload on both pages (one row per employee per date).
 *
 * Every item is checked first (dry run = preview): employee, date, status,
 * times, frozen month, approved leave on the day, leave type and balance.
 * Applying then saves only the rows that change:
 *   - statuses that carry punches (Present, Half day, On duty) take In / Out
 *     from the item, else from the employee's shift for that day (Half day:
 *     the first half of the shift);
 *   - Leave goes through the HR leave entry (createApprovedLeave): the leave
 *     is approved, the balance deducted and the day linked to it;
 *   - everything else goes through the same save as the daily editor
 *     (saveAttendanceDay), as source 'manual' — a later device / app sync
 *     never overwrites it.
 *
 * 2026-11-20: an item may name a `shift` (Shift master code or name) — the
 * changed day takes that shift and its timing. Muster-sheet cells send
 * `keepIfSame`: a day whose saved status already matches is left exactly as it
 * is (real punches and an entered leave are never re-written).
 *
 * 2026-11-25: OT, Permission and LOM columns (whole minutes). The sheet is
 * pre-filled with the saved figures, so a value equal to the saved one, or a
 * blank, is "not typed": the day is calculated from its punches as before.
 *   - ot          replaces the day's calculated OT (then approval / pay limits
 *                 work on it as always); employees allowed OT only;
 *   - permission  the day's total excused minutes (as in the daily editor);
 *   - lom         HR's decision on the day's LOM: > 0 = approved for that many
 *                 minutes, 0 = not deducted. Needs the LOM approval permission,
 *                 never one's own day, and no LOM approvers in Approval Chain.
 * A row may carry only these (no status): the saved day keeps its status.
 *
 * 2026-12-01:
 *   - status WFH: the day is saved Present (shift timing, as Present) and an
 *     approved one-day Work From Home request is recorded, exactly what
 *     approving a WFH request does — so the grid shows WFH and payroll reads P.
 *   - Leave with `halfDay` + `halfSession` ('first' | 'second' = the half that
 *     is leave): half leave + half present. The worked half keeps the day's
 *     punches (not a full Present day's), else takes that half of the shift;
 *     the day is HalfDay linked to
 *     the half-day leave, with late / early / OT cleared (the other half is
 *     leave). Allowed on a day that reads Present — it is rewritten first.
 */

import { prisma } from '@/lib/prisma';
import { empId } from '@/lib/employeeId';
import { getAttendanceLock } from '@/lib/attendanceFreeze';
import { findLinkedLeaveDates } from '@/lib/leave/leaveDays';
import { validateLeaveSubmission } from '@/lib/leave/submission';
import { createApprovedLeave } from '@/lib/leave/hrLeave';
import { refreshSummariesForCalendarMonth, resolveEmployeeShiftConfig, resolveDailyShiftWithOverride } from '@/lib/biometricConversion';
import { saveAttendanceDay } from '@/lib/attendanceSaveDay';
import { getApprovedPermissionMinutes, excusedMinutesFor, permissionWindowsFor } from '@/lib/permissionExcuse';
import { chainStart } from '@/lib/approvalChainEngine';
import { dayLomMinutes } from '@/lib/dayLom';

export const BULK_STATUSES = [
  'Present', 'Absent', 'HalfDay', 'WeeklyOff', 'Holiday', 'Leave', 'Permission', 'OnDuty', 'MissingPunch', 'LOP', 'WFH',
] as const;
export type BulkStatus = (typeof BULK_STATUSES)[number];

/** Statuses whose day carries punch times — filled from the shift when not given. */
export const TIMED_STATUSES = new Set<BulkStatus>(['Present', 'HalfDay', 'OnDuty', 'WFH']);

const STATUS_ALIASES: Record<string, BulkStatus> = {
  present: 'Present', p: 'Present',
  wfh: 'WFH', 'work from home': 'WFH',
  absent: 'Absent', a: 'Absent',
  halfday: 'HalfDay', 'half day': 'HalfDay', half: 'HalfDay', h: 'HalfDay', hd: 'HalfDay',
  weeklyoff: 'WeeklyOff', 'weekly off': 'WeeklyOff', wo: 'WeeklyOff', w: 'WeeklyOff', off: 'WeeklyOff',
  holiday: 'Holiday', hol: 'Holiday', ho: 'Holiday',
  leave: 'Leave', l: 'Leave',
  permission: 'Permission', pr: 'Permission',
  onduty: 'OnDuty', 'on duty': 'OnDuty', od: 'OnDuty',
  missingpunch: 'MissingPunch', 'missing punch': 'MissingPunch', mp: 'MissingPunch',
  lop: 'LOP', 'loss of pay': 'LOP', lossofpay: 'LOP',
};

/** 'Half day', 'HALFDAY', 'hd' → 'HalfDay'; null when unknown. */
export function normalizeStatus(raw: string | null | undefined): BulkStatus | null {
  if (!raw) return null;
  const k = String(raw).trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
  return STATUS_ALIASES[k] ?? STATUS_ALIASES[k.replace(/\s/g, '')] ?? null;
}

/** '09:30', '9:30', '9.30', '9:30 PM', '21:30:00' → minutes since midnight; null for blank; NaN for junk. */
export function parseTime(raw: string | null | undefined): number | null {
  if (raw === null || raw === undefined || String(raw).trim() === '') return null;
  const m = String(raw).trim().toLowerCase().match(/^(\d{1,2})[:.](\d{2})(?::\d{2})?\s*(am|pm)?$/);
  if (!m) return NaN;
  let h = Number(m[1]);
  const min = Number(m[2]);
  if (m[3] === 'pm' && h < 12) h += 12;
  if (m[3] === 'am' && h === 12) h = 0;
  if (h > 23 || min > 59) return NaN;
  return h * 60 + min;
}

/** '90', '1:30' → whole minutes; null for blank; NaN for anything else ('1.5', text, over 24 h). */
export function parseMinutes(raw: string | null | undefined): number | null {
  if (raw === null || raw === undefined || String(raw).trim() === '') return null;
  const s = String(raw).trim();
  const t = s.match(/^(\d{1,2}):([0-5]\d)$/);
  const n = t ? Number(t[1]) * 60 + Number(t[2]) : /^\d+(\.0+)?$/.test(s) ? Number(s) : NaN;
  return n <= 24 * 60 ? n : NaN;
}

/** 'YYYY-MM-DD', 'DD-MM-YYYY', 'DD/MM/YYYY' → UTC midnight; null when invalid. */
export function parseDate(raw: string | null | undefined): Date | null {
  const s = String(raw ?? '').trim();
  let y: number, mo: number, d: number;
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  else if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/))) [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  else return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d ? dt : null;
}

const hhmm = (mins: number) => `${String(Math.floor(mins / 60) % 24).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const wallClock = (t: Date | null | undefined) => (t ? hhmm(t.getUTCHours() * 60 + t.getUTCMinutes()) : null);
/** Wall-clock minutes on `date` → the stored value (wall clock kept as UTC); +1 day when it wraps. */
const toStored = (date: Date, mins: number, nextDay = false) =>
  new Date(date.getTime() + (nextDay ? 24 * 60 : 0) * 60_000 + mins * 60_000);

export interface BulkItemIn {
  /** Spreadsheet row number, echoed back in the result. */
  row?: number;
  employeeId?: number;
  /** Emp ID as shown on screen (employee code or old / device code). */
  employeeCode?: string;
  date: string;
  /** Blank = keep the saved status (a row that only carries OT / Permission / LOM). */
  status: string;
  inTime?: string | null;
  outTime?: string | null;
  remarks?: string | null;
  /** Leave type id, or its code / name (upload). Required for status Leave. */
  leaveMasterId?: number | null;
  leaveType?: string | null;
  halfDay?: boolean;
  /** With halfDay: the half that is leave — the other half is saved as present. */
  halfSession?: 'first' | 'second' | null;
  /** Fill missing In / Out from the shift for Present / Half day / On duty. Default true. */
  useShiftTimes?: boolean;
  /** Shift master code or name for this day (blank = the employee's own shift). */
  shift?: string | null;
  /** Muster cell: leave the day untouched when its saved status already matches. */
  keepIfSame?: boolean;
  /** Whole minutes; blank or equal to the saved figure = not typed. */
  ot?: string | null;
  permission?: string | null;
  lom?: string | null;
  /** Monthly LOM total: `lom` is the decision for this day even when it equals the calculated figure. */
  decideLom?: boolean;
}

export interface BulkItemResult {
  row: number;
  employeeId: number | null;
  employeeCode: string;
  name: string;
  date: string;
  fromStatus: string | null;
  status: string;
  inTime: string | null;
  outTime: string | null;
  leaveType: string | null;
  /** Typed in the sheet and different from the saved day; null = not changed. */
  otMinutes: number | null;
  permissionMinutes: number | null;
  lomMinutes: number | null;
  /** Something to know about a row that will save. */
  note?: string;
  result: 'unchanged' | 'change' | 'saved' | 'error';
  message?: string;
}

export interface BulkSummary {
  total: number;
  unchanged: number;
  change: number;
  saved: number;
  errors: number;
}

interface Prepared {
  res: BulkItemResult;
  employeeId: number;
  date: Date;
  status: BulkStatus;
  inMins: number | null;
  outMins: number | null;
  remarks: string | null;
  leaveMasterId: number | null;
  halfDay: boolean;
  /** Half leave + half present: the half that is leave, and the leave code for the remarks. */
  halfSession: 'first' | 'second' | null;
  leaveCode: string | null;
  /** WFH: an approved WFH request already covers the day. */
  hasWfh: boolean;
  shiftMasterId: number | null;
  existingStatus: string | null;
  existingHasPunch: boolean;
  inTime: Date | null;
  outTime: Date | null;
  /** Minutes to keep when the punches do not change. */
  metrics: { workingMinutes: number; lateMinutes: number; earlyOutMinutes: number; otMinutesCalculated: number };
  ot: number | null;
  permission: number | null;
  lom: number | null;
}

const NO_METRICS = { workingMinutes: 0, lateMinutes: 0, earlyOutMinutes: 0, otMinutesCalculated: 0 };
const DAY_SELECT = {
  employeeId: true, date: true, status: true, inTime: true, outTime: true, remarks: true, leaveApplicationId: true, shiftMasterId: true,
  workingMinutes: true, lateMinutes: true, earlyOutMinutes: true, otMinutesCalculated: true, permissionOverrideMinutes: true,
  lomApprovalStatus: true, lomApprovedMinutes: true,
} as const;
/** Statuses a day can be late / early on. */
const LOM_STATUSES = new Set<BulkStatus>(['Present', 'HalfDay', 'OnDuty', 'Permission', 'MissingPunch', 'WFH']);

/**
 * Checks every item (and, unless dryRun, applies the changing ones).
 * `canLeave` = the caller may enter leave (workforce.leave.edit).
 */
export async function processAttendanceBulk(
  companyId: number,
  userId: number | null,
  items: BulkItemIn[],
  opts: { dryRun: boolean; canLeave: boolean; canLom?: boolean; selfEmployeeId?: number | null },
): Promise<{ results: BulkItemResult[]; summary: BulkSummary }> {
  const employees = await prisma.employee.findMany({
    where: { companyId, deletedAt: null },
    select: { id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true },
  });
  const byId = new Map(employees.map((e) => [e.id, e]));
  const byCode = new Map<string, (typeof employees)[number]>();
  for (const e of employees) {
    if (e.oldEmployeeCode) byCode.set(e.oldEmployeeCode.trim().toUpperCase(), e);
    byCode.set(e.employeeCode.trim().toUpperCase(), e);
  }
  const leaveMasters = await prisma.leaveMaster.findMany({
    // Company-scoped automatically where leave types are per company.
    where: { isActive: true, deletedAt: null },
    select: { id: true, code: true, name: true },
  });
  const leaveById = new Map(leaveMasters.map((l) => [l.id, l]));
  const leaveByKey = new Map<string, (typeof leaveMasters)[number]>();
  for (const l of leaveMasters) {
    leaveByKey.set(l.code.trim().toUpperCase(), l);
    leaveByKey.set(l.name.trim().toUpperCase(), l);
  }
  const shiftConfigs = new Map<number, Awaited<ReturnType<typeof resolveEmployeeShiftConfig>>>();
  const shiftMasters = items.some((it) => it.shift && String(it.shift).trim())
    ? await prisma.shiftMaster.findMany({
        where: { deletedAt: null },
        select: { id: true, code: true, name: true, startTime: true, endTime: true },
      })
    : [];
  const shiftByKey = new Map<string, (typeof shiftMasters)[number]>();
  for (const s of shiftMasters) {
    shiftByKey.set(s.name.trim().toUpperCase(), s);
    shiftByKey.set(s.code.trim().toUpperCase(), s);
  }

  // Every saved day the items touch, in one query.
  const findEmp = (it: BulkItemIn) => (it.employeeId ? byId.get(it.employeeId) : byCode.get(String(it.employeeCode ?? '').trim().toUpperCase()));
  const wantIds = new Set<number>();
  let minDate: Date | null = null;
  let maxDate: Date | null = null;
  for (const it of items) {
    const e = findEmp(it);
    const d = parseDate(it.date);
    if (!e || !d) continue;
    wantIds.add(e.id);
    if (!minDate || d < minDate) minDate = d;
    if (!maxDate || d > maxDate) maxDate = d;
  }
  const savedDays = minDate && maxDate
    ? await prisma.dailyAttendance.findMany({ where: { employeeId: { in: [...wantIds] }, date: { gte: minDate, lte: maxDate } }, select: DAY_SELECT })
    : [];
  const savedByKey = new Map(savedDays.map((d) => [`${d.employeeId}|${isoDay(d.date)}`, d]));

  // Only needed when a row types Permission or LOM.
  const anyPermLom = items.some((it) => parseMinutes(it.permission) !== null || parseMinutes(it.lom) !== null);
  const permissionOf = anyPermLom && minDate && maxDate
    ? await getApprovedPermissionMinutes([...wantIds], minDate, new Date(maxDate.getTime() + 86_400_000))
    : new Map<string, number>();
  const anyLom = items.some((it) => parseMinutes(it.lom) !== null);
  const lomConfig = anyLom ? await prisma.lomConfig.findUnique({ where: { companyId }, select: { graceMinutesExempt: true, dailyLomCap: true } }) : null;
  const lomShifts = new Map(
    anyLom
      ? (await prisma.shiftMaster.findMany({ select: { id: true, startTime: true, endTime: true, graceMinutes: true } })).map((s) => [s.id, s])
      : [],
  );
  const otAllowed = new Map<number, boolean>();
  const lomChain = new Map<number, boolean>();

  const prepared: (Prepared | BulkItemResult)[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const res: BulkItemResult = {
      row: it.row ?? i + 1,
      employeeId: null,
      employeeCode: String(it.employeeCode ?? '').trim(),
      name: '',
      date: String(it.date ?? '').trim(),
      fromStatus: null,
      status: String(it.status ?? '').trim(),
      inTime: it.inTime ? String(it.inTime).trim() : null,
      outTime: it.outTime ? String(it.outTime).trim() : null,
      leaveType: null,
      otMinutes: null,
      permissionMinutes: null,
      lomMinutes: null,
      result: 'error',
    };
    const fail = (message: string) => {
      res.message = message;
      prepared.push(res);
    };

    const emp = findEmp(it);
    if (!emp) { fail(it.employeeId ? 'Employee not found' : `Emp ID "${res.employeeCode}" not found`); continue; }
    res.employeeId = emp.id;
    res.employeeCode = empId(emp);
    res.name = `${emp.firstName} ${emp.lastName ?? ''}`.trim();

    const date = parseDate(it.date);
    if (!date) { fail(`Date "${res.date}" not understood — use DD-MM-YYYY`); continue; }
    res.date = isoDay(date);

    const key = `${emp.id}|${res.date}`;
    if (seen.has(key)) { fail('Same employee and date appear twice'); continue; }
    seen.add(key);

    const existing = savedByKey.get(key) ?? null;
    const typed = { ot: parseMinutes(it.ot), permission: parseMinutes(it.permission), lom: parseMinutes(it.lom) };
    const badColumn = Number.isNaN(typed.ot) ? 'OT' : Number.isNaN(typed.permission) ? 'Permission' : Number.isNaN(typed.lom) ? 'LOM' : null;
    if (badColumn) { fail(`${badColumn} must be whole minutes, like 90 for 1½ hours`); continue; }

    let status = normalizeStatus(it.status);
    const noStatus = res.status === '';
    if (noStatus) {
      if (!existing) {
        // Show what was typed beside the reason.
        res.otMinutes = typed.ot;
        res.permissionMinutes = typed.permission;
        res.lomMinutes = typed.lom;
        fail('No attendance saved on this day yet — give a status too');
        continue;
      }
      status = normalizeStatus(existing.status);
    }
    if (!status) { fail(`Status "${res.status}" not understood`); continue; }
    res.status = status;
    res.fromStatus = existing?.status ?? null;

    // What was really typed: a pre-filled figure left as it was is not.
    const savedPermission = excusedMinutesFor(permissionOf, emp.id, date);
    const ot = typed.ot !== null && typed.ot !== (existing?.otMinutesCalculated ?? 0) ? typed.ot : null;
    const permission = typed.permission !== null && typed.permission !== savedPermission ? typed.permission : null;
    let lom: number | null = null;
    if (typed.lom !== null) {
      const same: number[] = [];
      if (!existing) same.push(0);
      else {
        same.push(dayLomMinutes(existing, (existing.shiftMasterId && lomShifts.get(existing.shiftMasterId)) || null, lomConfig, savedPermission, permissionWindowsFor(permissionOf, emp.id, date)));
        if (!existing.shiftMasterId) {
          // Daily Attendance shows such a day by its roster shift.
          let cfg = shiftConfigs.get(emp.id);
          if (!cfg) { cfg = await resolveEmployeeShiftConfig(emp.id); shiftConfigs.set(emp.id, cfg); }
          const roster = (await resolveDailyShiftWithOverride(emp.id, date, cfg)).shiftMasterId;
          same.push(dayLomMinutes(existing, (roster && lomShifts.get(roster)) || null, lomConfig, savedPermission, permissionWindowsFor(permissionOf, emp.id, date)));
        }
      }
      const decided = existing && (typed.lom > 0
        ? existing.lomApprovalStatus === 'approved' && existing.lomApprovedMinutes === typed.lom
        : existing.lomApprovalStatus !== 'pending' && existing.lomApprovalStatus !== 'approved');
      if (!same.includes(typed.lom) || (it.decideLom && !decided)) lom = typed.lom;
    }
    res.otMinutes = ot;
    res.permissionMinutes = permission;
    res.lomMinutes = lom;
    const anyTyped = ot !== null || permission !== null || lom !== null;

    // The day keeps its status and punches: a muster cell that already matches,
    // a row without a status, or a Leave row left as it was.
    const keep =
      noStatus ||
      (existing?.status === status && (!!it.keepIfSame || (status === 'Leave' && !it.leaveMasterId && !it.leaveType)));
    if (keep && !anyTyped) {
      res.inTime = wallClock(existing?.inTime);
      res.outTime = wallClock(existing?.outTime);
      res.result = 'unchanged';
      prepared.push(res);
      continue;
    }
    if (keep && status === 'Leave') { fail('OT, Permission and LOM cannot be set on a leave day'); continue; }
    if (ot !== null && ot > 0) {
      if (!TIMED_STATUSES.has(status)) { fail('OT needs Present, Half day or On duty on that day'); continue; }
      if (!otAllowed.has(emp.id)) {
        otAllowed.set(emp.id, !!(await prisma.jobInfo.findFirst({ where: { employeeId: emp.id, effectiveTo: null }, select: { overtimeAllowed: true } }))?.overtimeAllowed);
      }
      if (!otAllowed.get(emp.id)) { fail('OT is not allowed for this employee (Job Profile › Overtime Allowed)'); continue; }
      if (ot < 15) res.note = `OT is in minutes: ${ot} = ${ot} minute${ot === 1 ? '' : 's'}`;
    }
    if (lom !== null) {
      if (!opts.canLom) { fail('You cannot set LOM (needs the OT / LOM approval permission)'); continue; }
      if (opts.selfEmployeeId === emp.id) { fail('You cannot decide your own LOM'); continue; }
      if (!lomChain.has(emp.id)) lomChain.set(emp.id, !!(await chainStart(companyId, 'LOM', emp.id)));
      if (lomChain.get(emp.id)) { fail('LOM has approvers (Approval Chain) — decide it in Approvals › LOM'); continue; }
      if (lom > 0 && !LOM_STATUSES.has(status)) { fail('LOM needs a day the employee worked'); continue; }
    }

    const shiftKey = keep ? '' : String(it.shift ?? '').trim().toUpperCase();
    const pickedShift = shiftKey ? shiftByKey.get(shiftKey) : undefined;
    if (shiftKey && !pickedShift) { fail(`Shift "${String(it.shift).trim()}" not found in the Shift master`); continue; }

    let inMins = keep ? parseTime(wallClock(existing?.inTime)) : parseTime(it.inTime);
    let outMins = keep ? parseTime(wallClock(existing?.outTime)) : parseTime(it.outTime);
    if (Number.isNaN(inMins) || Number.isNaN(outMins)) { fail('In / Out must look like 09:30'); continue; }

    /** The day's shift: start, end and half its length (minutes); null when it has no timing. */
    const shiftSpan = async (): Promise<{ start: number; end: number; half: number } | null> => {
      if (pickedShift) {
        const s = parseTime(pickedShift.startTime);
        const e = parseTime(pickedShift.endTime);
        if (s === null || e === null || Number.isNaN(s) || Number.isNaN(e)) return null;
        return { start: s, end: e, half: Math.round(((e - s + 24 * 60) % (24 * 60) || 24 * 60) / 2) };
      }
      let cfg = shiftConfigs.get(emp.id);
      if (!cfg) { cfg = await resolveEmployeeShiftConfig(emp.id); shiftConfigs.set(emp.id, cfg); }
      const shift = await resolveDailyShiftWithOverride(emp.id, date, cfg);
      if (shift.startMinutes === null || shift.endMinutes === null) return null;
      return { start: shift.startMinutes, end: shift.endMinutes, half: Math.round(shift.standardMinutes / 2) };
    };

    // Half leave + half present: which half is the leave.
    const halfSession = status === 'Leave' && it.halfDay && (it.halfSession === 'first' || it.halfSession === 'second') ? it.halfSession : null;
    let leaveCode: string | null = null;

    let leaveMasterId: number | null = null;
    if (keep) {
      // punches stay as saved
    } else if (status === 'Leave') {
      if (!opts.canLeave) { fail('You cannot enter leave (needs leave edit permission)'); continue; }
      const lm = it.leaveMasterId ? leaveById.get(it.leaveMasterId) : leaveByKey.get(String(it.leaveType ?? '').trim().toUpperCase());
      if (!lm) { fail(it.leaveType ? `Leave type "${it.leaveType}" not found` : 'Pick a leave type'); continue; }
      leaveMasterId = lm.id;
      res.leaveType = lm.name;
      if (halfSession) {
        // The worked half: typed times, else the day's own punches (unless they are a
        // full Present day — history keeps those), else that half of the shift.
        leaveCode = lm.code;
        if (inMins === null && outMins === null && existing?.inTime && existing?.outTime && existing.status !== 'Present') {
          inMins = parseTime(wallClock(existing.inTime));
          outMins = parseTime(wallClock(existing.outTime));
        } else if ((inMins === null || outMins === null) && it.useShiftTimes !== false) {
          const span = await shiftSpan();
          if (span) {
            const mid = (span.start + span.half) % (24 * 60);
            inMins ??= halfSession === 'first' ? mid : span.start;
            outMins ??= halfSession === 'first' ? span.end : mid;
          }
        }
        const leaveHalf = halfSession === 'first' ? '1st' : '2nd';
        res.note = `${lm.code} ${leaveHalf} half · Present ${halfSession === 'first' ? '2nd' : '1st'} half`;
      } else {
        inMins = null;
        outMins = null;
      }
    } else if (!TIMED_STATUSES.has(status)) {
      // Absent, Weekly off, Holiday, LOP... carry no punches.
      if (status !== 'MissingPunch' && status !== 'Permission') { inMins = null; outMins = null; }
    } else if ((inMins === null || outMins === null) && it.useShiftTimes !== false && pickedShift) {
      const start = parseTime(pickedShift.startTime);
      const end = parseTime(pickedShift.endTime);
      if (typeof start === 'number' && typeof end === 'number' && !Number.isNaN(start) && !Number.isNaN(end)) {
        const length = (end - start + 24 * 60) % (24 * 60) || 24 * 60;
        inMins ??= start;
        outMins ??= status === 'HalfDay' ? (start + Math.round(length / 2)) % (24 * 60) : end;
      }
    } else if ((inMins === null || outMins === null) && it.useShiftTimes !== false) {
      let cfg = shiftConfigs.get(emp.id);
      if (!cfg) { cfg = await resolveEmployeeShiftConfig(emp.id); shiftConfigs.set(emp.id, cfg); }
      const shift = await resolveDailyShiftWithOverride(emp.id, date, cfg);
      if (shift.startMinutes !== null && shift.endMinutes !== null) {
        const start = shift.startMinutes;
        const end = status === 'HalfDay' ? (start + Math.round(shift.standardMinutes / 2)) % (24 * 60) : shift.endMinutes;
        inMins ??= start;
        outMins ??= end;
      }
    }
    res.inTime = inMins === null ? null : hhmm(inMins);
    res.outTime = outMins === null ? null : hhmm(outMins);

    const remarks = it.remarks === undefined ? (existing?.remarks ?? null) : (it.remarks?.trim() || null);
    // WFH is a Present day with an approved WFH request over it.
    const hasWfh = status === 'WFH'
      ? !!(await prisma.wfhRequest.findFirst({
          where: { employeeId: emp.id, status: 'approved', fromDate: { lte: date }, toDate: { gte: date } },
          select: { id: true },
        }))
      : false;
    const same =
      existing &&
      !anyTyped &&
      (status === 'WFH' ? existing.status === 'Present' && hasWfh : existing.status === status) &&
      wallClock(existing.inTime) === res.inTime &&
      wallClock(existing.outTime) === res.outTime &&
      (existing.remarks ?? null) === remarks &&
      (!pickedShift || pickedShift.id === existing.shiftMasterId) &&
      status !== 'Leave';
    if (same) {
      res.result = 'unchanged';
      prepared.push(res);
      continue;
    }

    const lock = await getAttendanceLock(emp.id, date);
    if (lock) { fail(lock.message); continue; }

    const linked = await findLinkedLeaveDates(emp.id, [date], { allowHalf: true });
    if (linked.length > 0) {
      fail(`Approved leave on this day (application #${linked[0].leaveApplicationId}) — cancel that leave first`);
      continue;
    }

    if (status === 'Leave') {
      const halfDay = !!it.halfDay;
      // Half leave + half present rewrites a Present day as the worked half first.
      const checked = await validateLeaveSubmission({ companyId, employeeId: emp.id, leaveMasterId: leaveMasterId!, fromDate: date, toDate: date, isHalfDay: halfDay, ignoreWorkedDay: !!halfSession });
      if (!checked.ok) { fail(checked.error); continue; }
    }

    // An unchanged punch keeps its exact saved time; unchanged punches keep the day's minutes.
    const overnight = inMins !== null && outMins !== null && outMins <= inMins;
    const inTime = inMins === null ? null : existing?.inTime && wallClock(existing.inTime) === res.inTime ? existing.inTime : toStored(date, inMins);
    const outTime = outMins === null ? null : existing?.outTime && wallClock(existing.outTime) === res.outTime ? existing.outTime : toStored(date, outMins, overnight);
    const samePunches = !!existing && existing.inTime?.getTime() === inTime?.getTime() && existing.outTime?.getTime() === outTime?.getTime();
    const metrics = existing && samePunches && (inTime || outTime)
      ? { workingMinutes: existing.workingMinutes, lateMinutes: existing.lateMinutes, earlyOutMinutes: existing.earlyOutMinutes, otMinutesCalculated: existing.otMinutesCalculated }
      : NO_METRICS;

    res.result = 'change';
    prepared.push({
      res,
      employeeId: emp.id,
      date,
      status,
      inMins,
      outMins,
      remarks,
      leaveMasterId,
      halfDay: !!it.halfDay,
      halfSession,
      leaveCode,
      hasWfh,
      shiftMasterId: pickedShift?.id ?? null,
      existingStatus: existing?.status ?? null,
      existingHasPunch: !!(existing?.inTime || existing?.outTime),
      inTime,
      outTime,
      metrics,
      ot,
      permission,
      lom,
    });
  }

  // Payroll takes only approved LOM once one of the month's days is approved.
  const lomRows = prepared.filter((p): p is Prepared => 'res' in p && p.lom !== null && p.lom > 0);
  if (lomRows.length) {
    const months = new Set(lomRows.map((p) => p.res.date.slice(0, 7)));
    const decided = new Set(prepared.filter((p): p is Prepared => 'res' in p && p.lom !== null).map((p) => `${p.employeeId}|${p.res.date}`));
    const first = [...months].sort()[0];
    const last = [...months].sort().at(-1)!;
    const pending = await prisma.dailyAttendance.findMany({
      where: {
        employeeId: { in: [...new Set(lomRows.map((p) => p.employeeId))] },
        lomApprovalStatus: 'pending',
        date: { gte: new Date(`${first}-01T00:00:00.000Z`), lt: new Date(Date.UTC(Number(last.slice(0, 4)), Number(last.slice(5, 7)), 1)) },
      },
      select: { employeeId: true, date: true },
    });
    for (const p of lomRows) {
      const others = pending.filter((d) => d.employeeId === p.employeeId && isoDay(d.date).slice(0, 7) === p.res.date.slice(0, 7) && !decided.has(`${d.employeeId}|${isoDay(d.date)}`)).length;
      if (others) p.res.note = `${others} other day${others === 1 ? '' : 's'} of this month still ha${others === 1 ? 's' : 've'} LOM waiting: payroll will deduct only approved LOM, so fill those too or approve them`;
    }
  }

  if (!opts.dryRun) {
    const touched = new Set<string>();
    for (const p of prepared) {
      if (!('res' in p) || p.res.result !== 'change') continue;
      try {
        if (p.status === 'Leave') {
          if (p.halfSession) {
            // Half leave + half present: the day becomes the worked half first
            // (its punches; nothing late / early / OT — the other half is leave).
            const worked = p.inMins !== null && p.outMins !== null ? (p.outMins - p.inMins + 24 * 60) % (24 * 60) : 0;
            await saveAttendanceDay(companyId, userId, {
              employeeId: p.employeeId, date: p.date, status: 'HalfDay', inTime: p.inTime, outTime: p.outTime,
              workingMinutes: worked, lateMinutes: 0, earlyOutMinutes: 0, otMinutesCalculated: 0, manualMetrics: true,
              remarks: p.remarks,
              ...(p.shiftMasterId ? { shiftMasterId: p.shiftMasterId } : {}),
            }, { refreshSummary: false });
          } else if (p.existingStatus === 'Present' || p.existingHasPunch) {
            // Approving leave skips a day that still reads Present — clear it first.
            await saveAttendanceDay(companyId, userId, {
              employeeId: p.employeeId, date: p.date, status: 'Absent', inTime: null, outTime: null,
              workingMinutes: 0, lateMinutes: 0, earlyOutMinutes: 0, otMinutesCalculated: 0, remarks: p.remarks,
            }, { refreshSummary: false });
          }
          const checked = await validateLeaveSubmission({ companyId, employeeId: p.employeeId, leaveMasterId: p.leaveMasterId!, fromDate: p.date, toDate: p.date, isHalfDay: p.halfDay });
          if (!checked.ok) throw new Error(checked.error);
          const created = await createApprovedLeave({
            companyId, userId, employeeId: p.employeeId, leaveMasterId: p.leaveMasterId!,
            fromDate: checked.fromDate, toDate: checked.toDate, isHalfDay: p.halfDay,
            reason: p.remarks ?? 'Marked from attendance', plan: checked.plan,
            leaveMaster: { code: checked.leaveMaster.code, isPaid: checked.leaveMaster.isPaid, countSandwichedNonWorking: (await prisma.leaveMaster.findUniqueOrThrow({ where: { id: p.leaveMasterId! }, select: { countSandwichedNonWorking: true } })).countSandwichedNonWorking },
          });
          if (!created.ok) throw new Error(created.error);
          if (p.halfSession) {
            // Which half was leave lives in the remarks (there is no column for it).
            const first = p.halfSession === 'first';
            const note = `${p.leaveCode} ${first ? '1st' : '2nd'} half · Present ${first ? '2nd' : '1st'} half`;
            await prisma.dailyAttendance.update({
              where: { employeeId_date: { employeeId: p.employeeId, date: p.date } },
              data: { remarks: (p.remarks ? `${note} — ${p.remarks}` : note).slice(0, 500), lateMinutes: 0, earlyOutMinutes: 0, otMinutesCalculated: 0 },
            });
          }
        } else {
          await saveAttendanceDay(companyId, userId, {
            employeeId: p.employeeId,
            date: p.date,
            // WFH is stored as Present; the approved WFH request below makes the grid show WFH.
            status: p.status === 'WFH' ? 'Present' : p.status,
            inTime: p.inTime,
            outTime: p.outTime,
            ...p.metrics,
            remarks: p.remarks,
            ...(p.shiftMasterId ? { shiftMasterId: p.shiftMasterId } : {}),
            ...(p.permission !== null ? { permissionOverrideMinutes: p.permission } : {}),
          }, { refreshSummary: false, ...(p.ot !== null ? { manualOtMinutes: p.ot } : {}) });
          if (p.status === 'WFH' && !p.hasWfh) {
            // Same record approving a WFH request leaves behind.
            await prisma.wfhRequest.create({
              data: {
                employeeId: p.employeeId,
                fromDate: p.date,
                toDate: p.date,
                reason: (p.remarks ?? 'Marked from attendance').slice(0, 500),
                remarks: 'Marked by HR in attendance',
                status: 'approved',
                approvedByUserId: userId,
                approvedAt: new Date(),
              },
            });
          }
          if (p.lom !== null) {
            // An LOM the Admin revoked is final — the upload leaves it alone.
            // (OR with null: `not` alone would also skip days with no LOM status.)
            await prisma.dailyAttendance.updateMany({
              where: {
                employeeId: p.employeeId,
                date: p.date,
                OR: [{ lomApprovalStatus: null }, { lomApprovalStatus: { not: 'revoked' } }],
              },
              data: {
                lomApprovalStatus: p.lom > 0 ? 'approved' : 'rejected',
                lomApprovedMinutes: p.lom > 0 ? p.lom : null,
                lomRejectionReason: p.lom > 0 ? null : 'Set to 0 in the bulk upload',
                lomApprovalStage: null,
                lomActionByUserId: userId,
                lomActionAt: new Date(),
              },
            });
          }
        }
        p.res.result = 'saved';
        touched.add(`${p.employeeId}|${p.date.getUTCFullYear()}|${p.date.getUTCMonth() + 1}`);
      } catch (e) {
        p.res.result = 'error';
        p.res.message = e instanceof Error ? e.message : 'Could not save';
      }
    }
    for (const t of touched) {
      const [emp, y, m] = t.split('|').map(Number);
      await refreshSummariesForCalendarMonth(emp, y, m);
    }
  }

  const results = prepared.map((p) => ('res' in p ? p.res : p));
  const summary: BulkSummary = { total: results.length, unchanged: 0, change: 0, saved: 0, errors: 0 };
  for (const r of results) {
    if (r.result === 'unchanged') summary.unchanged++;
    else if (r.result === 'change') summary.change++;
    else if (r.result === 'saved') summary.saved++;
    else summary.errors++;
  }
  return { results, summary };
}
