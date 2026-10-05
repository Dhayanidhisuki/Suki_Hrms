/**
 * POST /api/visitor/gnr/[id]/document?which=dc|supporting — multipart `file`
 * upload (PDF or image), stored under uploads/gnr/<id>/ and linked on the
 * GNR's dcDocumentUrl / supportingDocumentUrl. BRD §5 step 4.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { checkGNRPermission } from '@/lib/rbac-gnr';
import { saveUploadedFile } from '@/lib/file-storage';
import { logVisitorAudit } from '@/lib/visitor-audit';

const MAX_BYTES = 10 * 1024 * 1024;
const ALLOWED = new Set(['.jpg', '.jpeg', '.png', '.webp', '.pdf']);

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkGNRPermission(request, 'edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { id } = await params;

  const which = request.nextUrl.searchParams.get('which') === 'supporting' ? 'supporting' : 'dc';
  const gnrId = parseInt(id);
  const gnr = await prisma.gateNumberRegister.findFirst({
    where: { id: gnrId, companyId: scope.companyId, deletedAt: null },
    select: { id: true, gnrNo: true },
  });
  if (!gnr) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const form = await request.formData().catch(() => null);
  const file = form?.get('file');
  if (!file || !(file instanceof File)) {
    return NextResponse.json({ error: 'No file uploaded (expected multipart field "file")' }, { status: 400 });
  }
  if (file.size === 0) return NextResponse.json({ error: 'Uploaded file is empty' }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ error: 'File too large — maximum 10 MB' }, { status: 400 });
  const ext = `.${file.name.split('.').pop()?.toLowerCase() ?? ''}`;
  if (!ALLOWED.has(ext)) {
    return NextResponse.json({ error: 'Only JPG, PNG, WEBP or PDF files are allowed' }, { status: 400 });
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const relativePath = await saveUploadedFile(buffer, `gnr/${gnr.id}`, file.name);
  const url = `/api/uploads/${relativePath}`;

  const userId = Number(request.headers.get('x-user-id')) || null;
  await prisma.gateNumberRegister.update({
    where: { id: gnr.id },
    data: which === 'dc' ? { dcDocumentUrl: url, updatedBy: userId } : { supportingDocumentUrl: url, updatedBy: userId },
  });
  logVisitorAudit(scope.companyId, 'GNR', gnr.id, 'DOCUMENT_ATTACHED', userId, `${which === 'dc' ? 'DC' : 'Supporting'} document attached`);

  return NextResponse.json({ url });
}
