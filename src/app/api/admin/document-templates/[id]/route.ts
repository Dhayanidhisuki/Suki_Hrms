/**
 * PATCH  /api/admin/document-templates/[id] — activate/deactivate a version,
 *         or set/clear its effectiveTo.
 * DELETE /api/admin/document-templates/[id] — remove a version row and its
 *         stored file. The ACTIVE version cannot be deleted: deactivate it
 *         first so a document generated mid-request never loses its base.
 */

import { NextRequest, NextResponse } from 'next/server';
import { unlink } from 'fs/promises';
import path from 'path';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';

async function findOwned(request: NextRequest, idParam: Promise<{ id: string }>) {
  const scope = getCompanyId(request);
  if ('error' in scope) return { error: scope.error };
  const id = Number((await idParam).id);
  if (!Number.isInteger(id)) {
    return { error: NextResponse.json({ error: 'Invalid id' }, { status: 400 }) };
  }
  const row = await prisma.documentTemplateFile.findFirst({
    where: { id, companyId: scope.companyId },
  });
  if (!row) {
    return { error: NextResponse.json({ error: 'Template not found' }, { status: 404 }) };
  }
  return { row };
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const permErr = await checkSpecificPermission(request, 'masters.org.edit');
  if (permErr) return permErr;
  const found = await findOwned(request, params);
  if ('error' in found) return found.error;

  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'JSON body required' }, { status: 400 });
  }

  const data: { isActive?: boolean; effectiveTo?: Date | null } = {};
  if (typeof body.isActive === 'boolean') data.isActive = body.isActive;
  if ('effectiveTo' in body) {
    data.effectiveTo = body.effectiveTo == null
      ? null
      : Number.isNaN(Date.parse(body.effectiveTo))
        ? undefined
        : new Date(body.effectiveTo);
  }
  if (data.effectiveTo === undefined) delete data.effectiveTo;
  if (Object.keys(data).length === 0) {
    return NextResponse.json({ error: 'Nothing to update' }, { status: 400 });
  }

  const record = await prisma.$transaction(async (tx) => {
    // One active version per docType: activating this row deactivates its
    // siblings, otherwise resolveDocumentTemplate's versionNo-desc order
    // would silently keep serving a newer active version.
    if (data.isActive === true) {
      await tx.documentTemplateFile.updateMany({
        where: {
          companyId: found.row.companyId,
          docType: found.row.docType,
          id: { not: found.row.id },
          isActive: true,
        },
        data: { isActive: false },
      });
    }
    return tx.documentTemplateFile.update({ where: { id: found.row.id }, data });
  });
  return NextResponse.json(record);
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const permErr = await checkSpecificPermission(request, 'masters.org.edit');
  if (permErr) return permErr;
  const found = await findOwned(request, params);
  if ('error' in found) return found.error;

  if (found.row.isActive) {
    return NextResponse.json(
      { error: 'The active version cannot be deleted — deactivate it first.' },
      { status: 409 },
    );
  }

  await prisma.documentTemplateFile.delete({ where: { id: found.row.id } });
  // Best-effort cleanup — a stranded file costs bytes, not correctness.
  await unlink(path.join(process.cwd(), 'uploads', found.row.filePath)).catch(() => {});
  return NextResponse.json({ ok: true });
}
