/**
 * Auto-assign for skill gaps (Masters → Learning → Training Catalogue → Auto-assign).
 * GET → { enabled, dueDays, mode }
 * PUT { enabled, dueDays, mode } — HR / admin. Switching on runs one pass straight away
 *     and returns what it assigned ({ ran: { online, classroom, noTraining } }).
 * Engine: src/lib/learning/skillGaps.ts.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { learningAuth, isLearningHrOrAdmin, auditLearning } from '@/lib/learning/shared';
import { autoAssignForGaps, autoAssignSettings } from '@/lib/learning/skillGaps';
import { safeErrorMessage } from '@/lib/safeError';

export async function GET(request: NextRequest) {
  const auth = learningAuth(request);
  if ('error' in auth) return auth.error;
  return NextResponse.json(await autoAssignSettings(auth.companyId));
}

export async function PUT(request: NextRequest) {
  try {
    const auth = learningAuth(request);
    if ('error' in auth) return auth.error;
    if (!(await isLearningHrOrAdmin(request))) return NextResponse.json({ error: 'HR / admin only' }, { status: 403 });
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const enabled = b.enabled === true || b.enabled === 'true';
    const dueDays = Number(b.dueDays);
    if (!Number.isInteger(dueDays) || dueDays < 1 || dueDays > 365) return NextResponse.json({ error: 'Due in 1–365 days' }, { status: 400 });
    const mode = b.mode === 'BOTH' ? 'BOTH' : 'ONLINE';
    const before = await autoAssignSettings(auth.companyId);
    const data = { autoAssignEnabled: enabled, autoAssignDueDays: dueDays, autoAssignMode: mode };
    await prisma.onlineCourseSetting.upsert({ where: { companyId: auth.companyId }, create: { companyId: auth.companyId, ...data }, update: data });
    await auditLearning(auth.companyId, auth.actor, 'OnlineCourseSetting', null, 'AUTO_ASSIGN', before, { enabled, dueDays, mode });
    const ran = enabled ? await autoAssignForGaps(auth.companyId) : null;
    return NextResponse.json({ enabled, dueDays, mode, ran });
  } catch (err) {
    console.error('[learning-auto-assign] PUT failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Could not save') }, { status: 500 });
  }
}
