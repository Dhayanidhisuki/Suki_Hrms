/**
 * GET /api/masters/online-course-settings — the company's online course test
 *     defaults (Online Learning BRD §3 "Lesson and final test settings"); the
 *     confirmed defaults when nothing has been saved.
 * PUT — save them (HR / L&D). Each lesson can still override any value.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { learningAuth, isLearningHrOrAdmin, auditLearning } from '@/lib/learning/shared';
import { cleanSettings, resolveSettings } from '@/lib/learning/courseTest';
import { safeErrorMessage } from '@/lib/safeError';

export async function GET(request: NextRequest) {
  const auth = learningAuth(request);
  if ('error' in auth) return auth.error;
  const row = await prisma.onlineCourseSetting.findUnique({ where: { companyId: auth.companyId } });
  return NextResponse.json(resolveSettings(row as never, null));
}

export async function PUT(request: NextRequest) {
  try {
    const auth = learningAuth(request);
    if ('error' in auth) return auth.error;
    if (!(await isLearningHrOrAdmin(request))) return NextResponse.json({ error: 'HR / L&D admin only' }, { status: 403 });
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    // Form values arrive as strings / '' — '' on an optional number means "none".
    const raw = { ...body, shuffle: body.shuffle === true || body.shuffle === 'true' };
    const s = resolveSettings(cleanSettings(raw), null);
    if (body.questionsMode === 'RANDOM' && !s.randomCount) return NextResponse.json({ error: 'Give how many questions to ask at random' }, { status: 400 });
    const data = {
      requiredWatchPct: s.requiredWatchPct, questionsMode: s.questionsMode, randomCount: s.questionsMode === 'RANDOM' ? s.randomCount : null,
      shuffle: s.shuffle, passMarkPct: s.passMarkPct, attemptsAllowed: s.attemptsAllowed, timeLimitMinutes: s.timeLimitMinutes,
      screenExitLimit: s.screenExitLimit, showAnswers: s.showAnswers,
    };
    const before = await prisma.onlineCourseSetting.findUnique({ where: { companyId: auth.companyId } });
    const row = await prisma.onlineCourseSetting.upsert({ where: { companyId: auth.companyId }, create: { companyId: auth.companyId, ...data }, update: data });
    await auditLearning(auth.companyId, auth.actor, 'OnlineCourseSetting', row.id, before ? 'UPDATE' : 'CREATE', before, row);
    return NextResponse.json(resolveSettings(row as never, null));
  } catch (err) {
    console.error('[online-course-settings] PUT failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Could not save settings') }, { status: 500 });
  }
}
