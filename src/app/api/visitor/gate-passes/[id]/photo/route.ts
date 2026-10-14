/**
 * POST /api/visitor/gate-passes/[id]/photo — multipart `file` upload, stored
 * under uploads/visitors/<id>/ via file-storage.ts and saved on
 * VisitorGatePass.photoUrl. Images only — BRD §4 live photo / ID capture.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkVisitorPermission } from '@/lib/rbac-visitor';
import { getCompanyId } from '@/lib/companyScope';
import { saveUploadedFile } from '@/lib/file-storage';
import { logVisitorAudit } from '@/lib/visitor-audit';
import { gateMismatch, gateNameMap, getGateScope } from '@/lib/visitor-gate';

const MAX_BYTES = 5 * 1024 * 1024;
const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkVisitorPermission(request, 'checkin');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { id } = await params;

  const passId = parseInt(id);
  const pass = await prisma.visitorGatePass.findFirst({
    where: { id: passId, companyId: scope.companyId, deletedAt: null },
    select: { id: true, status: true, gateId: true },
  });
  if (!pass) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const wrongGate = gateMismatch(await getGateScope(request, scope.companyId), pass, await gateNameMap(scope.companyId));
  if (wrongGate) return NextResponse.json({ error: wrongGate }, { status: 403 });

  const form = await request.formData().catch(() => null);
  const file = form?.get('file');
  if (!file || !(file instanceof File)) {
    return NextResponse.json({ error: 'No file uploaded (expected multipart field "file")' }, { status: 400 });
  }
  if (file.size === 0) return NextResponse.json({ error: 'Uploaded file is empty' }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ error: 'File too large — maximum 5 MB' }, { status: 400 });
  const ext = `.${file.name.split('.').pop()?.toLowerCase() ?? ''}`;
  if (!IMAGE_EXTENSIONS.has(ext)) {
    return NextResponse.json({ error: 'Only JPG, PNG or WEBP images are allowed' }, { status: 400 });
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const relativePath = await saveUploadedFile(buffer, `visitors/${pass.id}`, file.name);
  const photoUrl = `/api/uploads/${relativePath}`;

  const userId = Number(request.headers.get('x-user-id')) || null;
  await prisma.visitorGatePass.update({ where: { id: pass.id }, data: { photoUrl, updatedBy: userId } });
  logVisitorAudit(scope.companyId, 'VISITOR', pass.id, 'PHOTO_CAPTURED', userId, 'Gate photo captured');

  return NextResponse.json({ photoUrl });
}
