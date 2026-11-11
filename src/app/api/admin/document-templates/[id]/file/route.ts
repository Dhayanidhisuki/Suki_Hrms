/**
 * GET /api/admin/document-templates/[id]/file — stream the stored PDF for the
 * admin page's inline preview / download. Same permission + company scope as
 * the list endpoint; the file path comes from the row, never the request.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { readStoredFile } from '@/lib/file-storage';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const permErr = await checkSpecificPermission(request, 'masters.org.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const id = Number((await params).id);
  if (!Number.isInteger(id)) {
    return NextResponse.json({ error: 'Invalid id' }, { status: 400 });
  }
  const row = await prisma.documentTemplateFile.findFirst({
    where: { id, companyId: scope.companyId },
    select: { filePath: true, fileName: true },
  });
  if (!row) {
    return NextResponse.json({ error: 'Template not found' }, { status: 404 });
  }

  let bytes: Buffer;
  try {
    bytes = await readStoredFile(row.filePath);
  } catch {
    return NextResponse.json({ error: 'Stored file is missing' }, { status: 404 });
  }
  // A header value must be Latin-1: a name like "Offer letter — A4.pdf" (em dash)
  // threw here and was reported as a missing file. ASCII fallback + RFC 5987 UTF-8 name.
  const asciiName = row.fileName.replace(/[^\x20-\x7e]+/g, '-').replace(/["\\]/g, '');
  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(row.fileName)}`,
      'Content-Length': String(bytes.length),
      'Cache-Control': 'no-store',
    },
  });
}
