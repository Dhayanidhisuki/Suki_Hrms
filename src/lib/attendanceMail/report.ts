/**
 * Attendance figures for the automatic attendance mails (daily employee mail,
 * HR / admin summary, weekly report). One batched loader for a date range —
 * a single day, a week or the month so far — so every mail counts a day the
 * same way.
 *
 * A day's category:
 *   - LEAVE     — an approved leave (applied in Self Service, or keyed by HR)
 *                 covers the date and there is no punch (a half-day leave with
 *                 punches reads as present, with the leave noted);
 *   - PRESENT   — both punches; or only the in-punch on today's date (still
 *                 at work); or an on-duty / WFH day;
 *   - MISPUNCH  — only one punch on a past day (or an out with no in today);
 *   - ABSENT    — no punch, no approved leave, on a working day;
 *   - WEEKLY_OFF / HOLIDAY — no punch on the employee's weekly off or a
 *                 declared holiday;
 *   - NOT_STARTED — today, no punch yet, and the shift hasn't begun (a
 *                 second-shift employee is not "absent" in a 10:30 mail).
 *
 * OT payable and LOM follow the Daily Attendance screen exactly: an approved
 * figure wins, otherwise computeOtPayableMinutes / computeLomMinutes on the
 * day (shift grace, permission excuse, daily cap, OT plan threshold & slab).
 */

import { prisma } from '@/lib/prisma';
import { computeLomMinutes, computeOtPayableMinutes, parseShiftTime } from '@/lib/attendanceCalc';
import { loadLateAfterGrace } from '@/lib/lateGrace';
import { getApprovedPermissionMinutes, excusedMinutesFor, permissionWindowsFor } from '@/lib/permissionExcuse';
import { buildHolidayLookup, buildWeeklyOffResolver } from '@/lib/weeklyOff';
import { istWallClock, utcMidnight } from '@/lib/attendancePunch';
import { empId } from '@/lib/employeeId';

export type DayCategory = 'PRESENT' | 'ABSENT' | 'LEAVE' | 'MISPUNCH' | 'WEEKLY_OFF' | 'HOLIDAY' | 'NOT_STARTED' | 'FUTURE';

export interface EmpInfo {
  id: number;
  code: string;
  name: string;
  department: string | null;
  designation: string | null;
  managerId: number | null;
  managerName: string | null;
  /** Employee.officeEmail — the only address attendance mails use. */
  email: string | null;
}

export interface DayCell {
  date: string; // YYYY-MM-DD
  category: DayCategory;
  /** What the mail prints in the status column, e.g. "Present", "Casual Leave", "Weekly off". */
  label: string;
  inTime: string | null; // HH:mm (IST)
  outTime: string | null;
  workedMinutes: number;
  /** Late-in after the shift grace. */
  lateMinutes: number;
  earlyOutMinutes: number;
  otPayableMinutes: number;
  lomMinutes: number;
  otStatus: string | null;
  lomStatus: string | null;
  leaveType: string | null;
  shift: string | null; // "General · 09:00–18:00"
}

export interface RangeReport {
  from: string;
  to: string;
  dates: string[];
  today: string;
  employees: EmpInfo[];
  cells: Map<number, DayCell[]>;
}

const DAY_MS = 24 * 60 * 60 * 1000;
export const isoDate = (d: Date) => d.toISOString().slice(0, 10);
/** Stored punch times are IST wall-clock values — their UTC digits are the Indian time. */
const hhmm = (d: Date | null) => (d ? d.toISOString().slice(11, 16) : null);
const toMin = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};

/** Today's date in India as a UTC-midnight Date (matches the @db.Date columns). */
export function istToday(): Date {
  return utcMidnight(istWallClock());
}

export function addDays(d: Date, n: number): Date {
  return new Date(d.getTime() + n * DAY_MS);
}

/** Pure classification of one employee-day — exported for unit tests. */
export function classifyDay(x: {
  hasIn: boolean;
  hasOut: boolean;
  rowStatus: string | null;
  leave: { name: string; isHalfDay: boolean } | null;
  isHoliday: boolean;
  isWeeklyOff: boolean;
  isToday: boolean;
  isFuture: boolean;
  shiftNotStarted: boolean;
}): { category: DayCategory; label: string } {
  if (x.isFuture) return { category: 'FUTURE', label: '' };
  const punched = x.hasIn || x.hasOut;
  if (x.leave && !x.leave.isHalfDay) return { category: 'LEAVE', label: x.leave.name };
  if (x.hasIn && x.hasOut) return { category: 'PRESENT', label: x.leave ? `Present · half-day ${x.leave.name}` : 'Present' };
  if (punched) {
    if (x.isToday && x.hasIn) return { category: 'PRESENT', label: 'Present · not punched out yet' };
    return { category: 'MISPUNCH', label: x.hasIn ? 'Mispunch · out missing' : 'Mispunch · in missing' };
  }
  if (x.leave) return { category: 'LEAVE', label: `${x.leave.name} (half day)` };
  const s = (x.rowStatus ?? '').toLowerCase();
  if (s === 'leave') return { category: 'LEAVE', label: 'Leave' };
  if (s === 'onduty' || s === 'wfh') return { category: 'PRESENT', label: s === 'wfh' ? 'Work from home' : 'On duty' };
  if (x.isHoliday || s === 'holiday') return { category: 'HOLIDAY', label: 'Holiday' };
  if (x.isWeeklyOff || s === 'weeklyoff') return { category: 'WEEKLY_OFF', label: 'Weekly off' };
  if (x.isToday && x.shiftNotStarted) return { category: 'NOT_STARTED', label: 'Shift not started' };
  return { category: 'ABSENT', label: 'Absent' };
}

