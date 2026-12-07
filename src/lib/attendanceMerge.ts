/**
 * Shared attendance reconciliation — the single boundary every automatic
 * attendance writer (device-API biometric sync, legacy bulk import, mobile
 * app database sync) funnels through when APP merge is enabled.
 *
 * Why this exists: if the biometric feed and the app feed each wrote
 * DailyAttendance directly, whichever sync ran last would silently erase
 * the other's punches. Instead each writer records only ITS OWN day's
 * contribution in AttendanceSourceDay (one row per employee/date/source —
 * a per-source rollup, not a raw punch log), then calls
 * reconcileAttendanceDay, which re-derives the final row from BOTH
 * sources' current contributions:
 *
 *   final inTime  = earliest valid in from any source (tie -> app, keeps its GPS)
 *   final outTime = latest valid out from any source (tie -> app, then web)
 *
 * Because the merge recomputes from each source's stored contribution —
 * not from the previously saved final row — a source-side correction
 * (e.g. the app changing an in-punch from 08:00 to 09:00) propagates
 * correctly: the stale 08:00 disappears instead of winning min() forever.
 *
 * Protections (checked before any write):
 *   - Months in FINALIZED / FROZEN / READY_FOR_PAYROLL are never touched.
 *   - A day whose last write came from a human (latest
 *     DailyAttendanceHistory.changedBySource = 'manual' — manual
 *     corrections, approved mispunch, leave/WFH/on-duty application
 *     writes) is never overwritten; if the merged result differs it is
 *     reported as needs_review. Approval-owned statuses (Leave, OnDuty,
 *     Permission, WFH) are likewise always held. Machine-written rows —
 *     'system_finalize' auto absent/LOP/holiday marking and previous
 *     sync writes — carry no human decision, so real punches supersede
 *     them, matching what the biometric import already does today.
 *   - Days with a decided OT or LOM approval (approved/rejected) are
 *     likewise held for review when merged punches differ; the
 *     preserveDecidedApprovals helper option is the backstop.
 *   - Approval-owned statuses (Leave, OnDuty, Permission, WFH) are never
 *     replaced; auto-marked Absent/LOP/Holiday/WeeklyOff rows (source
 *     'SYSTEM_AUTO', no human write) ARE superseded by real punches —
 *     the same thing the biometric import already does.
 *
 * The whole feature is behind ESSL_SYNC_ENABLED — when it is not 'true'
 * (appMergeEnabled() === false) the biometric writers keep their original
 * direct-write path and none of this code runs, so existing behaviour is
 * byte-identical.
 */

import type { Prisma, PrismaClient } from '@prisma/client';
import { upsertDailyAttendanceWithHistory } from './attendanceHistory';
import {
  deriveStatusAndMinutes,
  resolveDailyShiftWithOverride,
  resolveEmployeeShiftConfig,
  type EmployeeShiftConfig,
  type DailyShift,
} from './biometricConversion';
import { isWeeklyOffForEmployee, isHolidayOrYearlyLeave } from './weeklyOff';
import { cycleMonthOf } from './salaryCycle';
import { cycleRuleForCompany } from './salaryCycleDb';
import { deriveAttendanceStatus } from './attendanceCalc';
import { istWallClock, utcMidnight } from './attendancePunch';
import { applyLiveOdToDay, closeOpenLiveOdOnPunchOut, loadLiveOdsForDay, notifyLiveOd } from './liveOnDuty';

type Db = PrismaClient | Prisma.TransactionClient;

export type AttendanceSourceName = 'biometric' | 'app' | 'hrms';

/** True only when the app-database merge is enabled. Everything automatic stays on the old path otherwise. */
export function appMergeEnabled(): boolean {
  return process.env.ESSL_SYNC_ENABLED === 'true';
}

/**
 * With the merge switched off, a device writer still takes the merged path for a day that has a
 * web or app punch, or a live On-Duty: the direct write rebuilds the day from device punches alone
 * and would drop the web/app punch-out and the OD effect on every sync. Days with device punches
 * only keep the old direct write, unchanged.
 */
