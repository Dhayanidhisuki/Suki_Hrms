/**
 * POST   /api/platform/announcement/[id]/attachment — upload/replace the
 *        announcement's single attachment (DRAFT only, multipart "file")
 * DELETE /api/platform/announcement/[id]/attachment — remove it (DRAFT only)
 *
 * The file itself is served back through the existing permission-gated
 * /api/uploads/[...path] route (same one employee photos use) — this route
 * only writes it to disk and records the reference on the Announcement row.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { audit } from '@/lib/platform/audit/service';
import { saveUploadedFile } from '@/lib/file-storage';

const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);
const MAX_BYTES = 5 * 1024 * 1024; // 5MB

async function findDraftInCompany(id: number, companyId: number) {
  return prisma.announcement.findFirst({ where: { id, companyId, deletedAt: null } });
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const permErr = await checkSpecificPermission(request, 'platform.announcement.admin');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const id = Number((await params).id);
  const before = await findDraftInCompany(id, scope.companyId);
  if (!before) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (before.status !== 'DRAFT') {
    return NextResponse.json(
      { error: 'A published announcement is frozen — attachments can only be changed on a draft' },
      { status: 409 }
    );
  }

  const form = await request.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: 'Expected multipart/form-data' }, { status: 400 });
  const file = form.get('file');
  if (!file || !(file instanceof File)) {
    return NextResponse.json({ error: 'No file uploaded (expected multipart field "file")' }, { status: 400 });
  }
  if (!ALLOWED_MIME.has(file.type)) {
    return NextResponse.json({ error: 'Only JPG, PNG, WEBP, or PDF attachments are allowed' }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json({ error: 'Attachment must be 5MB or smaller' }, { status: 400 });
  }

  const bytes = Buffer.from(await file.arrayBuffer());
  const relativePath = await saveUploadedFile(bytes, `announcements/${id}`, file.name);

  const updated = await prisma.announcement.update({
    where: { id },
    data: {
      attachmentFileName: file.name.slice(0, 260),
      attachmentPath: relativePath,
      attachmentMimeType: file.type,
      attachmentSizeBytes: file.size,
    },
  });

  await audit({
    companyId: scope.companyId,
    entityType: 'Announcement',
    entityId: id,
    entityRef: updated.title,
    action: 'UPDATE',
    actor: { userId: Number(request.headers.get('x-user-id')) || null },
    before,
    after: updated,
  });

  return NextResponse.json(updated);
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const permErr = await checkSpecificPermission(request, 'platform.announcement.admin');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const id = Number((await params).id);
  const before = await findDraftInCompany(id, scope.companyId);
  if (!before) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (before.status !== 'DRAFT') {
    return NextResponse.json(
      { error: 'A published announcement is frozen — attachments can only be changed on a draft' },
      { status: 409 }
    );
  }

  // The file itself is left on disk (content-addressed by a random uuid, so
  // an orphaned blob isn't reachable or a security concern) — only the
  // reference is cleared, same trade-off the rest of file-storage.ts makes.
  const updated = await prisma.announcement.update({
    where: { id },
    data: { attachmentFileName: null, attachmentPath: null, attachmentMimeType: null, attachmentSizeBytes: null },
  });

  await audit({
    companyId: scope.companyId,
    entityType: 'Announcement',
    entityId: id,
    entityRef: updated.title,
    action: 'UPDATE',
    actor: { userId: Number(request.headers.get('x-user-id')) || null },
    before,
    after: updated,
  });

  return NextResponse.json(updated);
}
