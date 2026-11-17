/**
 * PUT    /api/performance/kpi-library-packs/[id] — edit a company role pack (HR only).
 * DELETE /api/performance/kpi-library-packs/[id] — remove it from the library (HR only).
 * Neither touches KRAs / KPIs / templates already imported from it — those are
 * edited in their own masters.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { checkPerformanceHrPermission } from '@/lib/performance/access';
import { validatePack } from '@/lib/performance/libraryPacks';
import { safeErrorMessage } from '@/lib/safeError';

type Ctx = { params: Promise<{ id: string }> };

async function own(request: NextRequest, ctx: Ctx) {
  const scope = getCompanyId(request);
  if ('error' in scope) return { error: scope.error };
  const permErr = await checkPerformanceHrPermission(request);
  if (permErr) return { error: permErr };
  const id = Number((await ctx.params).id);
  const row = await prisma.kpiLibraryPack.findFirst({ where: { id, companyId: scope.companyId, deletedAt: null } });
  if (!row) return { error: NextResponse.json({ error: 'Role pack not found' }, { status: 404 }) };
  return { row, companyId: scope.companyId };
}

export async function PUT(request: NextRequest, ctx: Ctx) {
  try {
    const o = await own(request, ctx);
    if ('error' in o) return o.error;
    const v = validatePack(await request.json().catch(() => null));
    if ('error' in v) return NextResponse.json({ error: v.error }, { status: 400 });
    const dup = await prisma.kpiLibraryPack.findFirst({
      where: { companyId: o.companyId, deletedAt: null, templateCode: v.data.templateCode, NOT: { id: o.row.id } },
      select: { id: true },
    });
    if (dup) return NextResponse.json({ error: `Another pack already uses template code ${v.data.templateCode}` }, { status: 409 });
    await prisma.kpiLibraryPack.update({
      where: { id: o.row.id },
      data: {
        industry: v.data.industry, role: v.data.role, description: v.data.description,
        templateCode: v.data.templateCode, definitionJson: JSON.stringify(v.data.kras),
      },
    });
    return NextResponse.json({ id: o.row.id });
  } catch (err) {
    console.error('[kpi-library-packs/:id] PUT failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Failed to save the role pack') }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest, ctx: Ctx) {
  const o = await own(request, ctx);
  if ('error' in o) return o.error;
  await prisma.kpiLibraryPack.update({ where: { id: o.row.id }, data: { deletedAt: new Date() } });
  return NextResponse.json({ ok: true });
}
