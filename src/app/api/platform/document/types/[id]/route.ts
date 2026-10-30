/**
 * GET /api/platform/document/types/[id] — one type (platform.document.view)
 * PUT /api/platform/document/types/[id] — update a type (platform.document.admin). `code` is immutable.
 */

import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { pdocTypeUpdateSchema } from '@/lib/validations/platform-document';
import { audit } from '@/lib/platform/audit/service';
import { resolveDocumentActor } from '@/lib/platform/document/actor';
import { parseId } from '@/lib/platform/document/http';

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkSpecificPermission(request, 'platform.document.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const id = parseId((await params).id);
  if (!id) return NextResponse.json({ error: 'Invalid id' }, { status: 400 });

  const row = await prisma.platformDocumentType.findFirst({ where: { id, companyId: scope.companyId } });
  if (!row) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json(row);
}

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkSpecificPermission(request, 'platform.document.admin');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const id = parseId((await params).id);
  if (!id) return NextResponse.json({ error: 'Invalid id' }, { status: 400 });

  const raw = await request.json().catch(() => null);
  const parsed = pdocTypeUpdateSchema.safeParse(raw);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }
  // The schema fills in a default for every field the request leaves out (not mandatory, 5 MB, one file,
  // retention 8 years…). An update must change only what was sent, so keep just the keys present in the body.
  const sent = new Set(Object.keys((raw ?? {}) as Record<string, unknown>));
  const changes = Object.fromEntries(Object.entries(parsed.data).filter(([key]) => sent.has(key))) as typeof parsed.data;

  const before = await prisma.platformDocumentType.findFirst({ where: { id, companyId: scope.companyId } });
  if (!before) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  // Switching off a type the system files issued documents under would stop new payslips/letters being filed.
  if (changes.isActive === false && before.isActive && before.uploadMode === 'HR_ONLY') {
    const filed = await prisma.platformDocument.count({ where: { documentTypeId: id } });
    if (filed > 0) {
      return NextResponse.json(
        { error: `${before.name} is used by the system to file documents HR has issued (${filed} so far), so it cannot be switched off.`, protected: true },
        { status: 409 },
      );
    }
  }

  const merged = { ...before, ...changes };
  if (merged.verificationRequired && !merged.verifierRole) {
    return NextResponse.json({ error: 'verifierRole is required when verificationRequired is true' }, { status: 400 });
  }

  const updated = await prisma.platformDocumentType.update({ where: { id: before.id }, data: changes });
  const { actor } = await resolveDocumentActor(request, scope.companyId);
  await audit({ companyId: scope.companyId, entityType: 'PlatformDocumentType', entityId: updated.id, entityRef: updated.code, action: 'UPDATE', actor, before, after: updated });
  return NextResponse.json(updated);
}

/**
 * DELETE /api/platform/document/types/[id] — platform.document.admin
 * A type nothing refers to is removed. A type with filed documents (or other links) is
 * soft-deleted instead — made inactive — so those documents keep their type and history.
 */
export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkSpecificPermission(request, 'platform.document.admin');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const id = parseId((await params).id);
  if (!id) return NextResponse.json({ error: 'Invalid id' }, { status: 400 });

  const before = await prisma.platformDocumentType.findFirst({ where: { id, companyId: scope.companyId } });
  if (!before) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const { actor } = await resolveDocumentActor(request, scope.companyId);

  const documentCount = await prisma.platformDocument.count({ where: { documentTypeId: id } });
  // HR-only types with documents are the ones the system files generated payslips, letters and statements under.
  // Switching one off stops new ones being filed, and removing it would delete what HR has already issued.
  if (documentCount > 0 && before.uploadMode === 'HR_ONLY') {
    return NextResponse.json(
      {
        error: `${before.name} is used by the system to file documents HR has issued (${documentCount} so far), so it cannot be deleted or switched off.`,
        protected: true,
        documentCount,
      },
      { status: 409 },
    );
  }
  if (documentCount === 0) {
    try {
      await prisma.platformDocumentType.delete({ where: { id } });
      await audit({ companyId: scope.companyId, entityType: 'PlatformDocumentType', entityId: id, entityRef: before.code, action: 'DELETE', actor, before });
      return NextResponse.json({ deleted: true, deactivated: false, documentCount: 0 });
    } catch (err) {
      // Still referenced elsewhere (e.g. a checklist): fall through to a soft delete.
      if (!(err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2003')) throw err;
    }
  }
  const updated = await prisma.platformDocumentType.update({ where: { id }, data: { isActive: false } });
  await audit({ companyId: scope.companyId, entityType: 'PlatformDocumentType', entityId: id, entityRef: before.code, action: 'UPDATE', actor, before, after: updated });
  return NextResponse.json({ deleted: false, deactivated: true, documentCount });
}
