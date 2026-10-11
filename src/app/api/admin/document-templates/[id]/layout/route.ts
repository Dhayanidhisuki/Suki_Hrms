/**
 * GET /api/admin/document-templates/[id]/layout — saved value-cell layout of
 *     one template version (null until the admin saves one).
 * PUT /api/admin/document-templates/[id]/layout — validate + save the layout
 *     drawn in the visual editor ({ layout } or { layout: null } to clear).
 *
 * Company-scoped via getCompanyId(); the layout is re-validated server-side
 * against the doc type's field catalog — the client is never trusted.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { LAYOUT_FIELDS, parseLayout } from '@/lib/document-template-layout';

async function findOwned(request: NextRequest, idParam: Promise<{ id: string }>) {
  const scope = getCompanyId(request);
  if ('error' in scope) return { error: scope.error };
  const id = Number((await idParam).id);
  if (!Number.isInteger(id)) return { error: NextResponse.json({ error: 'Invalid id' }, { status: 400 }) };
  const row = await prisma.documentTemplateFile.findFirst({
    where: { id, companyId: scope.companyId },
    select: { id: true, docType: true, layoutJson: true },
  });
  if (!row) return { error: NextResponse.json({ error: 'Template not found' }, { status: 404 }) };
  return { row };
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkSpecificPermission(request, 'masters.org.view');
  if (permErr) return permErr;
  const found = await findOwned(request, params);
  if ('error' in found) return found.error;
  return NextResponse.json({
    docType: found.row.docType,
    layout: parseLayout(found.row.layoutJson, found.row.docType),
    fields: LAYOUT_FIELDS[found.row.docType] ?? [],
  });
}

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkSpecificPermission(request, 'masters.org.edit');
  if (permErr) return permErr;
  const found = await findOwned(request, params);
  if ('error' in found) return found.error;
  if (!LAYOUT_FIELDS[found.row.docType]) {
    return NextResponse.json({ error: 'This document type does not support a custom layout yet' }, { status: 400 });
  }

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object' || !('layout' in body)) {
    return NextResponse.json({ error: 'JSON body with "layout" required' }, { status: 400 });
  }

  let layoutJson: string | null = null;
  if (body.layout !== null) {
    const layout = parseLayout(body.layout, found.row.docType);
    if (!layout) return NextResponse.json({ error: 'Invalid layout' }, { status: 400 });
    layoutJson = JSON.stringify(layout);
  }
  await prisma.documentTemplateFile.update({ where: { id: found.row.id }, data: { layoutJson } });
  return NextResponse.json({ ok: true });
}
