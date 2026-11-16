/**
 * /api/masters/document-templates/branding/:asset — logo | signature | seal | letterhead
 *   GET    the image (the logo falls back to the mail logo, then the company
 *          logo); the letterhead returns its PDF or image; 404 when none.
 *   POST   upload / replace (multipart "file"): PNG or JPG; the letterhead may
 *          also be a PDF (its first page is drawn behind every page).
 *   DELETE remove it.
 *
 * Permission: masters.definition.view / .edit.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { deleteStoredFile, readStoredFile, saveUploadedFile } from '@/lib/file-storage';
import { clearDocBrandCache, imageKind, isPdf } from '@/lib/doc-templates/branding';
import { BRAND_ASSETS, type BrandAsset } from '@/lib/doc-templates/branding-input';
import { scopedRequest } from '@/lib/doc-templates/route-scope';

type Ctx = { params: Promise<{ asset: string }> };
type Column = (typeof BRAND_ASSETS)[BrandAsset]['column'];

async function scoped(request: NextRequest, params: Ctx['params']) {
  const s = await scopedRequest(request);
  if ('error' in s) return s;
  const { asset } = await params;
  if (!(asset in BRAND_ASSETS)) return { error: NextResponse.json({ error: 'Unknown branding image' }, { status: 404 }) };
  return { ...s, asset: asset as BrandAsset };
}

const contentType = (b: Uint8Array) => (isPdf(b) ? 'application/pdf' : imageKind(b) === 'jpg' ? 'image/jpeg' : 'image/png');

export async function GET(request: NextRequest, { params }: Ctx) {
  const s = await scoped(request, params);
  if ('error' in s) return s.error;
  const column: Column = BRAND_ASSETS[s.asset].column;
  const row = await prisma.documentBranding.findUnique({ where: { companyId: s.companyId }, select: { [column]: true } as Record<Column, true> });
  let filePath = (row as Record<string, string | null> | null)?.[column] ?? null;
  if (!filePath && s.asset === 'logo') {
    const [mail, company] = await Promise.all([
      prisma.mailBranding.findUnique({ where: { companyId: s.companyId }, select: { logoFilePath: true } }),
      prisma.company.findUnique({ where: { id: s.companyId }, select: { logoFilePath: true } }),
    ]);
    filePath = mail?.logoFilePath ?? company?.logoFilePath ?? null;
  }
  if (!filePath) return NextResponse.json({ error: 'Not uploaded' }, { status: 404 });
  try {
    const bytes = new Uint8Array(await readStoredFile(filePath));
    return new NextResponse(bytes, { headers: { 'Content-Type': contentType(bytes), 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'File missing' }, { status: 404 });
  }
}

export async function POST(request: NextRequest, { params }: Ctx) {
  const s = await scoped(request, params);
  if ('error' in s) return s.error;
  const spec = BRAND_ASSETS[s.asset];
  const form = await request.formData().catch(() => null);
  const file = form?.get('file');
  const allowed = spec.pdf ? 'a PDF, PNG or JPG file' : 'a PNG or JPG image';
  if (!(file instanceof File)) return NextResponse.json({ error: `Choose ${allowed}` }, { status: 400 });
  if (file.size > spec.maxBytes) return NextResponse.json({ error: `${spec.label} is too large (max ${spec.maxBytes / 1024 / 1024} MB)` }, { status: 400 });
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = imageKind(bytes) ?? (spec.pdf && isPdf(bytes) ? 'pdf' : null);
  if (!kind) return NextResponse.json({ error: `${spec.label} must be ${allowed}` }, { status: 400 });

  const filePath = await saveUploadedFile(Buffer.from(bytes), `document-branding/${s.companyId}`, `${s.asset}.${kind}`);
  const column: Column = spec.column;
  const prev = await prisma.documentBranding.findUnique({ where: { companyId: s.companyId }, select: { [column]: true } as Record<Column, true> });
  await prisma.documentBranding.upsert({
    where: { companyId: s.companyId },
    create: { companyId: s.companyId, [column]: filePath, updatedByUserId: s.userId },
    update: { [column]: filePath, updatedByUserId: s.userId },
  });
  const old = (prev as Record<string, string | null> | null)?.[column];
  if (old && old !== filePath) await deleteStoredFile(old);
  clearDocBrandCache(s.companyId);
  return NextResponse.json({ ok: true });
}

export async function DELETE(request: NextRequest, { params }: Ctx) {
  const s = await scoped(request, params);
  if ('error' in s) return s.error;
  const column: Column = BRAND_ASSETS[s.asset].column;
  const prev = await prisma.documentBranding.findUnique({ where: { companyId: s.companyId }, select: { [column]: true } as Record<Column, true> });
  const old = (prev as Record<string, string | null> | null)?.[column];
  if (prev) await prisma.documentBranding.update({ where: { companyId: s.companyId }, data: { [column]: null } });
  if (old) await deleteStoredFile(old);
  clearDocBrandCache(s.companyId);
  return NextResponse.json({ ok: true });
}
