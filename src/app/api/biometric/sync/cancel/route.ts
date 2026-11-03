/**
 * POST /api/biometric/sync/cancel  { runId, source: 'biometric' | 'bio+app' }
 *      — stop a manual Sync Now that is still running. The run is marked
 *        'cancelling'; the sync stops between day records within a few
 *        seconds and records itself as 'cancelled' (see src/lib/syncCancel.ts).
 *        Days merged before the cancel are kept. A run left 'running' by a
 *        server restart (older than 30 min) is closed as cancelled at once.
 *        Automatic (scheduled) runs can't be cancelled here.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { IN_PROGRESS_STATUSES, SYNC_CANCELLED, SYNC_CANCELLING } from '@/lib/syncCancel';

const RUNNING_STALE_MS = 30 * 60 * 1000;
const bodySchema = z.object({ runId: z.number().int().positive(), source: z.enum(['biometric', 'bio+app']) });

export async function POST(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'workforce.biometric.edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }
  const { runId, source } = parsed.data;

  const where = { id: runId, companyId: scope.companyId };
  const select = { id: true, trigger: true, status: true, startedAt: true } as const;
  const run =
    source === 'bio+app'
      ? await prisma.attendanceSyncRun.findFirst({ where, select })
      : await prisma.biometricSyncRun.findFirst({ where, select });
  if (!run) return NextResponse.json({ error: 'Sync run not found' }, { status: 404 });
  if (run.trigger !== 'manual') {
    return NextResponse.json({ error: 'Only a manual Sync Now can be cancelled — the automatic sync finishes on its own.' }, { status: 409 });
  }
  if (!IN_PROGRESS_STATUSES.includes(run.status)) {
    return NextResponse.json({ error: `This sync has already finished (${run.status}).` }, { status: 409 });
  }

  const stale = Date.now() - run.startedAt.getTime() > RUNNING_STALE_MS;
  const data = stale
    ? { status: SYNC_CANCELLED, error: 'Closed as cancelled — the run stopped without finishing (server restart).', finishedAt: new Date() }
    : { status: SYNC_CANCELLING };
  if (source === 'bio+app') await prisma.attendanceSyncRun.update({ where: { id: run.id }, data });
  else await prisma.biometricSyncRun.update({ where: { id: run.id }, data });

  return NextResponse.json({ status: data.status });
}
