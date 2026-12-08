/**
 * Appraisal evidence — the Attendance & Conduct score part (2026-12-08).
 *
 * Facts for an employee over the appraisal period, from Time Office
 * (DailyAttendance) and the discipline register (DisciplineIncident), and a
 * score that starts at 100 and loses points by the cycle's rule
 * (PerformanceCycle.attendanceRuleJson, defaults below). Floor 0.
 *
 *   late days     day with late-in after shift grace and approved permission
 *                 (same figure the attendance screens show — lateGrace.ts)
 *   early days    day with an early-out on a worked day
 *   absent days   Absent = 1, HalfDay = 0.5, LOP = 1. Approved leave, OD,
 *                 permission, weekly off and holidays are never counted.
 *   hours %       worked minutes ÷ (shift length − break) over full worked days
 *   incidents     DisciplineIncident in the period, WITHDRAWN never counts
 *
 * Free allowances are per month of the period (1 a month = 3 a quarter).
 * The pure functions (attendanceConductScore, parseAttendanceRule) are tested
 * in tests/unit/performance-attendance-conduct.test.ts.
 */

import { prisma } from '@/lib/prisma';
import { loadLateAfterGrace } from '@/lib/lateGrace';
import { shiftLengthMinutes } from '@/lib/attendanceCalc';

export type Severity = 'MINOR' | 'MAJOR' | 'SEVERE';
export const SEVERITIES: Severity[] = ['MINOR', 'MAJOR', 'SEVERE'];

export interface AttendanceRule {
  lateFreePerMonth: number;
  latePoints: number;
  earlyFreePerMonth: number;
  earlyPoints: number;
  absentPoints: number;
  hoursTargetPct: number;
  hoursPointsPerPct: number;
  discipline: Record<Severity, number>;
}

export const DEFAULT_ATTENDANCE_RULE: AttendanceRule = {
  lateFreePerMonth: 1,
  latePoints: 2,
  earlyFreePerMonth: 1,
  earlyPoints: 2,
  absentPoints: 5,
  hoursTargetPct: 95,
  hoursPointsPerPct: 1,
  discipline: { MINOR: 5, MAJOR: 15, SEVERE: 30 },
};

const num = (v: unknown, fallback: number, max = 1000) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n <= max ? n : fallback;
};

/** The cycle's rule, with any missing or bad value taken from the defaults. */
export function parseAttendanceRule(json: string | null | undefined | object): AttendanceRule {
  let raw: Record<string, unknown> = {};
  if (json && typeof json === 'object') raw = json as Record<string, unknown>;
  else if (typeof json === 'string' && json.trim()) {
    try { raw = JSON.parse(json) as Record<string, unknown>; } catch { raw = {}; }
  }
  const d = DEFAULT_ATTENDANCE_RULE;
  const disc = (raw.discipline && typeof raw.discipline === 'object' ? raw.discipline : {}) as Record<string, unknown>;
  return {
    lateFreePerMonth: num(raw.lateFreePerMonth, d.lateFreePerMonth, 31),
    latePoints: num(raw.latePoints, d.latePoints, 100),
    earlyFreePerMonth: num(raw.earlyFreePerMonth, d.earlyFreePerMonth, 31),
    earlyPoints: num(raw.earlyPoints, d.earlyPoints, 100),
    absentPoints: num(raw.absentPoints, d.absentPoints, 100),
    hoursTargetPct: num(raw.hoursTargetPct, d.hoursTargetPct, 100),
    hoursPointsPerPct: num(raw.hoursPointsPerPct, d.hoursPointsPerPct, 100),
    discipline: {
      MINOR: num(disc.MINOR, d.discipline.MINOR, 100),
      MAJOR: num(disc.MAJOR, d.discipline.MAJOR, 100),
      SEVERE: num(disc.SEVERE, d.discipline.SEVERE, 100),
    },
  };
}

export interface AttendanceFacts {
  from: string; // yyyy-mm-dd
  to: string;
  months: number; // length of the period in months (≥ 1), for free allowances
  daysRecorded: number;
  lateDays: number;
  lateMinutes: number;
  earlyDays: number;
  earlyMinutes: number;
  absentDays: number;
  lopDays: number;
  workedMinutes: number;
  expectedMinutes: number;
  hoursPct: number | null;
  /** The days behind the counts: every late, early-going, absent, LOP or half day. */
  flaggedDays: Array<{ date: string; status: string; lateMinutes: number; earlyMinutes: number; workedMinutes: number }>;
  incidents: Array<{ id: number; date: string; type: string; severity: Severity; description: string; actionTaken: string; status: string }>;
}

