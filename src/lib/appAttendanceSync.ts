/**
 * ERP-database attendance sync: reads BOTH feeds off the same read-only
 * connection (src/lib/appAttendanceDb.ts) —
 *
 *   dbo.ESSL_ATTENDANCE_LOG  → 'biometric' contribution (the eSSL device
 *                              rollup; punches only, its day-status and
 *                              precomputed minutes are ignored)
 *   dbo.OD_ATTENDANCE_ENTRY  → 'app' contribution (mobile punches + GPS)
 *
 * Each day's contribution lands in AttendanceSourceDay, then the shared
 * merge (src/lib/attendanceMerge.ts) re-derives the final DailyAttendance
 * row — earliest in / latest out. Mirrors runBiometricSync deliberately:
 * same run-log shape, same employee matching (Employee.oldEmployeeCode
 * via normaliseDeviceUserId), same unmatched-ID reporting. Runs on the
 * app-sync scheduler cadence and on demand from
 * POST /api/workforce/attendance/app-sync.
 *
 * A failed connection or query marks the run 'failed' and touches NO
 * attendance rows — an unreachable ERP database is never treated as "no
 * punches today".
 */

import { prisma } from './prisma';
import { fetchAppAttendance, fetchDeviceAttendance, type AppDayRow } from './appAttendanceDb';
import { biometricApiConfigured, fetchDeviceDailyAttendance, type ParsedDeviceDay } from './biometricApi';
import { buildEmployeeLookup, resolveDeviceUser } from './biometricSync';
import { appMergeEnabled, recordSourceContribution, reconcileAttendanceDay } from './attendanceMerge';
import { SYNC_CANCELLED, cancelWatcher } from './syncCancel';
import { refreshSummariesForCalendarMonth, type EmployeeShiftConfig, resolveEmployeeShiftConfig } from './biometricConversion';
import { isBiometricSyncEnabledForCompany, isAppSyncEnabledForCompany } from './attendanceSourceToggles';
import type { SyncOutcome, UnmatchedDeviceUser } from './biometricSync';

export interface AppSyncOptions {
  companyId: number;
  rangeStart: Date; // UTC midnight, inclusive
  rangeEnd: Date; // UTC midnight, inclusive
  trigger: 'scheduled' | 'manual';
  triggeredByUserId?: number | null;
  /**
   * Where the 'biometric' contribution comes from:
   *   'api'  — the device controller's HTTP API only (BIOMETRIC_API_URL)
   *   'essl' — the ERP's ESSL_ATTENDANCE_LOG rollup only
   *   'auto' — API when configured+enabled, ESSL table when the API is not
   *            configured or the fetch fails (default)
   *   'none' — app feed only
   */
  biometricSource?: 'api' | 'essl' | 'auto' | 'none';
}

