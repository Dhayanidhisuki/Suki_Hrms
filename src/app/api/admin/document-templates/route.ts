/**
 * GET  /api/admin/document-templates — every catalog docType joined with this
 *      company's uploaded versions + the active one (or null → built-in).
 * POST /api/admin/document-templates — upload a new PDF template version
 *      (multipart: docType, file, effectiveFrom?, description?).
 *
 * Company-scoped like the other single-company admin configs: companyId only
 * ever comes from getCompanyId() (verified JWT header), never the request.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { saveUploadedFile } from '@/lib/file-storage';
import {
  DOC_TEMPLATE_TYPES,
  inspectTemplatePdf,
  isDocTemplateType,
} from '@/lib/document-templates';

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'masters.org.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const rows = await prisma.documentTemplateFile.findMany({
    where: { companyId: scope.companyId },
    orderBy: [{ docType: 'asc' }, { versionNo: 'desc' }],
    select: {
      id: true,
      docType: true,
      versionNo: true,
      fileName: true,
      fileSizeBytes: true,
      hasFormFields: true,
      effectiveFrom: true,
      effectiveTo: true,
      isActive: true,
      description: true,
      createdAt: true,
      layoutJson: true,
      fieldsJson: true,
    },
  });

  const now = new Date();
  const items = DOC_TEMPLATE_TYPES.map((t) => {
    const versions = rows
      .filter((r) => r.docType === t.code)
      // hasFields = the template has its {{placeholders}} / marked fields (the Fields screen); the list stays light.
      .map(({ layoutJson, fieldsJson, ...r }) => ({ ...r, hasLayout: layoutJson != null, hasFields: fieldsJson != null }));
    const active =
      versions.find(
        (r) => r.isActive && r.effectiveFrom <= now && (r.effectiveTo == null || r.effectiveTo >= now),
      ) ?? null;
    return { ...t, active, versions };
  });

  return NextResponse.json({ items });
}

export async function POST(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'masters.org.edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const form = await request.formData().catch(() => null);
  const docType = String(form?.get('docType') ?? '');
  const file = form?.get('file');
  const description = form?.get('description') ? String(form.get('description')).slice(0, 500) : null;
  const effectiveFromRaw = form?.get('effectiveFrom') ? String(form.get('effectiveFrom')) : null;

  if (!isDocTemplateType(docType)) {
    return NextResponse.json({ error: `Unknown docType "${docType}"` }, { status: 400 });
  }
  if (!(file instanceof File) || file.size === 0) {
    return NextResponse.json({ error: 'A PDF file is required' }, { status: 400 });
  }

  const bytes = Buffer.from(await file.arrayBuffer());
  const inspection = await inspectTemplatePdf(bytes);
  if (!inspection.ok) {
    return NextResponse.json({ error: inspection.error }, { status: 400 });
  }

  const effectiveFrom = effectiveFromRaw && !Number.isNaN(Date.parse(effectiveFromRaw))
    ? new Date(effectiveFromRaw)
    : new Date();

  const filePath = await saveUploadedFile(
    bytes,
    `document-templates/${scope.companyId}`,
    file.name || 'template.pdf',
  );

  const prev = await prisma.documentTemplateFile.findFirst({
    where: { companyId: scope.companyId, docType, isActive: true },
    orderBy: { versionNo: 'desc' },
    select: { versionNo: true, layoutJson: true },
  });
  const last = await prisma.documentTemplateFile.findFirst({
    where: { companyId: scope.companyId, docType },
    orderBy: { versionNo: 'desc' },
    select: { versionNo: true },
  });

  const record = await prisma.$transaction(async (tx) => {
    // The new upload becomes the active version (schema default) — deactivate
    // siblings so the resolver never has two actives to choose between, and
    // carry the previous layout forward: a re-uploaded design keeps its boxes
    // as a starting point instead of silently falling back to skeleton mode.
    await tx.documentTemplateFile.updateMany({
      where: { companyId: scope.companyId, docType, isActive: true },
      data: { isActive: false },
    });
    return tx.documentTemplateFile.create({
      data: {
        companyId: scope.companyId,
        docType,
        versionNo: (last?.versionNo ?? 0) + 1,
        fileName: (file.name || 'template.pdf').slice(0, 200),
        filePath,
        fileSizeBytes: bytes.length,
        hasFormFields: inspection.hasFormFields,
        effectiveFrom,
        description,
        layoutJson: prev?.layoutJson ?? null,
        uploadedByUserId: Number(request.headers.get('x-user-id')) || null,
      },
    });
  });

  return NextResponse.json(record, { status: 201 });
}
