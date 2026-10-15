/**
 * GET /api/admin/document-templates/[id]/page-image?page=0 — a page of the
 * uploaded template as PNG, for marking fields on the admin page.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { readStoredFile } from '@/lib/file-storage';
import { renderTemplatePng } from '@/lib/document-placeholders';

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkSpecificPermission(request, 'masters.org.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const id = Number((await params).id);
  const row = Number.isInteger(id)
    ? await prisma.documentTemplateFile.findFirst({ where: { id, companyId: scope.companyId }, select: { filePath: true } })
    : null;
  if (!row) return NextResponse.json({ error: 'Template not found' }, { status: 404 });
  const page = Math.max(0, Number(request.nextUrl.searchParams.get('page')) || 0);
  try {
    const png = await renderTemplatePng(new Uint8Array(await readStoredFile(row.filePath)), page);
    return new NextResponse(new Uint8Array(png), { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=300' } });
  } catch {
    return NextResponse.json({ error: 'The uploaded PDF could not be rendered' }, { status: 422 });
  }
}
