/**
 * Score Bands master (Masters → Learning): test score % → skill level reached.
 * GET  → { levels, skills, bands: [{ skillId|null, minScore, levelId }] }
 * PUT  { skillId: number | null, bands: [{ minScore, levelId }] } — replaces the bands of
 *      that scope (null = company default; a skill's own list replaces the default for it;
 *      an empty list removes the skill's override). HR / admin only.
 * Rules: src/lib/learning/skillRules.ts.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { learningAuth, isLearningHrOrAdmin, auditLearning } from '@/lib/learning/shared';
import { cleanBands } from '@/lib/learning/skillRules';
import { safeErrorMessage } from '@/lib/safeError';

export async function GET(request: NextRequest) {
  const auth = learningAuth(request);
  if ('error' in auth) return auth.error;
  const [levels, skills, bands] = await Promise.all([
    prisma.skillLevel.findMany({ where: { companyId: auth.companyId, deletedAt: null, isActive: true }, orderBy: { levelNumber: 'asc' }, select: { id: true, levelNumber: true, name: true } }),
    prisma.skill.findMany({ where: { companyId: auth.companyId, deletedAt: null, isActive: true }, orderBy: { name: 'asc' }, select: { id: true, name: true, category: true } }),
    prisma.learningScoreBand.findMany({ where: { companyId: auth.companyId }, orderBy: [{ skillId: 'asc' }, { minScore: 'desc' }], select: { skillId: true, minScore: true, levelId: true } }),
  ]);
  return NextResponse.json({ levels, skills, bands: bands.map((b) => ({ ...b, minScore: Number(b.minScore) })) });
}

export async function PUT(request: NextRequest) {
  try {
    const auth = learningAuth(request);
    if ('error' in auth) return auth.error;
    if (!(await isLearningHrOrAdmin(request))) return NextResponse.json({ error: 'HR / admin only' }, { status: 403 });
    const body = (await request.json().catch(() => ({}))) as { skillId?: unknown; bands?: unknown };
    const skillId = body.skillId == null || body.skillId === '' ? null : Number(body.skillId);
    if (skillId != null) {
      const ok = await prisma.skill.findFirst({ where: { id: skillId, companyId: auth.companyId, deletedAt: null }, select: { id: true } });
      if (!ok) return NextResponse.json({ error: 'Skill not found' }, { status: 404 });
    }
    const levels = await prisma.skillLevel.findMany({ where: { companyId: auth.companyId, deletedAt: null, isActive: true }, select: { id: true, levelNumber: true, name: true } });
    const clean = cleanBands(body.bands ?? [], levels);
    if ('error' in clean) return NextResponse.json({ error: clean.error }, { status: 400 });
    const before = await prisma.learningScoreBand.findMany({ where: { companyId: auth.companyId, skillId } });
    await prisma.$transaction([
      prisma.learningScoreBand.deleteMany({ where: { companyId: auth.companyId, skillId } }),
      prisma.learningScoreBand.createMany({ data: clean.bands.map((b) => ({ companyId: auth.companyId, skillId, minScore: b.minScore, levelId: b.levelId })) }),
    ]);
    await auditLearning(auth.companyId, auth.actor, 'LearningScoreBand', skillId, 'REPLACE', before, clean.bands);
    return NextResponse.json({ skillId, bands: clean.bands });
  } catch (err) {
    console.error('[learning-score-bands] PUT failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Could not save the bands') }, { status: 500 });
  }
}
