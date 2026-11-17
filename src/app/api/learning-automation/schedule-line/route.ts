/**
 * POST /api/learning-automation/schedule-line { lineId, scheduledDate, startTime?, endTime?, trainerId?, venueId? }
 * Creates the training session for an approved yearly-plan line and nominates
 * its target employees (Approved — they came from approved needs).
 */

import { NextRequest, NextResponse } from 'next/server';
import { learningAuth, isLearningHrOrAdmin, auditLearning } from '@/lib/learning/shared';
import { scheduleFromPlanLine } from '@/lib/learning/automation';
import { safeErrorMessage } from '@/lib/safeError';

const TIME = /^\d{2}:\d{2}$/;

export async function POST(request: NextRequest) {
  try {
    const auth = learningAuth(request);
    if ('error' in auth) return auth.error;
    if (!(await isLearningHrOrAdmin(request))) return NextResponse.json({ error: 'HR / L&D admin only' }, { status: 403 });
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const lineId = Number(body.lineId);
    const date = new Date(String(body.scheduledDate ?? ''));
    if (!Number.isInteger(lineId) || Number.isNaN(date.getTime())) return NextResponse.json({ error: 'Plan line and date are required' }, { status: 400 });
    const startTime = typeof body.startTime === 'string' && TIME.test(body.startTime) ? body.startTime : null;
    const endTime = typeof body.endTime === 'string' && TIME.test(body.endTime) ? body.endTime : null;
    const trainerId = body.trainerId ? Number(body.trainerId) || null : null;
    const venueId = body.venueId ? Number(body.venueId) || null : null;
    const result = await scheduleFromPlanLine(auth.companyId, lineId, { scheduledDate: date, startTime, endTime, trainerId, venueId, userId: auth.actor.userId });
    if ('error' in result) return NextResponse.json({ error: result.error }, { status: 409 });
    await auditLearning(auth.companyId, auth.actor, 'TrainingSchedule', result.scheduleId, 'FROM_PLAN_LINE', null, result, `Scheduled from plan line ${lineId}`);
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    console.error('[learning-automation/schedule-line] failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Could not schedule the session') }, { status: 500 });
  }
}
