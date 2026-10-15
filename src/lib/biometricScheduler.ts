/**
 * In-process scheduler for the biometric device sync — started once per
 * Node server instance from src/instrumentation.ts. No external cron is
 * needed on the on-prem Windows server: as long as the HRMS process is up,
 * the sync runs every BIOMETRIC_SYNC_INTERVAL_HOURS (default 8), first
 * ~1 minute after boot, each time covering the last
 * BIOMETRIC_SYNC_LOOKBACK_DAYS days.
 *
 * Guarded on globalThis so dev HMR / duplicate register() calls never
 * start a second timer, and a run that is still in progress is never
 * overlapped by the next tick.
 */

import { prisma } from './prisma';
import { biometricApiConfigured } from './biometricApi';
import { runBiometricSync, sinceLastRunSyncRange } from './biometricSync';
import { appSyncEnabled } from './appAttendanceDb';
import { runAppSync } from './appAttendanceSync';

/**
 * Every active company — the scheduler used to hardcode a single
 * BIOMETRIC_COMPANY_ID, syncing only that one company. Harmless for a
 * deployment whose database holds exactly one company (the common case:
 * each customer typically runs its own database), but wrong for a shared
 * database with more than one (e.g. a demo environment). Which sources
 * actually run for a given company is still decided per-company inside
 * runBiometricSync/runAppSync (Company.biometricSyncEnabled/appSyncEnabled);
 * this just makes sure every company's tick happens at all.
 */
async function activeCompanyIds(): Promise<number[]> {
  const companies = await prisma.company.findMany({ where: { isActive: true, deletedAt: null }, select: { id: true } });
  return companies.map((c) => c.id);
}

interface SchedulerState {
  timer: NodeJS.Timeout | null;
  appTimer: NodeJS.Timeout | null;
  running: boolean;
  intervalMs: number;
  appIntervalMs: number;
  lastStartedAt: Date | null;
  lastFinishedAt: Date | null;
  nextRunAt: Date | null;
}

const g = globalThis as unknown as { __biometricScheduler?: SchedulerState };

export function getSchedulerState(): SchedulerState | null {
  return g.__biometricScheduler ?? null;
}

/**
 * App-database sync on its own cadence (ESSL_SYNC_INTERVAL_MINUTES,
 * default = the shared interval). Shares the same `running` guard as the
 * main tick, so an app run and a biometric run can never overlap — a
 * collision just defers the app run to the next minute, and the lookback
 * window makes every skipped tick safe.
 */
async function appTick(state: SchedulerState) {
  if (state.running) return;
  if (!appSyncEnabled()) return;
  state.running = true;
  try {
    const companyIds = await activeCompanyIds();
    for (const companyId of companyIds) {
      try {
        const { rangeStart, rangeEnd } = await sinceLastRunSyncRange(companyId, 'app');
        const outcome = await runAppSync({
          companyId,
          rangeStart,
          rangeEnd,
          trigger: 'scheduled',
          biometricSource: 'auto',
        });
        if (outcome.status !== 'success' || outcome.daysCreated + outcome.daysUpdated > 0 || outcome.needsReview > 0) {
          console.log(
            `[app-sync] company ${companyId} run #${outcome.runId} ${outcome.status}: fetched ${outcome.rowsFetched}, created ${outcome.daysCreated}, updated ${outcome.daysUpdated}, unchanged ${outcome.daysUnchanged}, frozen-skipped ${outcome.skippedFrozen}, needs-review ${outcome.needsReview}, unmatched ${outcome.unmatched.length}`
          );
        }
      } catch (err) {
        console.error(`[app-sync] scheduled run crashed for company ${companyId}`, err);
      }
    }
  } catch (err) {
    console.error('[app-sync] scheduled tick crashed', err);
  } finally {
    state.running = false;
  }
}

