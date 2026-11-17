/**
 * GET  /api/performance/rating-scales        — active rating bands for this company
 *      ?all=1                                 — inactive bands too (setup screen)
 * POST /api/performance/rating-scales        — add a band (HR only)
 *
 * BRD §21 configurable scale, Q4. Bands sit on the achievement % scale the
 * final score uses (0-120 by default), and active bands may not overlap.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { checkPerformanceHrPermission, resolveActor } from '@/lib/performance/access';
import { findOverlap, ratingScaleSchema } from '@/lib/validations/ratingScale';
import { safeErrorMessage } from '@/lib/safeError';

export async function GET(request: NextRequest) {
  try {
    const scope = getCompanyId(request);
    if ('error' in scope) return scope.error;
    const actor = await resolveActor(request, scope.companyId);
    if (!actor) return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });

    const all = request.nextUrl.searchParams.get('all') === '1' && actor.isHr;
    const rows = await prisma.ratingScale.findMany({
      where: { companyId: scope.companyId, ...(all ? {} : { isActive: true }) },
      include: { _count: { select: { goalSets: true } } },
      orderBy: [{ sortOrder: 'asc' }, { minScore: 'desc' }],
    });
    return NextResponse.json({ data: rows });
  } catch (err) {
    console.error('[rating-scales] GET failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Failed to load rating scales') }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const scope = getCompanyId(request);
    if ('error' in scope) return scope.error;
    const permErr = await checkPerformanceHrPermission(request);
    if (permErr) return permErr;

    const parsed = ratingScaleSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
    }
    const data = parsed.data;

    const existing = await prisma.ratingScale.findMany({
      where: { companyId: scope.companyId },
      select: { code: true, minScore: true, maxScore: true, isActive: true },
    });
    if (existing.some((r) => r.code === data.code)) {
      return NextResponse.json({ error: `A band with code ${data.code} already exists` }, { status: 409 });
    }
    if (data.isActive) {
      const clash = findOverlap(
        data,
        existing.filter((r) => r.isActive).map((r) => ({ code: r.code, minScore: Number(r.minScore), maxScore: Number(r.maxScore) })),
      );
      if (clash) return NextResponse.json({ error: `This score range overlaps band ${clash}` }, { status: 409 });
    }

    const row = await prisma.ratingScale.create({ data: { companyId: scope.companyId, ...data } });
    return NextResponse.json(row, { status: 201 });
  } catch (err) {
    console.error('[rating-scales] POST failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Failed to create rating band') }, { status: 500 });
  }
}
