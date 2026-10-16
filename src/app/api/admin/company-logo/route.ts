/**
 * GET    /api/admin/company-logo — the company logo printed on document
 *        templates (image), or 404 when none is uploaded.
 * POST   /api/admin/company-logo — upload / replace it (multipart "file",
 *        PNG or JPG, max 2 MB, shaped and sized to fit the templates' logo box —
 *        GET ./spec). Every template with a logo field picks it up.
 * DELETE /api/admin/company-logo — remove it.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { deleteStoredFile, readStoredFile, saveUploadedFile } from '@/lib/file-storage';
import { logoTypeOf } from '@/lib/document-placeholders';
import { imagePixelSize, logoProblem, logoSpecFor } from '@/lib/logo-spec';
import { companyLogoSlot } from '@/lib/logo-slot';

const MAX_BYTES = 2 * 1024 * 1024;

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'masters.org.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const c = await prisma.company.findUnique({ where: { id: scope.companyId }, select: { logoFilePath: true } });
  if (!c?.logoFilePath) return NextResponse.json({ error: 'No logo uploaded' }, { status: 404 });
  try {
    const bytes = await readStoredFile(c.logoFilePath);
    const type = logoTypeOf(new Uint8Array(bytes));
    return new NextResponse(new Uint8Array(bytes), {
      headers: { 'Content-Type': type === 'jpg' ? 'image/jpeg' : 'image/png', 'Cache-Control': 'no-store' },
    });
  } catch {
    return NextResponse.json({ error: 'Logo file missing' }, { status: 404 });
  }
}

export async function POST(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'masters.org.edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const form = await request.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File)) return NextResponse.json({ error: 'Choose a PNG or JPG file' }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ error: 'Logo is too large (max 2 MB)' }, { status: 400 });
  const bytes = Buffer.from(await file.arrayBuffer());
  const type = logoTypeOf(new Uint8Array(bytes));
  if (!type) return NextResponse.json({ error: 'Logo must be a PNG or JPG image' }, { status: 400 });
  // It has to fit the templates' logo box (shape and print size) — see logo-spec.ts.
  const slot = await companyLogoSlot(scope.companyId);
  const size = imagePixelSize(new Uint8Array(bytes));
  if (slot) {
    if (!size) return NextResponse.json({ error: 'Could not read the image size' }, { status: 400 });
    const problem = logoProblem(size, logoSpecFor(slot));
    if (problem) return NextResponse.json({ error: problem }, { status: 400 });
  }

  const filePath = await saveUploadedFile(bytes, `company-logo/${scope.companyId}`, type === 'jpg' ? 'logo.jpg' : 'logo.png');
  const prev = await prisma.company.findUnique({ where: { id: scope.companyId }, select: { logoFilePath: true } });
  await prisma.company.update({ where: { id: scope.companyId }, data: { logoFilePath: filePath } });
  if (prev?.logoFilePath) await deleteStoredFile(prev.logoFilePath);
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'masters.org.edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const prev = await prisma.company.findUnique({ where: { id: scope.companyId }, select: { logoFilePath: true } });
  await prisma.company.update({ where: { id: scope.companyId }, data: { logoFilePath: null } });
  if (prev?.logoFilePath) await deleteStoredFile(prev.logoFilePath);
  return NextResponse.json({ ok: true });
}
