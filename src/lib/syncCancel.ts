/**
 * Cancelling a manual sync (Biometric page → Sync in progress → Cancel).
 *
 * POST /api/biometric/sync/cancel sets the run's status to 'cancelling'; the
 * running sync (biometricSync / appAttendanceSync) polls for that between
 * day records, stops, finishes its bookkeeping for the days already merged
 * (monthly summaries) and records the run as 'cancelled'. Days merged before
 * the cancel stay merged — the next sync picks up the rest.
 */

export const SYNC_CANCELLING = 'cancelling';
export const SYNC_CANCELLED = 'cancelled';

/** Statuses that mean a run is still in progress (it may be winding down). */
export const IN_PROGRESS_STATUSES = ['running', SYNC_CANCELLING];

/**
 * A throttled "has someone asked this run to stop?" check — reads the run's
 * status at most once per `everyMs`, so a tight per-day loop costs one small
 * query every few seconds rather than one per row.
 */
export function cancelWatcher(readStatus: () => Promise<string | null | undefined>, everyMs = 3000) {
  let lastCheck = 0;
  let cancelled = false;
  return async (): Promise<boolean> => {
    if (cancelled) return true;
    const now = Date.now();
    if (now - lastCheck < everyMs) return false;
    lastCheck = now;
    cancelled = (await readStatus().catch(() => null)) === SYNC_CANCELLING;
    return cancelled;
  };
}
