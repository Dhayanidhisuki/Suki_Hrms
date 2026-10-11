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

  try {
    const bytes = await readStoredFile(row.filePath);
    return new NextResponse(new Uint8Array(bytes), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="${row.fileName.replace(/"/g, '')}"`,
        'Content-Length': String(bytes.length),
        'Cache-Control': 'no-store',
      },
    });
  } catch {
    return NextResponse.json({ error: 'Stored file is missing' }, { status: 404 });
  }
}