export interface ScoreLine { key: 'LATE' | 'EARLY' | 'ABSENT' | 'HOURS' | 'DISCIPLINE'; label: string; detail: string; points: number }
export interface AttendanceScore { score: number | null; lines: ScoreLine[] }

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Pure: facts + rule → part score (0–100) and one line per deduction. Null when nothing was recorded. */
export function attendanceConductScore(f: AttendanceFacts, rule: AttendanceRule): AttendanceScore {
  const activeIncidents = f.incidents.filter((i) => i.status !== 'WITHDRAWN');
  if (f.daysRecorded === 0 && activeIncidents.length === 0) return { score: null, lines: [] };
  const months = Math.max(1, f.months);
  const lines: ScoreLine[] = [];

  const lateFree = Math.round(rule.lateFreePerMonth * months);
  const lateCharged = Math.max(0, f.lateDays - lateFree);
  lines.push({ key: 'LATE', label: 'Late coming', detail: `${f.lateDays} day(s), ${lateFree} free`, points: round2(lateCharged * rule.latePoints) });

  const earlyFree = Math.round(rule.earlyFreePerMonth * months);
  const earlyCharged = Math.max(0, f.earlyDays - earlyFree);
  lines.push({ key: 'EARLY', label: 'Early going', detail: `${f.earlyDays} day(s), ${earlyFree} free`, points: round2(earlyCharged * rule.earlyPoints) });

  const absent = f.absentDays + f.lopDays;
  lines.push({ key: 'ABSENT', label: 'Absent / LOP', detail: `${absent} day(s)`, points: round2(absent * rule.absentPoints) });

  const short = f.hoursPct == null ? 0 : Math.max(0, rule.hoursTargetPct - f.hoursPct);
  lines.push({
    key: 'HOURS', label: 'Hours worked vs shift',
    detail: f.hoursPct == null ? 'no full worked days' : `${f.hoursPct}% of shift hours (target ${rule.hoursTargetPct}%)`,
    points: round2(short * rule.hoursPointsPerPct),
  });

  const discPoints = activeIncidents.reduce((s, i) => s + (rule.discipline[i.severity] ?? 0), 0);
  const bySev = SEVERITIES.map((s) => [s, activeIncidents.filter((i) => i.severity === s).length] as const).filter(([, n]) => n > 0);
  lines.push({
    key: 'DISCIPLINE', label: 'Discipline incidents',
    detail: bySev.length ? bySev.map(([s, n]) => `${n} ${s.toLowerCase()}`).join(', ') : 'none',
    points: round2(discPoints),
  });

  const total = lines.reduce((s, l) => s + l.points, 0);
  return { score: round2(Math.max(0, 100 - total)), lines };
}

const ymd = (d: Date) => d.toISOString().slice(0, 10);

/** Months between two dates (fractional, at least 1). */
export function periodMonths(from: Date, to: Date): number {
  const days = (to.getTime() - from.getTime()) / 86_400_000 + 1;
  return Math.max(1, Math.round((days / 30.44) * 10) / 10);
}

