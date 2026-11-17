/**
 * GET  /api/learning-automation/plan-needs — approved training needs not yet
 *      planned, grouped by training program (one future plan line each).
 * POST /api/learning-automation/plan-needs { planId, plannedMonth, programIds? }
 *      Adds them as lines to a Draft / Returned yearly plan; the needs become PLANNED.
 */

import { NextRequest, NextResponse } from 'next/server';
import { learningAuth, isLearningHrOrAdmin, auditLearning } from '@/lib/learning/shared';
import { addNeedsToPlan, approvedUnplannedNeeds } from '@/lib/learning/automation';
import { safeErrorMessage } from '@/lib/safeError';

export async function GET(request: NextRequest) {
  const auth = learningAuth(request);
  if ('error' in auth) return auth.error;
  if (!(await isLearningHrOrAdmin(request))) return NextResponse.json({ error: 'HR / L&D admin only' }, { status: 403 });
  const groups = await approvedUnplannedNeeds(auth.companyId);
  return NextResponse.json({
    data: groups.map((g) => ({ programId: g.program.id, programName: g.program.name, needs: g.needIds.length, employees: g.employeeIds.length, mandatory: g.mandatory, high: g.high })),
  });
}

export async function POST(request: NextRequest) {
  try {
    const auth = learningAuth(request);
    if ('error' in auth) return auth.error;
    if (!(await isLearningHrOrAdmin(request))) return NextResponse.json({ error: 'HR / L&D admin only' }, { status: 403 });
    const body = (await request.json().catch(() => ({}))) as { planId?: unknown; plannedMonth?: unknown; programIds?: unknown };
    const planId = Number(body.planId);
    const month = Number(body.plannedMonth);
    if (!Number.isInteger(planId) || !Number.isInteger(month) || month < 1 || month > 12) {
      return NextResponse.json({ error: 'Choose a plan and a month' }, { status: 400 });
    }
    const programIds = Array.isArray(body.programIds) ? body.programIds.map(Number).filter(Number.isInteger) : null;
    const result = await addNeedsToPlan(auth.companyId, planId, month, programIds);
    if ('error' in result) return NextResponse.json({ error: result.error }, { status: 409 });
    await auditLearning(auth.companyId, auth.actor, 'TrainingPlan', planId, 'ADD_NEEDS', null, result, 'Approved training needs added as plan lines');
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    console.error('[learning-automation/plan-needs] failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Could not add needs to the plan') }, { status: 500 });
  }
}
