/**
 * PUT    /api/performance/rating-scales/[id] — edit a band (HR only)
 * DELETE /api/performance/rating-scales/[id] — delete a band no goal set uses (HR only);
 *        a band already given to a goal set must be deactivated instead.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { checkPerformanceHrPermission } from '@/lib/performance/access';
import { findOverlap, ratingScaleSchema } from '@/lib/validations/ratingScale';
import { safeErrorMessage } from '@/lib/safeError';

type Ctx = { params: Promise<{ id: string }> };

async function hrScope(request: NextRequest) {
  const scope = getCompanyId(request);
  if ('error' in scope) return { error: scope.error };
  const permErr = await checkPerformanceHrPermission(request);
  if (permErr) return { error: permErr };
  return { companyId: scope.companyId };
}

export async function PUT(request: NextRequest, { params }: Ctx) {
  try {
    const s = await hrScope(request);
    if ('error' in s) return s.error;
    const id = Number((await params).id);

    const current = await prisma.ratingScale.findFirst({ where: { id, companyId: s.companyId } });
    if (!current) return NextResponse.json({ error: 'Rating band not found' }, { status: 404 });

    const parsed = ratingScaleSchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
    }
    const data = parsed.data;

    const others = await prisma.ratingScale.findMany({
      where: { companyId: s.companyId, NOT: { id } },
      select: { code: true, minScore: true, maxScore: true, isActive: true },
    });
    if (others.some((r) => r.code === data.code)) {
      return NextResponse.json({ error: `A band with code ${data.code} already exists` }, { status: 409 });
    }
    if (data.isActive) {
      const clash = findOverlap(
        data,
        others.filter((r) => r.isActive).map((r) => ({ code: r.code, minScore: Number(r.minScore), maxScore: Number(r.maxScore) })),
      );
      if (clash) return NextResponse.json({ error: `This score range overlaps band ${clash}` }, { status: 409 });
    }

    const row = await prisma.ratingScale.update({ where: { id }, data });
    return NextResponse.json(row);
  } catch (err) {
    console.error('[rating-scales] PUT failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Failed to update rating band') }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest, { params }: Ctx) {
  try {
    const s = await hrScope(request);
    if ('error' in s) return s.error;
    const id = Number((await params).id);

    const current = await prisma.ratingScale.findFirst({
      where: { id, companyId: s.companyId },
      include: { _count: { select: { goalSets: true } } },
    });
    if (!current) return NextResponse.json({ error: 'Rating band not found' }, { status: 404 });
    if (current._count.goalSets > 0) {
      return NextResponse.json({ error: `This band is already given to ${current._count.goalSets} goal set(s) — set it Inactive instead` }, { status: 409 });
    }
    await prisma.ratingScale.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[rating-scales] DELETE failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Failed to delete rating band') }, { status: 500 });
  }
}