/** Reads the facts for one employee. `to` is capped at today. */
export async function attendanceFacts(companyId: number, employeeId: number, fromIn: Date, toIn: Date): Promise<AttendanceFacts> {
  const today = new Date(); today.setUTCHours(0, 0, 0, 0);
  const from = new Date(Date.UTC(fromIn.getUTCFullYear(), fromIn.getUTCMonth(), fromIn.getUTCDate()));
  const to = toIn > today ? today : new Date(Date.UTC(toIn.getUTCFullYear(), toIn.getUTCMonth(), toIn.getUTCDate()));

  const [rows, incidents] = await Promise.all([
    to < from ? Promise.resolve([]) : prisma.dailyAttendance.findMany({
      where: { employeeId, date: { gte: from, lte: to } },
      select: { date: true, status: true, shiftMasterId: true, inTime: true, workingMinutes: true, lateMinutes: true, earlyOutMinutes: true },
      orderBy: { date: 'asc' },
    }),
    prisma.disciplineIncident.findMany({
      where: { companyId, employeeId, deletedAt: null, incidentDate: { gte: from, lte: toIn } },
      select: { id: true, incidentDate: true, incidentType: true, severity: true, description: true, actionTaken: true, status: true },
      orderBy: { incidentDate: 'asc' },
    }),
  ]);

  const lateOf = await loadLateAfterGrace(companyId, rows.map((r) => ({ employeeId, date: r.date, shiftMasterId: r.shiftMasterId })));
  const shiftIds = [...new Set(rows.map((r) => r.shiftMasterId).filter((x): x is number => typeof x === 'number'))];
  const shifts = shiftIds.length
    ? await prisma.shiftMaster.findMany({ where: { id: { in: shiftIds } }, select: { id: true, startTime: true, endTime: true, graceMinutes: true, breakMinutes: true } })
    : [];
  const shiftById = new Map(shifts.map((s) => [s.id, s]));

  const flaggedDays: AttendanceFacts['flaggedDays'] = [];
  const flag = (r: (typeof rows)[number], late: number, early: number) =>
    flaggedDays.push({ date: ymd(r.date), status: r.status, lateMinutes: late, earlyMinutes: early, workedMinutes: r.workingMinutes ?? 0 });
  let lateDays = 0, lateMinutes = 0, earlyDays = 0, earlyMinutes = 0, absentDays = 0, lopDays = 0, worked = 0, expected = 0;
  for (const r of rows) {
    const st = r.status;
    if (st === 'Absent') { absentDays += 1; flag(r, 0, 0); continue; }
    if (st === 'LOP') { lopDays += 1; flag(r, 0, 0); continue; }
    if (st === 'HalfDay') absentDays += 0.5;
    if (!r.inTime) { if (st === 'HalfDay') flag(r, 0, 0); continue; } // no punch: nothing more to measure
    const late = lateOf({ employeeId, date: r.date, shiftMasterId: r.shiftMasterId, lateMinutes: r.lateMinutes });
    if (late > 0) { lateDays += 1; lateMinutes += late; }
    const early = (r.earlyOutMinutes ?? 0) > 0 && st !== 'HalfDay' ? r.earlyOutMinutes : 0;
    if (early > 0) { earlyDays += 1; earlyMinutes += early; }
    if (late > 0 || early > 0 || st === 'HalfDay') flag(r, late, early);
    const shift = r.shiftMasterId != null ? shiftById.get(r.shiftMasterId) : undefined;
    if (shift && (st === 'Present' || st === 'Permission')) {
      const need = shiftLengthMinutes(shift) - (shift.breakMinutes ?? 0);
      if (need > 0) { expected += need; worked += Math.min(r.workingMinutes ?? 0, need * 1.5); }
    }
  }

  return {
    from: ymd(from), to: ymd(to < from ? from : to),
    months: periodMonths(from, to < from ? from : to),
    daysRecorded: rows.length,
    lateDays, lateMinutes, earlyDays, earlyMinutes, absentDays, lopDays,
    workedMinutes: worked, expectedMinutes: expected,
    hoursPct: expected > 0 ? Math.round((worked / expected) * 1000) / 10 : null,
    flaggedDays,
    incidents: incidents.map((i) => ({
      id: i.id, date: ymd(i.incidentDate), type: i.incidentType,
      severity: (SEVERITIES.includes(i.severity as Severity) ? i.severity : 'MINOR') as Severity,
      description: i.description, actionTaken: i.actionTaken, status: i.status,
    })),
  };
}

/** Facts + score for a goal set over its cycle period, with the cycle's rule. */
export async function attendanceForGoalSet(companyId: number, goalSetId: number) {
  const set = await prisma.employeeGoalSet.findFirst({
    where: { id: goalSetId, companyId },
    select: { employeeId: true, cycle: { select: { startDate: true, endDate: true, attendanceRuleJson: true } } },
  });
  if (!set) return null;
  const rule = parseAttendanceRule(set.cycle.attendanceRuleJson);
  const facts = await attendanceFacts(companyId, set.employeeId, set.cycle.startDate, set.cycle.endDate);
  return { rule, facts, ...attendanceConductScore(facts, rule) };
}