export async function dayNeedsMerge(db: Db, employeeId: number, date: Date): Promise<boolean> {
  if (appMergeEnabled()) return true;
  const [otherSource, liveOd] = await Promise.all([
    db.attendanceSourceDay.findFirst({ where: { employeeId, date, source: { in: ['app', 'hrms'] } }, select: { id: true } }),
    db.onDutyRequest.findFirst({ where: { employeeId, fromDate: date, durationType: 'live', odOutAt: { not: null } }, select: { id: true } }),
  ]);
  return otherSource != null || liveOd != null;
}

/** One source's contribution to an employee's working day. */
export interface SourceContribution {
  inTime: Date | null;
  outTime: Date | null;
  /** Legacy import's hours-only fallback — biometric source only; used only when neither source has a punch pair. */
  hours?: number | null;
  inLatitude?: number | null;
  inLongitude?: number | null;
  outLatitude?: number | null;
  outLongitude?: number | null;
  /** hrms source only — liveness selfie captured at punch time (base64 data URL), audit evidence only. */
  inPhoto?: string | null;
  outPhoto?: string | null;
  /** The source row this contribution came from (app ROW_ID / device day key) for traceability. */
  sourceRowId?: string | null;
}

export type MergeOutcome =
  | 'created'
  | 'updated'
  | 'unchanged'
  | 'no_source'          // neither feed contributed anything for this day
  | 'skipped_locked_month' // FINALIZED / FROZEN / READY_FOR_PAYROLL
  | 'needs_review';       // protected day whose merged result would differ — held for a human

/**
 * Replaces one source's stored contribution for an employee/day. Each
 * writer owns only its own source rows, so the two feeds can never
 * overwrite each other's input to the merge.
 */
export async function recordSourceContribution(
  db: Db,
  employeeId: number,
  date: Date,
  source: AttendanceSourceName,
  c: SourceContribution
): Promise<void> {
  await db.attendanceSourceDay.upsert({
    where: { employeeId_date_source: { employeeId, date, source } },
    create: {
      employeeId,
      date,
      source,
      inTime: c.inTime,
      outTime: c.outTime,
      hours: c.hours ?? null,
      inLatitude: c.inLatitude ?? null,
      inLongitude: c.inLongitude ?? null,
      outLatitude: c.outLatitude ?? null,
      outLongitude: c.outLongitude ?? null,
      inPhoto: c.inPhoto ?? null,
      outPhoto: c.outPhoto ?? null,
      sourceRowId: c.sourceRowId ?? null,
      lastSeenAt: new Date(),
    },
    update: {
      inTime: c.inTime,
      outTime: c.outTime,
      hours: c.hours ?? null,
      inLatitude: c.inLatitude ?? null,
      inLongitude: c.inLongitude ?? null,
      outLatitude: c.outLatitude ?? null,
      outLongitude: c.outLongitude ?? null,
      inPhoto: c.inPhoto ?? null,
      outPhoto: c.outPhoto ?? null,
      sourceRowId: c.sourceRowId ?? null,
      lastSeenAt: new Date(),
    },
  });
}

/** Statuses only an approval flow can produce — an automatic merge never replaces them. */
const DECISION_STATUSES = new Set(['Leave', 'OnDuty', 'Permission', 'WFH']);

/** The only source attribution that marks a human decision — sync must never overwrite it. */
const HUMAN_CHANGED_BY = 'manual';

const LOCKED_MONTH_STATUSES = new Set(['FINALIZED', 'FROZEN', 'READY_FOR_PAYROLL']);

interface EndpointPick {
  time: Date | null;
  source: AttendanceSourceName | null;
  ref: string | null;
  lat: number | null;
  lon: number | null;
}