function utcMidnight(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

function apiDayToRow(d: ParsedDeviceDay): AppDayRow {
  return {
    empCd: d.userid,
    date: d.date,
    inTime: d.firstIn?.at ?? null,
    // A lastOut equal to firstIn is the one punch reported twice, not a check-out — same rule as biometricSync.
    outTime: d.lastOut && d.firstIn && d.lastOut.at.getTime() === d.firstIn.at.getTime() ? null : d.lastOut?.at ?? null,
    inLatitude: null,
    inLongitude: null,
    outLatitude: null,
    outLongitude: null,
    rowId: null,
    attendanceType: 'API',
    refreshDate: null,
    username: d.username,
  };
}

/** Device punches: prefer the controller's HTTP API, fall back to the ESSL DB rollup. */
async function fetchDeviceDays(mode: AppSyncOptions['biometricSource'], rangeStart: Date, rangeEnd: Date): Promise<AppDayRow[]> {
  const source = mode ?? 'auto';
  if (source === 'none') return [];
  const apiOn = source !== 'essl' && biometricApiConfigured() && process.env.BIOMETRIC_SYNC_ENABLED !== 'false';
  if (apiOn) {
    try {
      return (await fetchDeviceDailyAttendance(rangeStart, rangeEnd))
        .map(apiDayToRow)
        .filter((r) => r.inTime || r.outTime); // rows with no punches contribute nothing
    } catch (err) {
      if (source === 'api') throw err;
      console.warn('[app-sync] device API unreachable — falling back to ESSL_ATTENDANCE_LOG:', err instanceof Error ? err.message : err);
    }
  } else if (source === 'api') {
    return [];
  }
  return fetchDeviceAttendance(rangeStart, rangeEnd);
}

export async function runAppSync(opts: AppSyncOptions): Promise<SyncOutcome & { skippedProtected: number; needsReview: number }> {
  const rangeStart = utcMidnight(opts.rangeStart);
  const rangeEnd = utcMidnight(opts.rangeEnd);

  const run = await prisma.attendanceSyncRun.create({
    data: {
      companyId: opts.companyId,
      source: 'erp-db',
      trigger: opts.trigger,
      rangeStart,
      rangeEnd,
      triggeredByUserId: opts.triggeredByUserId ?? null,
    },
  });

  const counts = {
    rowsFetched: 0,
    daysCreated: 0,
    daysUpdated: 0,
    daysUnchanged: 0,
    skippedFrozen: 0,
    skippedProtected: 0,
    needsReview: 0,
  };
  const unmatched = new Map<string, UnmatchedDeviceUser>();

  // BUG FIX: this run unconditionally called reconcileAttendanceDay, which
  // reads BOTH sources' AttendanceSourceDay contributions — but
  // biometricSync.ts/biometricConversion.ts only ever WRITE a 'biometric'
  // contribution when appMergeEnabled() is true (see attendanceMerge.ts's
  // own header: "when it is not 'true' ... none of this code runs, so
  // existing behaviour is byte-identical"). With the flag off (this
  // project's default), the app scheduler still ran every minute, saw
  // bio=null for every day, and reconciled using ONLY the app's punches —
  // silently overwriting the correct biometric-derived first-in/last-out
  // already sitting in DailyAttendance with whatever partial subset the
  // mobile app happened to capture. That's what broke August's attendance
  // for every employee with app data. Skipping the whole run when the flag
  // is off restores the documented invariant.
  if (!appMergeEnabled()) {
    await prisma.attendanceSyncRun.update({
      where: { id: run.id },
      data: { ...counts, status: 'success', unmatchedUserIds: '[]', finishedAt: new Date() },
    });
    return { runId: run.id, status: 'success', unmatched: [], ...counts };
  }

  try {
    // Biometric feed: device HTTP API when reachable, else the ERP's
    // ESSL_ATTENDANCE_LOG rollup. App feed: OD_ATTENDANCE_ENTRY. Each is
    // independently gated per company (Company.biometricSyncEnabled /
    // appSyncEnabled) — a company can run one, both, or (alongside HRMS
    // punch) neither of these automatic feeds.
    const [biometricEnabled, appEnabled] = await Promise.all([
      isBiometricSyncEnabledForCompany(opts.companyId),
      isAppSyncEnabledForCompany(opts.companyId),
    ]);
    // Each feed is read on its own: the ERP database being unreachable must not also stop the device punches
    // (and the reverse). Only when every enabled feed fails does the run fail outright.
    const feedErrors: string[] = [];
    const readFeed = async <T,>(label: string, enabled: boolean, read: () => Promise<T[]>): Promise<T[]> => {
      if (!enabled) return [];
      try {
        return await read();
      } catch (err) {
        feedErrors.push(`${label}: ${err instanceof Error ? err.message : String(err)}`);
        return [];
      }
    };
    const deviceDays = await readFeed('Biometric feed', biometricEnabled, () => fetchDeviceDays(opts.biometricSource, rangeStart, rangeEnd));
    const appDays = await readFeed('App feed', appEnabled, () => fetchAppAttendance(rangeStart, rangeEnd));
    if (feedErrors.length > 0 && feedErrors.length === Number(biometricEnabled) + Number(appEnabled)) {
      throw new Error(feedErrors.join(' | '));
    }
    counts.rowsFetched = deviceDays.length + appDays.length;

    const lookup = await buildEmployeeLookup(opts.companyId);
    const shiftConfigs = new Map<number, EmployeeShiftConfig>();
    const touchedDays = new Map<string, { employeeId: number; date: Date }>();
    const touchedMonths = new Set<string>();
    // Cancel from the Biometric page sets the run to 'cancelling' — stop between records (see syncCancel.ts).
    const isCancelled = cancelWatcher(async () => (await prisma.attendanceSyncRun.findUnique({ where: { id: run.id }, select: { status: true } }))?.status);
    let cancelled = false;

    const feeds: Array<{ day: AppDayRow; source: 'biometric' | 'app' }> = [
      ...deviceDays.map((day) => ({ day, source: 'biometric' as const })),
      ...appDays.map((day) => ({ day, source: 'app' as const })),
    ];

    for (const { day, source } of feeds) {
      if (await isCancelled()) {
        cancelled = true;
        break;
      }
      const employeeId = resolveDeviceUser(lookup, day.empCd);
      if (!employeeId) {
        const u = unmatched.get(day.empCd) ?? { userid: day.empCd, username: day.username ?? '', days: 0 };
        u.days += 1;
        unmatched.set(day.empCd, u);
        continue;
      }

      await recordSourceContribution(prisma, employeeId, day.date, source, {
        inTime: day.inTime,
        outTime: day.outTime,
        inLatitude: day.inLatitude,
        inLongitude: day.inLongitude,
        outLatitude: day.outLatitude,
        outLongitude: day.outLongitude,
        sourceRowId: day.rowId,
      });

      touchedDays.set(`${employeeId}:${day.date.toISOString().slice(0, 10)}`, { employeeId, date: day.date });
      touchedMonths.add(`${employeeId}:${day.date.getUTCFullYear()}-${day.date.getUTCMonth() + 1}`);
    }

    // Merge each touched day once — the final row reflects BOTH feeds.
    // A cancel during the reading above still merges what was recorded; one arriving during the merge stops it
    // (recorded-but-unmerged days are merged by the next sync).
    for (const { employeeId, date } of touchedDays.values()) {
      if (!cancelled && (await isCancelled())) {
        cancelled = true;
        break;
      }
      let config = shiftConfigs.get(employeeId);
      if (!config) {
        config = await resolveEmployeeShiftConfig(employeeId);
        shiftConfigs.set(employeeId, config);
      }

      const outcome = await reconcileAttendanceDay(prisma, employeeId, date, {
        companyId: opts.companyId,
        userId: opts.triggeredByUserId ?? null,
        shiftConfig: config,
      });

      if (outcome === 'created') counts.daysCreated += 1;
      else if (outcome === 'updated') counts.daysUpdated += 1;
      else if (outcome === 'unchanged') counts.daysUnchanged += 1;
      else if (outcome === 'skipped_locked_month') counts.skippedFrozen += 1;
      else if (outcome === 'needs_review') counts.needsReview += 1;
    }

    for (const key of touchedMonths) {
      const [emp, ym] = key.split(':');
      const [y, m] = ym.split('-').map(Number);
      await refreshSummariesForCalendarMonth(Number(emp), y, m);
    }

    const unmatchedList = Array.from(unmatched.values()).sort((a, b) => b.days - a.days);
    if (cancelled) {
      await prisma.attendanceSyncRun.update({
        where: { id: run.id },
        data: { ...counts, status: SYNC_CANCELLED, error: 'Cancelled by user — days synced before the cancel are kept; the next sync picks up the rest.', unmatchedUserIds: JSON.stringify(unmatchedList), finishedAt: new Date() },
      });
      return { runId: run.id, status: SYNC_CANCELLED, ...counts, unmatched: unmatchedList };
    }
    if (feedErrors.length > 0) {
      // The other feed's punches are merged, but the run is logged as failed so the next scheduled window
      // reaches back to the last fully successful run and picks up what the unreachable feed missed.
      const message = `${feedErrors.join(' | ')} — the other feed was still merged (${counts.daysCreated} created, ${counts.daysUpdated} updated)`;
      await prisma.attendanceSyncRun.update({
        where: { id: run.id },
        data: { ...counts, status: 'failed', error: message.slice(0, 2000), unmatchedUserIds: JSON.stringify(unmatchedList), finishedAt: new Date() },
      });
      console.warn('[app-sync] run partly failed', { runId: run.id, message });
      return { runId: run.id, status: 'failed', ...counts, unmatched: unmatchedList, error: message };
    }
    await prisma.attendanceSyncRun.update({
      where: { id: run.id },
      data: { ...counts, status: 'success', unmatchedUserIds: JSON.stringify(unmatchedList), finishedAt: new Date() },
    });
    // At a per-minute cadence identical scheduled runs are pure noise —
    // drop the previous run row when this one produced the same outcome,
    // so the log keeps one row per state change (latest timestamp wins).
    if (opts.trigger === 'scheduled') {
      const prev = await prisma.attendanceSyncRun.findFirst({
        where: { id: { not: run.id }, source: 'erp-db', trigger: 'scheduled', status: 'success' },
        orderBy: { id: 'desc' },
      });
      if (
        prev &&
        prev.rowsFetched === counts.rowsFetched &&
        prev.daysCreated === counts.daysCreated &&
        prev.daysUpdated === counts.daysUpdated &&
        prev.daysUnchanged === counts.daysUnchanged &&
        prev.skippedFrozen === counts.skippedFrozen &&
        prev.skippedProtected === counts.skippedProtected &&
        prev.needsReview === counts.needsReview &&
        prev.unmatchedUserIds === JSON.stringify(unmatchedList)
      ) {
        await prisma.attendanceSyncRun.delete({ where: { id: prev.id } }).catch(() => {});
      }
    }
    return { runId: run.id, status: 'success', ...counts, unmatched: unmatchedList };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const unmatchedList = Array.from(unmatched.values());
    await prisma.attendanceSyncRun
      .update({
        where: { id: run.id },
        data: { ...counts, status: 'failed', error: message.slice(0, 2000), unmatchedUserIds: JSON.stringify(unmatchedList), finishedAt: new Date() },
      })
      .catch(() => {});
    console.error('[app-sync] run failed', { runId: run.id, message });
    return { runId: run.id, status: 'failed', ...counts, unmatched: unmatchedList, error: message };
  }
}