type ShiftLite = { name: string; startTime: string; endTime: string; graceMinutes: number };

/** Every active employee's attendance for each date from..to (UTC-midnight dates, inclusive). */
export async function buildAttendanceRange(
  companyId: number,
  from: Date,
  to: Date,
  opts: { employeeIds?: number[] } = {},
): Promise<RangeReport> {
  const today = istToday();
  const nowMin = toMin(istWallClock().toISOString().slice(11, 16));

  const employees = await prisma.employee.findMany({
    where: {
      companyId,
      deletedAt: null,
      isActive: true,
      ...(opts.employeeIds ? { id: { in: opts.employeeIds } } : {}),
    },
    select: {
      id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true, officeEmail: true, reportingManagerId: true,
      jobInfos: {
        where: { effectiveTo: null },
        select: {
          overtimeAllowed: true,
          department: { select: { name: true } },
          designation: { select: { name: true } },
          shiftMaster: { select: { name: true, startTime: true, endTime: true, graceMinutes: true } },
        },
        take: 1,
      },
    },
    orderBy: { employeeCode: 'asc' },
  });
  const ids = employees.map((e) => e.id);

  const managerIds = [...new Set(employees.map((e) => e.reportingManagerId).filter((x): x is number => !!x))];
  const toExclusive = addDays(to, 1);

  const [managers, rows, leaves, holidays, weeklyOff, permission, otPlan, lomConfig] = await Promise.all([
    managerIds.length
      ? prisma.employee.findMany({ where: { id: { in: managerIds } }, select: { id: true, firstName: true, lastName: true } })
      : Promise.resolve([]),
    ids.length
      ? prisma.dailyAttendance.findMany({
          where: { employeeId: { in: ids }, date: { gte: from, lte: to } },
          include: { shiftMaster: { select: { name: true, startTime: true, endTime: true, graceMinutes: true } } },
        })
      : Promise.resolve([]),
    ids.length
      ? prisma.leaveApplication.findMany({
          where: { employeeId: { in: ids }, status: 'approved', fromDate: { lte: to }, toDate: { gte: from } },
          select: { employeeId: true, fromDate: true, toDate: true, isHalfDay: true, leaveMaster: { select: { name: true } } },
        })
      : Promise.resolve([]),
    buildHolidayLookup(companyId, from, to),
    buildWeeklyOffResolver(companyId, ids),
    ids.length ? getApprovedPermissionMinutes(ids, from, toExclusive) : Promise.resolve(new Map<string, number>()),
    prisma.oTPlan.findFirst({ where: { isActive: true, deletedAt: null } }),
    prisma.lomConfig.findUnique({ where: { companyId } }),
  ]);

  const managerName = new Map(managers.map((m) => [m.id, `${m.firstName} ${m.lastName}`.trim()]));
  const rowByKey = new Map(rows.map((r) => [`${r.employeeId}|${isoDate(r.date)}`, r]));
  // Late-in as the screens show it: raw − shift grace − approved permission inside the late window.
  const lateShown = await loadLateAfterGrace(companyId, rows);
  const leavesByEmp = new Map<number, typeof leaves>();
  for (const l of leaves) {
    const list = leavesByEmp.get(l.employeeId) ?? [];
    list.push(l);
    leavesByEmp.set(l.employeeId, list);
  }
  const plan = otPlan
    ? { applicableAfterMinutes: otPlan.applicableAfterMinutes, maxOtHoursPerDay: otPlan.maxOtHoursPerDay, roundingSlabMinutes: otPlan.roundingSlabMinutes }
    : null;
  const lomLite = lomConfig ? { graceMinutesExempt: lomConfig.graceMinutesExempt, dailyLomCap: lomConfig.dailyLomCap } : null;

  const dates: Date[] = [];
  for (let d = from; d.getTime() <= to.getTime(); d = addDays(d, 1)) dates.push(d);

  const infos: EmpInfo[] = [];
  const cells = new Map<number, DayCell[]>();

  for (const e of employees) {
    const job = e.jobInfos[0];
    infos.push({
      id: e.id,
      // The Emp ID people know (biometric code, e.g. E120), as the Employees list shows it — not the Reference ID (EMP078).
      code: empId(e),
      name: `${e.firstName} ${e.lastName}`.trim(),
      department: job?.department?.name ?? null,
      designation: job?.designation?.name ?? null,
      managerId: e.reportingManagerId,
      managerName: e.reportingManagerId ? managerName.get(e.reportingManagerId) ?? null : null,
      // Official (office) email only — the address on the employee's job profile.
      // No office email → no personal mail; the run counts them under "No email".
      email: (e.officeEmail ?? '').trim() || null,
    });

    const list: DayCell[] = [];
    for (const date of dates) {
      const iso = isoDate(date);
      const r = rowByKey.get(`${e.id}|${iso}`);
      const shift: ShiftLite | null = r?.shiftMaster ?? job?.shiftMaster ?? null;
      const leave = (leavesByEmp.get(e.id) ?? []).find((l) => l.fromDate <= date && l.toDate >= date);
      const isToday = date.getTime() === today.getTime();
      const { category, label } = classifyDay({
        hasIn: !!r?.inTime,
        hasOut: !!r?.outTime,
        rowStatus: r?.status ?? null,
        leave: leave ? { name: leave.leaveMaster?.name ?? 'Leave', isHalfDay: leave.isHalfDay } : null,
        isHoliday: holidays.has(iso),
        isWeeklyOff: weeklyOff.isWeeklyOff(e.id, date),
        isToday,
        isFuture: date.getTime() > today.getTime(),
        shiftNotStarted: !!shift && toMin(shift.startTime) > nowMin,
      });

      let lom = 0;
      let ot = 0;
      if (r) {
        const sh = shift ? { startTime: shift.startTime, endTime: shift.endTime, graceMinutes: shift.graceMinutes } : null;
        if (r.lomApprovalStatus === 'approved') lom = r.lomApprovedMinutes ?? 0;
        else if (r.lomApprovalStatus !== 'rejected' && r.lomApprovalStatus !== 'revoked') {
          const excused = r.permissionOverrideMinutes ?? excusedMinutesFor(permission, e.id, iso);
          lom = computeLomMinutes(r.lateMinutes, r.earlyOutMinutes, sh, lomLite, excused, r.workingMinutes, permissionWindowsFor(permission, e.id, iso));
        }
        if (job?.overtimeAllowed) {
          if (r.otApprovalStatus === 'approved' && r.otMinutesApproved != null) ot = r.otMinutesApproved;
          else if (r.otApprovalStatus !== 'rejected' && r.otApprovalStatus !== 'revoked') {
            ot = computeOtPayableMinutes(r.otMinutesCalculated, plan, sh ? parseShiftTime(sh.endTime) : undefined);
          }
        }
      }

      list.push({
        date: iso,
        category,
        label,
        inTime: hhmm(r?.inTime ?? null),
        outTime: hhmm(r?.outTime ?? null),
        workedMinutes: r?.workingMinutes ?? 0,
        lateMinutes: r ? lateShown(r) : 0,
        earlyOutMinutes: r?.earlyOutMinutes ?? 0,
        otPayableMinutes: ot,
        lomMinutes: lom,
        otStatus: r?.otApprovalStatus ?? null,
        lomStatus: r?.lomApprovalStatus ?? null,
        leaveType: leave?.leaveMaster?.name ?? null,
        shift: shift ? `${shift.name} · ${shift.startTime}–${shift.endTime}` : null,
      });
    }
    cells.set(e.id, list);
  }

  return { from: isoDate(from), to: isoDate(to), dates: dates.map(isoDate), today: isoDate(today), employees: infos, cells };
}

