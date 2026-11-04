/**
 * GET  /api/platform/document/types           — list document types (platform.document.view)
 *      ?appliesToEntity=EMPLOYEE  ?includeInactive=1
 * POST /api/platform/document/types           — create a type (platform.document.admin)
 */

import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { pdocTypeCreateSchema } from '@/lib/validations/platform-document';
import { audit } from '@/lib/platform/audit/service';
import { resolveDocumentActor } from '@/lib/platform/document/actor';
import { joiningCodes } from '@/lib/platform/document/joiningSync';
import { resolveCode } from '@/lib/recruitment/auto-code';

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'platform.document.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const appliesToEntity = request.nextUrl.searchParams.get('appliesToEntity');
  const businessCategory = request.nextUrl.searchParams.get('businessCategory');
  const includeInactive = request.nextUrl.searchParams.get('includeInactive') === '1';
  const data = await prisma.platformDocumentType.findMany({
    where: {
      companyId: scope.companyId,
      ...(appliesToEntity ? { appliesToEntity: appliesToEntity.toUpperCase() } : {}),
      ...(businessCategory ? { businessCategory: businessCategory.toUpperCase() } : {}),
      ...(includeInactive ? {} : { isActive: true }),
    },
    orderBy: [{ appliesToEntity: 'asc' }, { code: 'asc' }],
  });
  // Joining Documents (Masters) have a type here only so uploads can be stored; flag them so screens can leave them out.
  const joining = await joiningCodes();
  const filed = await prisma.platformDocument.groupBy({
    by: ['documentTypeId'],
    where: { companyId: scope.companyId, documentTypeId: { in: data.map((t) => t.id) } },
    _count: { _all: true },
  });
  const filedBy = new Map(filed.map((g) => [g.documentTypeId, g._count._all]));
  return NextResponse.json({
    data: data.map((t) => ({ ...t, fromJoining: joining.has(t.code), documentCount: filedBy.get(t.id) ?? 0 })),
  });
}

export async function POST(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'platform.document.admin');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  // A typed code is kept unless this company already has it; a blank one gets
  // the next DT### (a series apart from the Joining Documents' DOC…).
  const body = await request.json().catch(() => null);
  const resolved = await resolveCode('platformDocumentType', 'code', 'DT', body?.code, { companyId: scope.companyId });
  if ('error' in resolved) return NextResponse.json({ error: resolved.error }, { status: 409 });

  const parsed = pdocTypeCreateSchema.safeParse(body && { ...body, code: resolved.code });
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  try {
    const created = await prisma.platformDocumentType.create({
      data: { companyId: scope.companyId, ...parsed.data },
    });
    const { actor } = await resolveDocumentActor(request, scope.companyId);
    await audit({ companyId: scope.companyId, entityType: 'PlatformDocumentType', entityId: created.id, entityRef: created.code, action: 'CREATE', actor, after: created });
    return NextResponse.json(created, { status: 201 });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      return NextResponse.json({ error: `Document type ${parsed.data.code} already exists` }, { status: 409 });
    }
    console.error('[platform/document/types] create failed:', err);
    return NextResponse.json({ error: 'Could not create document type' }, { status: 500 });
  }
}
