/**
 * GET /api/learning-automation/coverage?departmentId=&qualifiedLevel=3&trainerLevel=4&target=3
 * Cross-training coverage: per skill, how many people are qualified (level ≥
 * qualifiedLevel) and how many can train, against the target — flags single
 * points of failure and skills with no in-house trainer. HR / L&D admin for any
 * department; a reporting manager for their own direct reports.
 */

import { NextRequest, NextResponse } from 'next/server';
import { learningAuth, isLearningHrOrAdmin, callerEmployeeId } from '@/lib/learning/shared';
import { skillCoverage } from '@/lib/learning/automation';

export async function GET(request: NextRequest) {
  const auth = learningAuth(request);
  if ('error' in auth) return auth.error;
  // HR / L&D see the whole company (or a department); a reporting manager sees their direct reports.
  const isHr = await isLearningHrOrAdmin(request);
  const me = isHr ? null : await callerEmployeeId(auth.companyId, auth.actor);
  if (!isHr && !me) return NextResponse.json({ error: 'No linked employee record' }, { status: 403 });
  const sp = request.nextUrl.searchParams;
  const n = (k: string, d: number) => { const v = Number(sp.get(k)); return Number.isInteger(v) && v > 0 ? v : d; };
  const result = await skillCoverage(auth.companyId, {
    departmentId: sp.get('departmentId') ? Number(sp.get('departmentId')) || null : null,
    qualifiedLevel: n('qualifiedLevel', 3),
    trainerLevel: n('trainerLevel', 4),
    target: n('target', 3),
    ...(isHr ? {} : { teamOfEmployeeId: me }),
  });
  return NextResponse.json(result);
}