/** A candidate that actually carries a punch (non-null time). */
interface EndpointCandidate extends Omit<EndpointPick, 'time' | 'source'> {
  time: Date;
  source: AttendanceSourceName;
}

/**
 * Tie-break priority when two sources report the exact same timestamp —
 * 'app' first (keeps its GPS, matches the original two-source behaviour),
 * then 'hrms' (also GPS/selfie-backed), then 'biometric' last.
 */
const SOURCE_PRIORITY: AttendanceSourceName[] = ['app', 'hrms', 'biometric'];

/**
 * Pick the winning endpoint across sources.
 *  - kind 'in': earliest valid punch wins.
 *  - kind 'out': latest valid punch wins.
 *  - Exact tie -> SOURCE_PRIORITY order wins, so the result is
 *    deterministic and never depends on which sync/punch ran first.
 */
function pickEndpoint(kind: 'in' | 'out', rows: Record<AttendanceSourceName, EndpointCandidate | null>): EndpointPick {
  const candidates: EndpointCandidate[] = [];
  for (const src of SOURCE_PRIORITY) {
    const c = rows[src];
    if (c) candidates.push(c);
  }
  if (candidates.length === 0) return { time: null, source: null, ref: null, lat: null, lon: null };

  return candidates.reduce((a, b) => {
    const cmp = a.time.getTime() - b.time.getTime();
    if (kind === 'in' ? cmp <= 0 : cmp >= 0) return a; // tie keeps 'a' — SOURCE_PRIORITY order wins ties
    return b;
  });
}

/**
 * Recomputes the final DailyAttendance row for one employee/date from the
 * stored per-source contributions, writes it through the history helper,
 * and returns what happened. Never throws on protected/locked days — it
 * reports them so sync runs can count and surface them.
 */
