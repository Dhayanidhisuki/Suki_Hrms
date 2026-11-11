/**
 * GET    /api/masters/mail-templates/branding/logo — the logo in the mail
 *        header (image): the mail logo if one was uploaded, else the company
 *        logo; 404 when neither exists.
 * POST   — upload / replace the mail logo (multipart "file", PNG or JPG, max 1 MB).
 *        Every mail the system sends picks it up.
 * DELETE — remove the mail logo; mails go back to the company logo (or the
 *        company name when there is none).
 *
 * Masters → Mail Templates. Permission: masters.definition.view / .edit.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { getCompanyId } from '@/lib/companyScope';
import { deleteStoredFile, readStoredFile, saveUploadedFile } from '@/lib/file-storage';
import { clearMailBrandCache, imageTypeOf } from '@/lib/email/branding';

const MAX_BYTES = 1024 * 1024;

export async function GET(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const [row, company] = await Promise.all([
    prisma.mailBranding.findUnique({ where: { companyId: scope.companyId }, select: { logoFilePath: true } }),
    prisma.company.findUnique({ where: { id: scope.companyId }, select: { logoFilePath: true } }),
  ]);
  const source = request.nextUrl.searchParams.get('source');
  const filePath = source === 'company' ? company?.logoFilePath : row?.logoFilePath ?? company?.logoFilePath;
  if (!filePath) return NextResponse.json({ error: 'No logo uploaded' }, { status: 404 });
  try {
    const bytes = await readStoredFile(filePath);
    const type = imageTypeOf(bytes);
    if (!type) return NextResponse.json({ error: 'Logo file is not a PNG or JPG' }, { status: 404 });
    return new NextResponse(new Uint8Array(bytes), { headers: { 'Content-Type': type, 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Logo file missing' }, { status: 404 });
  }
}

export async function POST(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const form = await request.formData().catch(() => null);
  const file = form?.get('file');
  if (!(file instanceof File)) return NextResponse.json({ error: 'Choose a PNG or JPG file' }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ error: 'Logo is too large (max 1 MB)' }, { status: 400 });
  const bytes = Buffer.from(await file.arrayBuffer());
  const type = imageTypeOf(bytes);
  if (!type) return NextResponse.json({ error: 'Logo must be a PNG or JPG image' }, { status: 400 });

  const filePath = await saveUploadedFile(bytes, `mail-logo/${scope.companyId}`, type === 'image/jpeg' ? 'logo.jpg' : 'logo.png');
  const prev = await prisma.mailBranding.findUnique({ where: { companyId: scope.companyId }, select: { logoFilePath: true } });
  const userId = Number(request.headers.get('x-user-id')) || null;
  await prisma.mailBranding.upsert({
    where: { companyId: scope.companyId },
    create: { companyId: scope.companyId, logoFilePath: filePath, showLogo: true, updatedByUserId: userId },
    update: { logoFilePath: filePath, showLogo: true, updatedByUserId: userId },
  });
  if (prev?.logoFilePath && prev.logoFilePath !== filePath) await deleteStoredFile(prev.logoFilePath);
  clearMailBrandCache(scope.companyId);
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const prev = await prisma.mailBranding.findUnique({ where: { companyId: scope.companyId }, select: { logoFilePath: true } });
  if (prev) await prisma.mailBranding.update({ where: { companyId: scope.companyId }, data: { logoFilePath: null } });
  if (prev?.logoFilePath) await deleteStoredFile(prev.logoFilePath);
  clearMailBrandCache(scope.companyId);
  return NextResponse.json({ ok: true });
}
