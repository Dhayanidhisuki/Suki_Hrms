/**
 * POST /api/learning-automation/recert-needs { withinDays }
 * Certificates already expired or expiring within N days → REFRESHER training
 * needs (mandatory re-qualification). HR / L&D admin. The learning scheduler
 * runs the same check daily with 60 days.
 */

import { NextRequest, NextResponse } from 'next/server';
import { learningAuth, isLearningHrOrAdmin, auditLearning } from '@/lib/learning/shared';
import { createRecertNeeds } from '@/lib/learning/automation';
import { safeErrorMessage } from '@/lib/safeError';

export async function POST(request: NextRequest) {
  try {
    const auth = learningAuth(request);
    if ('error' in auth) return auth.error;
    if (!(await isLearningHrOrAdmin(request))) return NextResponse.json({ error: 'HR / L&D admin only' }, { status: 403 });
    const body = (await request.json().catch(() => ({}))) as { withinDays?: unknown };
    const days = Math.min(Math.max(Number(body.withinDays ?? 60) || 0, 0), 365);
    const result = await createRecertNeeds(auth.companyId, days);
    await auditLearning(auth.companyId, auth.actor, 'TrainingNeedRequest', null, 'RECERT_IMPORT', null, result, `Re-training needs for certificates expiring within ${days} days`);
    return NextResponse.json({ ...result, withinDays: days }, { status: 201 });
  } catch (err) {
    console.error('[learning-automation/recert-needs] failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Could not create re-training needs') }, { status: 500 });
  }
}
