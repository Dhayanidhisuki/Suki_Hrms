/**
 * POST /api/performance/kpi-library-packs — add a company role pack to the KPI
 * library (HR only). Body: { industry, role, description?, templateCode, kras: [{ code, name, category?,
 * weightage, kpis: [{ code, name, measurementType, unit, target, weightage, frequency, aggregation, dataSource? }] }] }
 * The pack then lists in Masters → Performance Setup → Industry → KPI library and
 * imports like a built-in pack.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { checkPerformanceHrPermission } from '@/lib/performance/access';
import { validatePack } from '@/lib/performance/libraryPacks';
import { safeErrorMessage } from '@/lib/safeError';

export async function POST(request: NextRequest) {
  try {
    const scope = getCompanyId(request);
    if ('error' in scope) return scope.error;
    const permErr = await checkPerformanceHrPermission(request);
    if (permErr) return permErr;
    const v = validatePack(await request.json().catch(() => null));
    if ('error' in v) return NextResponse.json({ error: v.error }, { status: 400 });
    const dup = await prisma.kpiLibraryPack.findFirst({ where: { companyId: scope.companyId, deletedAt: null, templateCode: v.data.templateCode }, select: { id: true } });
    if (dup) return NextResponse.json({ error: `Another pack already uses template code ${v.data.templateCode}` }, { status: 409 });
    const row = await prisma.kpiLibraryPack.create({
      data: {
        companyId: scope.companyId,
        industry: v.data.industry,
        role: v.data.role,
        description: v.data.description,
        templateCode: v.data.templateCode,
        definitionJson: JSON.stringify(v.data.kras),
        createdByUserId: Number(request.headers.get('x-user-id')) || null,
      },
    });
    return NextResponse.json({ id: row.id }, { status: 201 });
  } catch (err) {
    console.error('[kpi-library-packs] POST failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Failed to save the role pack') }, { status: 500 });
  }
}