async function tick(state: SchedulerState) {
  if (state.running) return; // previous run still going — skip this tick, next one will catch up via the lookback window
  state.running = true;
  state.lastStartedAt = new Date();
  try {
    const companyIds = await activeCompanyIds();

    // Merge on: one combined run covers biometric (device API, falling back
    // to ESSL_ATTENDANCE_LOG when unreachable) + app on every tick. Merge
    // off: the original HTTP-only path, byte-identical to before. Both catch
    // up from their last successful run rather than a fixed lookback window.
    // Which write-path is active is a global/infra decision (ESSL_SYNC_ENABLED);
    // which companies actually get a biometric/app contribution out of it is
    // decided per company inside runAppSync/runBiometricSync.
    for (const companyId of companyIds) {
      if (appSyncEnabled()) {
        try {
          const app = await sinceLastRunSyncRange(companyId, 'app');
          const outcome = await runAppSync({
            companyId,
            rangeStart: app.rangeStart,
            rangeEnd: app.rangeEnd,
            trigger: 'scheduled',
            biometricSource: 'auto',
          });
          console.log(
            `[app-sync] company ${companyId} run #${outcome.runId} ${outcome.status}: fetched ${outcome.rowsFetched}, created ${outcome.daysCreated}, updated ${outcome.daysUpdated}, unchanged ${outcome.daysUnchanged}, frozen-skipped ${outcome.skippedFrozen}, needs-review ${outcome.needsReview}, unmatched ${outcome.unmatched.length}`
          );
        } catch (err) {
          console.error(`[app-sync] scheduled run crashed for company ${companyId}`, err);
        }
      } else if (biometricApiConfigured() && process.env.BIOMETRIC_SYNC_ENABLED !== 'false') {
        try {
          const bio = await sinceLastRunSyncRange(companyId, 'biometric');
          const outcome = await runBiometricSync({
            companyId,
            rangeStart: bio.rangeStart,
            rangeEnd: bio.rangeEnd,
            trigger: 'scheduled',
          });
          console.log(
            `[biometric-sync] company ${companyId} run #${outcome.runId} ${outcome.status}: fetched ${outcome.rowsFetched}, created ${outcome.daysCreated}, updated ${outcome.daysUpdated}, unchanged ${outcome.daysUnchanged}, frozen-skipped ${outcome.skippedFrozen}, unmatched ${outcome.unmatched.length}`
          );
        } catch (err) {
          console.error(`[biometric-sync] scheduled run crashed for company ${companyId}`, err);
        }
      }
    }
  } catch (err) {
    console.error('[biometric-sync] scheduled tick crashed', err);
  } finally {
    state.running = false;
    state.lastFinishedAt = new Date();
    state.nextRunAt = new Date(Date.now() + state.intervalMs);
  }
}

export function startBiometricScheduler(): void {
  if (g.__biometricScheduler) return;
  if (process.env.BIOMETRIC_SYNC_ENABLED === 'false' && !appSyncEnabled()) {
    console.log('[biometric-sync] scheduler disabled by BIOMETRIC_SYNC_ENABLED=false');
    return;
  }
  if (!biometricApiConfigured() && !appSyncEnabled()) {
    console.log('[biometric-sync] scheduler not started: no attendance source configured (BIOMETRIC_API_* / ESSL_DB_*)');
    return;
  }

  // BIOMETRIC_SYNC_INTERVAL_MINUTES wins over the older _HOURS setting.
  const minutes = Number(process.env.BIOMETRIC_SYNC_INTERVAL_MINUTES);
  const hours = Number(process.env.BIOMETRIC_SYNC_INTERVAL_HOURS ?? 8);
  const configuredMs = Number.isFinite(minutes) && minutes > 0 ? minutes * 60 * 1000 : (Number.isFinite(hours) && hours > 0 ? hours : 8) * 60 * 60 * 1000;
  const intervalMs = Math.max(5 * 60 * 1000, configuredMs);
  // App sync has its own cadence — default 1 minute, never faster.
  const appMinutes = Number(process.env.ESSL_SYNC_INTERVAL_MINUTES ?? 1);
  const appIntervalMs = Math.max(60 * 1000, (Number.isFinite(appMinutes) && appMinutes > 0 ? appMinutes : 1) * 60 * 1000);
  const initialDelayMs = Number(process.env.BIOMETRIC_SYNC_INITIAL_DELAY_MS ?? 60 * 1000);

  const state: SchedulerState = {
    timer: null,
    appTimer: null,
    running: false,
    intervalMs,
    appIntervalMs,
    lastStartedAt: null,
    lastFinishedAt: null,
    nextRunAt: new Date(Date.now() + initialDelayMs),
  };
  g.__biometricScheduler = state;

  const first = setTimeout(() => {
    void tick(state);
    state.timer = setInterval(() => void tick(state), intervalMs);
    state.timer.unref?.();
  }, initialDelayMs);
  first.unref?.();

  if (appSyncEnabled()) {
    const firstApp = setTimeout(() => {
      void appTick(state);
      state.appTimer = setInterval(() => void appTick(state), appIntervalMs);
      state.appTimer.unref?.();
    }, initialDelayMs);
    firstApp.unref?.();
    console.log(`[app-sync] scheduler started: every ${Math.round(appIntervalMs / 60000)}min`);
  }

  console.log(`[biometric-sync] scheduler started: every ${Math.round(intervalMs / 60000)}min, first run in ${Math.round(initialDelayMs / 1000)}s`);
}
