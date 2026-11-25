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
 */

import { prisma } from '@/lib/prisma';
import { empId } from '@/lib/employeeId';
import { getAttendanceLock } from '@/lib/attendanceFreeze';
import { findLinkedLeaveDates } from '@/lib/leave/leaveDays';
import { validateLeaveSubmission } from '@/lib/leave/submission';
import { createApprovedLeave } from '@/lib/leave/hrLeave';
import { refreshSummariesForCalendarMonth, resolveEmployeeShiftConfig, resolveDailyShiftWithOverride } from '@/lib/biometricConversion';
import { saveAttendanceDay } from '@/lib/attendanceSaveDay';

export const BULK_STATUSES = [
  'Present', 'Absent', 'HalfDay', 'WeeklyOff', 'Holiday', 'Leave', 'Permission', 'OnDuty', 'MissingPunch', 'LOP',
] as const;
export type BulkStatus = (typeof BULK_STATUSES)[number];

/** Statuses whose day carries punch times — filled from the shift when not given. */
export const TIMED_STATUSES = new Set<BulkStatus>(['Present', 'HalfDay', 'OnDuty']);

const STATUS_ALIASES: Record<string, BulkStatus> = {
  present: 'Present', p: 'Present',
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
  status: string;
  inTime?: string | null;
  outTime?: string | null;
  remarks?: string | null;
  /** Leave type id, or its code / name (upload). Required for status Leave. */
  leaveMasterId?: number | null;
  leaveType?: string | null;
  halfDay?: boolean;
  /** Fill missing In / Out from the shift for Present / Half day / On duty. Default true. */
  useShiftTimes?: boolean;
  /** Shift master code or name for this day (blank = the employee's own shift). */
  shift?: string | null;
  /** Muster cell: leave the day untouched when its saved status already matches. */
  keepIfSame?: boolean;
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
  shiftMasterId: number | null;
  existingStatus: string | null;
  existingHasPunch: boolean;
}

/**
 * Checks every item (and, unless dryRun, applies the changing ones).
 * `canLeave` = the caller may enter leave (workforce.leave.edit).
 */
export async function processAttendanceBulk(
  companyId: number,
  userId: number | null,
  items: BulkItemIn[],
  opts: { dryRun: boolean; canLeave: boolean },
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
      result: 'error',
    };
    const fail = (message: string) => {
      res.message = message;
      prepared.push(res);
    };

    const emp = it.employeeId ? byId.get(it.employeeId) : byCode.get(res.employeeCode.toUpperCase());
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

    const status = normalizeStatus(it.status);
    if (!status) { fail(`Status "${res.status}" not understood`); continue; }
    res.status = status;

    if (it.keepIfSame) {
      const saved = await prisma.dailyAttendance.findUnique({
        where: { employeeId_date: { employeeId: emp.id, date } },
        select: { status: true, inTime: true, outTime: true },
      });
      if (saved && saved.status === status) {
        res.fromStatus = saved.status;
        res.inTime = wallClock(saved.inTime);
        res.outTime = wallClock(saved.outTime);
        res.result = 'unchanged';
        prepared.push(res);
        continue;
      }
    }

    const shiftKey = String(it.shift ?? '').trim().toUpperCase();
    const pickedShift = shiftKey ? shiftByKey.get(shiftKey) : undefined;
    if (shiftKey && !pickedShift) { fail(`Shift "${String(it.shift).trim()}" not found in the Shift master`); continue; }

    let inMins = parseTime(it.inTime);
    let outMins = parseTime(it.outTime);
    if (Number.isNaN(inMins) || Number.isNaN(outMins)) { fail('In / Out must look like 09:30'); continue; }

    let leaveMasterId: number | null = null;
    if (status === 'Leave') {
      if (!opts.canLeave) { fail('You cannot enter leave (needs leave edit permission)'); continue; }
      const lm = it.leaveMasterId ? leaveById.get(it.leaveMasterId) : leaveByKey.get(String(it.leaveType ?? '').trim().toUpperCase());
      if (!lm) { fail(it.leaveType ? `Leave type "${it.leaveType}" not found` : 'Pick a leave type'); continue; }
      leaveMasterId = lm.id;
      res.leaveType = lm.name;
      inMins = null;
      outMins = null;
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

    const lock = await getAttendanceLock(emp.id, date);
    if (lock) { fail(lock.message); continue; }

    const existing = await prisma.dailyAttendance.findUnique({
      where: { employeeId_date: { employeeId: emp.id, date } },
      select: { status: true, inTime: true, outTime: true, remarks: true, leaveApplicationId: true, shiftMasterId: true },
    });
    res.fromStatus = existing?.status ?? null;

    const linked = await findLinkedLeaveDates(emp.id, [date], { allowHalf: true });
    if (linked.length > 0) {
      fail(`Approved leave on this day (application #${linked[0].leaveApplicationId}) — cancel that leave first`);
      continue;
    }

    const remarks = it.remarks === undefined ? (existing?.remarks ?? null) : (it.remarks?.trim() || null);
    const same =
      existing &&
      existing.status === status &&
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

    if (status === 'Leave') {
      const halfDay = !!it.halfDay;
      const checked = await validateLeaveSubmission({ companyId, employeeId: emp.id, leaveMasterId: leaveMasterId!, fromDate: date, toDate: date, isHalfDay: halfDay });
      if (!checked.ok) { fail(checked.error); continue; }
    }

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
      shiftMasterId: pickedShift?.id ?? null,
      existingStatus: existing?.status ?? null,
      existingHasPunch: !!(existing?.inTime || existing?.outTime),
    });
  }

  if (!opts.dryRun) {
    const touched = new Set<string>();
    for (const p of prepared) {
      if (!('res' in p) || p.res.result !== 'change') continue;
      try {
        if (p.status === 'Leave') {
          // Approving leave skips a day that still reads Present — clear it first.
          if (p.existingStatus === 'Present' || p.existingHasPunch) {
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
        } else {
          const overnight = p.inMins !== null && p.outMins !== null && p.outMins <= p.inMins;
          await saveAttendanceDay(companyId, userId, {
            employeeId: p.employeeId,
            date: p.date,
            status: p.status,
            inTime: p.inMins === null ? null : toStored(p.date, p.inMins),
            outTime: p.outMins === null ? null : toStored(p.date, p.outMins, overnight),
            workingMinutes: 0,
            lateMinutes: 0,
            earlyOutMinutes: 0,
            otMinutesCalculated: 0,
            remarks: p.remarks,
            ...(p.shiftMasterId ? { shiftMasterId: p.shiftMasterId } : {}),
          }, { refreshSummary: false });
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
