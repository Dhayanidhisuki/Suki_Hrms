/**
 * Performance Link master (Masters → Learning, Phase 7): appraisal KPI / competency → skill level.
 * GET → { links, kpis: [{code,name,kra}], competencies: [{code,name}], skills, levels }
 * PUT { links: [{ sourceType, sourceCode, skillId, levelId }] } — replaces the company's list. HR / admin only.
 * What a link does: src/lib/learning/performanceLink.ts.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { learningAuth, isLearningHrOrAdmin, auditLearning } from '@/lib/learning/shared';
import { cleanLinks } from '@/lib/learning/performanceLink';
import { safeErrorMessage } from '@/lib/safeError';

export async function GET(request: NextRequest) {
  const auth = learningAuth(request);
  if ('error' in auth) return auth.error;
  const companyId = auth.companyId;
  const [links, kpis, comps, skills, levels] = await Promise.all([
    prisma.learningPerformanceLink.findMany({ where: { companyId }, orderBy: [{ sourceType: 'asc' }, { sourceCode: 'asc' }], select: { id: true, sourceType: true, sourceCode: true, skillId: true, levelId: true } }),
    prisma.kpi.findMany({ where: { companyId, status: 'ACTIVE' }, orderBy: { code: 'asc' }, select: { code: true, name: true, kra: { select: { name: true } } } }),
    prisma.performanceCompetency.findMany({ where: { cycle: { companyId } }, orderBy: [{ code: 'asc' }, { updatedAt: 'desc' }], select: { code: true, name: true } }),
    prisma.skill.findMany({ where: { companyId, deletedAt: null, isActive: true }, orderBy: { name: 'asc' }, select: { id: true, name: true } }),
    prisma.skillLevel.findMany({ where: { companyId, deletedAt: null, isActive: true }, orderBy: { levelNumber: 'asc' }, select: { id: true, levelNumber: true, name: true } }),
  ]);
  // Competencies live per appraisal cycle — one row per code (latest name).
  const competencies = [...new Map(comps.map((c) => [c.code.toLowerCase(), c])).values()];
  return NextResponse.json({ links, kpis: kpis.map((k) => ({ code: k.code, name: k.name, kra: k.kra?.name ?? null })), competencies, skills, levels });
}

export async function PUT(request: NextRequest) {
  try {
    const auth = learningAuth(request);
    if ('error' in auth) return auth.error;
    if (!(await isLearningHrOrAdmin(request))) return NextResponse.json({ error: 'HR / admin only' }, { status: 403 });
    const companyId = auth.companyId;
    const body = (await request.json().catch(() => ({}))) as { links?: unknown };
    const [skills, levels] = await Promise.all([
      prisma.skill.findMany({ where: { companyId, deletedAt: null }, select: { id: true } }),
      prisma.skillLevel.findMany({ where: { companyId, deletedAt: null }, select: { id: true } }),
    ]);
    const clean = cleanLinks(body.links ?? [], new Set(skills.map((s) => s.id)), new Set(levels.map((l) => l.id)));
    if ('error' in clean) return NextResponse.json({ error: clean.error }, { status: 400 });
    const before = await prisma.learningPerformanceLink.findMany({ where: { companyId } });
    await prisma.$transaction([
      prisma.learningPerformanceLink.deleteMany({ where: { companyId } }),
      prisma.learningPerformanceLink.createMany({ data: clean.links.map((l) => ({ companyId, ...l })) }),
    ]);
    await auditLearning(companyId, auth.actor, 'LearningPerformanceLink', null, 'REPLACE', before, clean.links);
    return NextResponse.json({ links: clean.links });
  } catch (err) {
    console.error('[learning-performance-links] PUT failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Could not save the links') }, { status: 500 });
  }
}