export async function reconcileAttendanceDay(
  db: Db,
  employeeId: number,
  date: Date,
  opts: { companyId: number; userId: number | null; shiftConfig?: EmployeeShiftConfig; shiftOverride?: DailyShift }
): Promise<MergeOutcome> {
  const salaryMonth = cycleMonthOf(date, await cycleRuleForCompany(opts.companyId, db));
  const [sourceDays, existing, summary, lastHistory] = await Promise.all([
    db.attendanceSourceDay.findMany({ where: { employeeId, date } }),
    db.dailyAttendance.findUnique({ where: { employeeId_date: { employeeId, date } } }),
    db.monthlyAttendanceSummary.findUnique({
      where: { employeeId_year_month: { employeeId, ...salaryMonth } },
      select: { status: true },
    }),
    db.dailyAttendanceHistory.findFirst({
      where: { employeeId, date },
      orderBy: { changedAt: 'desc' },
      select: { changedBySource: true },
    }),
  ]);

  if (summary && LOCKED_MONTH_STATUSES.has(summary.status)) return 'skipped_locked_month';

  const bio = sourceDays.find((s) => s.source === 'biometric') ?? null;
  const app = sourceDays.find((s) => s.source === 'app') ?? null;
  const hrms = sourceDays.find((s) => s.source === 'hrms') ?? null;
  if (!bio && !app && !hrms) return 'no_source';

  const toCandidate = (
    kind: 'in' | 'out',
    source: AttendanceSourceName,
    row: (typeof sourceDays)[number] | null
  ): EndpointCandidate | null => {
    const time = kind === 'in' ? row?.inTime ?? null : row?.outTime ?? null;
    if (!row || !time) return null;
    return {
      time,
      source,
      ref: row.sourceRowId ?? null,
      lat: kind === 'in' ? row.inLatitude ?? null : row.outLatitude ?? null,
      lon: kind === 'in' ? row.inLongitude ?? null : row.outLongitude ?? null,
    };
  };

  // Some device feeds write the day row directly, with no biometric source row. A web or app punch must not
  // wipe that device in/out: with no biometric source row, the day row's device endpoint stands in for it.
  const deviceOnDayRow = (kind: 'in' | 'out'): EndpointCandidate | null => {
    if (bio || !existing) return null;
    const time = kind === 'in' ? existing.inTime : existing.outTime;
    const from = (kind === 'in' ? existing.inSource : existing.outSource) ?? existing.source;
    if (!time || !from || !from.split('+').includes('biometric')) return null;
    const ref = (kind === 'in' ? existing.inSourceRef : existing.outSourceRef) ?? null;
    return { time, source: 'biometric', ref, lat: null, lon: null };
  };

  const inPick = pickEndpoint('in', {
    app: toCandidate('in', 'app', app),
    hrms: toCandidate('in', 'hrms', hrms),
    biometric: toCandidate('in', 'biometric', bio) ?? deviceOnDayRow('in'),
  });
  // First in, last out: a web punch-out is one more candidate — the latest out across all three sources wins.
  const outPick = pickEndpoint('out', {
    app: toCandidate('out', 'app', app),
    hrms: toCandidate('out', 'hrms', hrms),
    biometric: toCandidate('out', 'biometric', bio) ?? deviceOnDayRow('out'),
  });

  // Live On-Duty (src/lib/liveOnDuty.ts): a punch-out while on OD ends the OD;
  // an OD that is not approved does not count as worked time.
  const liveOds = await loadLiveOdsForDay(db, employeeId, date);
  let awayMinutes = 0;
  if (liveOds.length > 0) {
    const closed = await closeOpenLiveOdOnPunchOut(db, liveOds, outPick.time);
    for (const od of closed) void notifyLiveOd(od.id, 'ended');
    const dayOver = date.getTime() < utcMidnight(istWallClock()).getTime();
    const adj = applyLiveOdToDay(inPick.time, outPick.time, liveOds, dayOver);
    if (adj.changed) {
      if ((adj.outTime?.getTime() ?? null) !== (outPick.time?.getTime() ?? null)) {
        // The out now comes from the OD record, not a punch: keep the source label, drop the GPS.
        outPick.time = adj.outTime;
        outPick.lat = null;
        outPick.lon = null;
        outPick.ref = null;
        if (!outPick.source && adj.outTime) outPick.source = inPick.source;
      }
      awayMinutes = adj.awayMinutes;
    }
  }

  // Day-level source: which feed(s) supplied the stored punches, e.g.
  // 'app', 'app+hrms', 'biometric+app+hrms' — joined in SOURCE_PRIORITY
  // order so the label is deterministic regardless of which punch
  // happened first.
  const daySource = (() => {
    const distinct = new Set<AttendanceSourceName>();
    if (inPick.source) distinct.add(inPick.source);
    if (outPick.source) distinct.add(outPick.source);
    if (distinct.size > 0) return SOURCE_PRIORITY.filter((s) => distinct.has(s)).join('+');
    // No punch times at all — only the legacy hours-only biometric import
    // fallback reaches here.
    return bio ? 'biometric' : app ? 'app' : 'hrms';
  })();

  // Resolve the shift (override-aware, same as the import path) and derive
  // status/minutes from the merged pair using the existing engine — no new
  // attendance math lives here.
  const config = opts.shiftConfig ?? (await resolveEmployeeShiftConfig(employeeId));
  const shift = opts.shiftOverride ?? (await resolveDailyShiftWithOverride(employeeId, date, config));
  const derived = deriveStatusAndMinutes(
    bio?.hours ?? null,
    inPick.time,
    outPick.time,
    shift,
    config.otThresholdMinutes,
    // Raw OT is stored uncapped; the OT plan's daily cap applies to payable OT (otPayable.ts).
    null,
    config.overtimeAllowed
  );
  // Time away on an OD that is not approved (came back and punched out at the site) is not worked.
  if (awayMinutes > 0 && inPick.time && outPick.time) {
    derived.workingMinutes = Math.max(0, derived.workingMinutes - awayMinutes);
    derived.status = deriveAttendanceStatus(derived.workingMinutes);
  }

  // A lone punch on either endpoint is MissingPunch, matching the existing
  // sync convention; the hours-only fallback inside deriveStatusAndMinutes
  // only applies when neither source contributed a punch at all (legacy
  // import days).
  const hasSinglePunch = Boolean(inPick.time) !== Boolean(outPick.time);
  const status = hasSinglePunch ? 'MissingPunch' : derived.status;
  // First in, last out: the stored in time is the real earliest punch. An early arrival is still counted from
  // the shift start — deriveStatusAndMinutes already snapped it for working minutes and OT.
  const effectiveInTime = inPick.time;

  // Holiday / weekly-off worked flags — same rule as the import path:
  // any punch on a non-Absent day checks the calendar masters.
  let isWeeklyOffWorked = false;
  let isHolidayWorked = false;
  if ((inPick.time || outPick.time) && status !== 'Absent') {
    isWeeklyOffWorked = await isWeeklyOffForEmployee(opts.companyId, employeeId, date);
    isHolidayWorked = await isHolidayOrYearlyLeave(opts.companyId, date);
  }

  // ── Protection gates ──────────────────────────────────────────────
  // A human or workflow decision on this day is authoritative. Compare the
  // merged result against what is stored: identical -> 'unchanged' anyway;
  // different -> 'needs_review' and leave the row exactly as it is.
  const lastChangedBy = lastHistory?.changedBySource ?? null;
  // Protected when we can positively see a human decision: a 'manual'
  // history write, or the row itself carrying source='manual' (rows that
  // predate history tracking). Approval-owned statuses are always held.
  // Machine-written rows — 'SYSTEM_AUTO' absent/LOP/holiday marks and
  // previous biometric/app/import sync writes — carry no human decision,
  // so real punches supersede them (the biometric import already behaves
  // this way today).
  const workflowOwned = existing
    ? lastChangedBy === HUMAN_CHANGED_BY ||
      existing.source === HUMAN_CHANGED_BY ||
      DECISION_STATUSES.has(existing.status)
    : false;
  const decidedApprovals = existing
    ? ['approved', 'rejected', 'revoked'].includes(existing.otApprovalStatus ?? '') ||
      ['approved', 'rejected', 'revoked'].includes(existing.lomApprovalStatus ?? '')
    : false;

  if (existing && (workflowOwned || decidedApprovals)) {
    const punchesDiffer =
      effectiveInTime?.getTime() !== (existing.inTime?.getTime() ?? null) ||
      outPick.time?.getTime() !== (existing.outTime?.getTime() ?? null);
    if (!punchesDiffer && !workflowOwned) {
      // Same punches on a decided-approval day — safe to let the write
      // proceed (GPS/attendance-metadata updates are still recorded),
      // preserveDecidedApprovals keeps the decision untouched.
    } else if (!punchesDiffer && workflowOwned) {
      return 'unchanged';
    } else {
      return 'needs_review';
    }
  }

  const result = await upsertDailyAttendanceWithHistory(
    db,
    employeeId,
    date,
    {
      status,
      inTime: effectiveInTime,
      outTime: outPick.time,
      workingMinutes: derived.workingMinutes,
      lateMinutes: derived.lateMinutes,
      earlyOutMinutes: derived.earlyOutMinutes,
      otMinutesCalculated: derived.otMinutes,
      source: daySource,
      shiftMasterId: shift.shiftMasterId,
      isWeeklyOffWorked: isWeeklyOffWorked || undefined,
      isHolidayWorked: isHolidayWorked || undefined,
      inLatitude: inPick.lat,
      inLongitude: inPick.lon,
      outLatitude: outPick.lat,
      outLongitude: outPick.lon,
      inSource: inPick.source,
      outSource: outPick.source,
      inSourceRef: inPick.ref,
      outSourceRef: outPick.ref,
    },
    { userId: opts.userId, changedBySource: daySource },
    { preserveDecidedApprovals: true }
  );

  return result.outcome;
}
