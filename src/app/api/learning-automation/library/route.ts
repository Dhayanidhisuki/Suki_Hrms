/**
 * GET  /api/learning-automation/library — Manufacturing / IT learning presets
 *      (level scale, skill tracks, mandatory trainings, hours target) plus what
 *      this company already has, and its departments for track mapping.
 * POST /api/learning-automation/library { industry, departmentMap, setHoursTarget } — import (HR / L&D admin).
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { learningAuth, isLearningHrOrAdmin, auditLearning } from '@/lib/learning/shared';
import { LEARNING_PRESETS, isLearningIndustry } from '@/lib/learning/industryLibrary';
import { importLearningPreset } from '@/lib/learning/automation';
import { safeErrorMessage } from '@/lib/safeError';

export async function GET(request: NextRequest) {
  const auth = learningAuth(request);
  if ('error' in auth) return auth.error;
  if (!(await isLearningHrOrAdmin(request))) return NextResponse.json({ error: 'HR / L&D admin only' }, { status: 403 });
  const { companyId } = auth;
  const codes = Object.values(LEARNING_PRESETS).flatMap((p) => [...p.tracks.flatMap((t) => t.skills.map((s) => s.code)), ...p.programs.map((x) => x.code)]);
  const [skills, programs, levels, departments, policy] = await Promise.all([
    prisma.skill.findMany({ where: { companyId, deletedAt: null, code: { in: codes } }, select: { code: true } }),
    prisma.trainingProgram.findMany({ where: { companyId, deletedAt: null, code: { in: codes } }, select: { code: true } }),
    prisma.skillLevel.findMany({ where: { companyId, deletedAt: null, isActive: true }, orderBy: { levelNumber: 'asc' }, select: { levelNumber: true, name: true } }),
    // Departments are a shared master in this build (no companyId column).
    prisma.department.findMany({ where: { deletedAt: null, isActive: true }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    prisma.trainingPolicy.findFirst({ where: { companyId, isActive: true, deletedAt: null }, orderBy: { id: 'desc' }, select: { name: true, minTrainingHoursPerYear: true } }),
  ]);
  const have = new Set([...skills.map((s) => s.code), ...programs.map((p) => p.code)]);
  return NextResponse.json({
    presets: Object.values(LEARNING_PRESETS).map((p) => ({
      ...p,
      tracks: p.tracks.map((t) => ({ ...t, imported: t.skills.filter((s) => have.has(s.code)).length })),
      programs: p.programs.map((x) => ({ ...x, imported: have.has(x.code) })),
    })),
    companyLevels: levels,
    departments,
    policy,
  });
}

export async function POST(request: NextRequest) {
  try {
    const auth = learningAuth(request);
    if ('error' in auth) return auth.error;
    if (!(await isLearningHrOrAdmin(request))) return NextResponse.json({ error: 'HR / L&D admin only' }, { status: 403 });
    const body = (await request.json().catch(() => ({}))) as { industry?: unknown; departmentMap?: Record<string, unknown>; setHoursTarget?: unknown };
    if (!isLearningIndustry(body.industry)) return NextResponse.json({ error: 'Choose Manufacturing or IT' }, { status: 400 });
    const map: Record<string, number | null> = {};
    for (const [k, v] of Object.entries(body.departmentMap ?? {})) map[k] = v ? Number(v) || null : null;
    // Only existing departments may be used.
    const ids = Object.values(map).filter((v): v is number => v != null);
    if (ids.length) {
      const ok = await prisma.department.count({ where: { deletedAt: null, id: { in: ids } } });
      if (ok !== new Set(ids).size) return NextResponse.json({ error: 'Unknown department' }, { status: 400 });
    }
    const result = await importLearningPreset(auth.companyId, body.industry, { departmentMap: map, setHoursTarget: body.setHoursTarget === true });
    await auditLearning(auth.companyId, auth.actor, 'LearningPreset', null, 'IMPORT', null, result, `${body.industry} learning preset imported`);
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    console.error('[learning-automation/library] POST failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Import failed') }, { status: 500 });
  }
}
