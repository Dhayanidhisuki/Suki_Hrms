/**
 * GET  /api/biometric/sync
 *      — sync status for the Biometric page: whether the device API is
 *        configured, scheduler timing, the last 10 runs, and the device
 *        user IDs from the latest run that matched no employee.
 * GET  /api/biometric/sync?test=1
 *      — one probe request to the device API; returns ok/httpStatus/ms and
 *        a human-readable reason on failure (ECONNREFUSED, timeout, ...).
 * POST /api/biometric/sync  { startDate: 'YYYY-MM-DD', endDate: 'YYYY-MM-DD' }
 *      — run the sync now for that range (max 366 days), e.g. a month
 *        catch-up before payroll. Same code path as the scheduled job: with
 *        app sync on (ESSL_SYNC_ENABLED) that is the combined run — device +
 *        app punches, merged with web punches as first in / last out;
 *        otherwise the device-only sync. Answers 202 at once and runs in the
 *        background (the result appears in GET's runs); 409 while a sync is
 *        already running.
 */

import { NextRequest, NextResponse, after } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { biometricApiConfigured, testDeviceConnection } from '@/lib/biometricApi';
import { runBiometricSync } from '@/lib/biometricSync';
import { getSchedulerState } from '@/lib/biometricScheduler';
import { appSyncEnabled } from '@/lib/appAttendanceDb';
import { runAppSync } from '@/lib/appAttendanceSync';
import { IN_PROGRESS_STATUSES } from '@/lib/syncCancel';

const RUNNING_STALE_MS = 30 * 60 * 1000;

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD expected');
const syncSchema = z.object({ startDate: isoDate, endDate: isoDate });

function parseUtc(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'workforce.biometric.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  // ?test=1 — probe the device API once (no DB writes) and report exactly
  // why it can/can't be reached. Backs the page's "Test connection" button.
  if (new URL(request.url).searchParams.get('test') === '1') {
    return NextResponse.json(await testDeviceConnection());
  }

  // With app sync on, the scheduled and manual runs are the combined Bio + App runs (AttendanceSyncRun),
  // so they belong in the history and the Last Sync card alongside any device-only runs.
  const [bioRuns, combinedRuns] = await Promise.all([
    prisma.biometricSyncRun.findMany({ where: { companyId: scope.companyId }, orderBy: { startedAt: 'desc' }, take: 10 }),
    appSyncEnabled()
      ? prisma.attendanceSyncRun.findMany({ where: { companyId: scope.companyId }, orderBy: { startedAt: 'desc' }, take: 10 })
      : Promise.resolve([]),
  ]);
  const runs = [
    ...bioRuns.map((r) => ({ ...r, source: 'biometric' })),
    ...combinedRuns.map((r) => ({ ...r, source: 'bio+app' })),
  ]
    .sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime())
    .slice(0, 10);
  const latestSuccess = runs.find((r) => r.status === 'success');
  const scheduler = getSchedulerState();

  return NextResponse.json({
    configured: biometricApiConfigured(),
    apiUrl: (process.env.BIOMETRIC_SOURCE === 'matrix-api' ? process.env.MATRIX_API_URL : process.env.BIOMETRIC_API_URL) ?? null, // host only, never the key
    scheduler: scheduler
      ? {
          intervalHours: scheduler.intervalMs / 3600000,
          running: scheduler.running,
          lastStartedAt: scheduler.lastStartedAt,
          lastFinishedAt: scheduler.lastFinishedAt,
          nextRunAt: scheduler.nextRunAt,
        }
      : null,
    runs: runs.map((r) => ({ ...r, unmatchedUserIds: undefined })),
    unmatched: latestSuccess?.unmatchedUserIds ? JSON.parse(latestSuccess.unmatchedUserIds) : [],
  });
}

export async function POST(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'workforce.biometric.edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const combined = appSyncEnabled();
  if (!combined && !biometricApiConfigured()) {
    const missing = process.env.BIOMETRIC_SOURCE === 'matrix-api' ? 'MATRIX_API_URL / MATRIX_API_USER / MATRIX_API_PASSWORD' : 'BIOMETRIC_API_URL / BIOMETRIC_API_KEY';
    return NextResponse.json({ error: `Biometric device API is not configured on the server (${missing}).` }, { status: 503 });
  }

  const parsed = syncSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }
  const rangeStart = parseUtc(parsed.data.startDate);
  const rangeEnd = parseUtc(parsed.data.endDate);
  if (rangeEnd < rangeStart) {
    return NextResponse.json({ error: 'endDate must be on or after startDate' }, { status: 400 });
  }
  const spanDays = (rangeEnd.getTime() - rangeStart.getTime()) / 86400000 + 1;
  if (spanDays > 366) {
    return NextResponse.json({ error: 'Sync at most 366 days at a time' }, { status: 400 });
  }

  // One sync at a time per company. A run older than RUNNING_STALE_MS was cut short (server restart) and no longer counts.
  const since = new Date(Date.now() - RUNNING_STALE_MS);
  const running =
    (await prisma.attendanceSyncRun.findFirst({ where: { companyId: scope.companyId, status: { in: IN_PROGRESS_STATUSES }, startedAt: { gte: since } }, orderBy: { startedAt: 'desc' }, select: { startedAt: true } })) ??
    (await prisma.biometricSyncRun.findFirst({ where: { companyId: scope.companyId, status: { in: IN_PROGRESS_STATUSES }, startedAt: { gte: since } }, orderBy: { startedAt: 'desc' }, select: { startedAt: true } }));
  if (running) {
    return NextResponse.json({ error: `A sync is already running (started ${running.startedAt.toISOString()}). Wait for it to finish.`, startedAt: running.startedAt }, { status: 409 });
  }

  // A multi-week range takes longer than the reverse proxy waits for a response (the page then got an HTML
  // error page, "Unexpected token '<'"). Run it after the response; the page polls GET for the result.
  const userId = Number(request.headers.get('x-user-id')) || null;
  const companyId = scope.companyId;
  after(async () => {
    try {
      if (combined) {
        await runAppSync({ companyId, rangeStart, rangeEnd, trigger: 'manual', triggeredByUserId: userId, biometricSource: 'auto' });
      } else {
        await runBiometricSync({ companyId, rangeStart, rangeEnd, trigger: 'manual', triggeredByUserId: userId });
      }
    } catch (err) {
      console.error('[sync-now] background run crashed', err);
    }
  });

  return NextResponse.json({ started: true, combined, startedAt: new Date(), rangeStart, rangeEnd }, { status: 202 });
}