export interface Totals {
  present: number;
  absent: number;
  leave: number;
  mispunch: number;
  weeklyOff: number;
  holiday: number;
  notStarted: number;
  workedMinutes: number;
  otPayableMinutes: number;
  lomMinutes: number;
}

export function totalsOf(days: DayCell[]): Totals {
  const t: Totals = { present: 0, absent: 0, leave: 0, mispunch: 0, weeklyOff: 0, holiday: 0, notStarted: 0, workedMinutes: 0, otPayableMinutes: 0, lomMinutes: 0 };
  for (const d of days) {
    if (d.category === 'PRESENT') t.present++;
    else if (d.category === 'ABSENT') t.absent++;
    else if (d.category === 'LEAVE') t.leave++;
    else if (d.category === 'MISPUNCH') t.mispunch++;
    else if (d.category === 'WEEKLY_OFF') t.weeklyOff++;
    else if (d.category === 'HOLIDAY') t.holiday++;
    else if (d.category === 'NOT_STARTED') t.notStarted++;
    t.workedMinutes += d.workedMinutes;
    t.otPayableMinutes += d.otPayableMinutes;
    t.lomMinutes += d.lomMinutes;
  }
  return t;
}

/** "2h 05m", "47m", "0m". */
export function fmtMinutes(m: number): string {
  const v = Math.max(0, Math.round(m));
  const h = Math.floor(v / 60);
  const mm = v % 60;
  return h ? `${h}h ${String(mm).padStart(2, '0')}m` : `${mm}m`;
}

/** "11 Nov 2026" from "2026-11-11". */
export function fmtDate(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/** "Wed 11" from "2026-11-11". */
export function fmtDay(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  return `${d.toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'UTC' })} ${d.getUTCDate()}`;
}
