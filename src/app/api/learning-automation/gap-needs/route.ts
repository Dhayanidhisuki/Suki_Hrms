/**
 * POST /api/learning-automation/gap-needs { items: [{ employeeId, itemType, itemId, currentLevelId, requiredLevelId, gap }] }
 * Turns skill-matrix gaps (the rows the Skill Matrix screen shows) into
 * SUBMITTED training needs, picking the training program linked to the skill.
 * HR / L&D admin for anyone; a reporting manager only for their own reports.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { learningAuth, isLearningHrOrAdmin, callerEmployeeId, auditLearning } from '@/lib/learning/shared';
import { createGapNeeds, type GapItem } from '@/lib/learning/automation';
import { safeErrorMessage } from '@/lib/safeError';

export async function POST(request: NextRequest) {
  try {
    const auth = learningAuth(request);
    if ('error' in auth) return auth.error;
    const { companyId, actor } = auth;
    const body = (await request.json().catch(() => ({}))) as { items?: unknown };
    const items = (Array.isArray(body.items) ? body.items : []).map((r) => r as Partial<GapItem>).filter((r): r is GapItem =>
      Number.isInteger(r.employeeId) && Number.isInteger(r.itemId) && (r.itemType === 'SKILL' || r.itemType === 'COMPETENCY')
      && Number.isInteger(r.requiredLevelId) && typeof r.gap === 'number');
    if (items.length === 0) return NextResponse.json({ error: 'No gaps to turn into training needs' }, { status: 400 });
    if (items.length > 2000) return NextResponse.json({ error: 'Too many rows at once — filter the matrix first' }, { status: 400 });

    if (!(await isLearningHrOrAdmin(request))) {
      const me = await callerEmployeeId(companyId, actor);
      const ids = [...new Set(items.map((i) => i.employeeId))];
      const mine = me ? await prisma.employee.count({ where: { companyId, id: { in: ids }, reportingManagerId: me } }) : 0;
      if (mine !== ids.length) return NextResponse.json({ error: 'You can only raise training needs for your own team' }, { status: 403 });
    }
    const result = await createGapNeeds(companyId, items);
    await auditLearning(companyId, actor, 'TrainingNeedRequest', null, 'GAP_IMPORT', null, result, 'Training needs created from skill-matrix gaps');
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    console.error('[learning-automation/gap-needs] failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Could not create training needs') }, { status: 500 });
  }
}
