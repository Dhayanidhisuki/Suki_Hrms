/**
 * Candidate Documents API — checklist + upload (BRD §4.12, masters §5).
 *
 * GET  /api/recruitment/candidates/:candidateId/documents
 *        → { data: uploaded documents, checklist: every document type that applies to the
 *            candidate with its status (Pending when nothing was uploaded), gate: verification gate }
 * POST /api/recruitment/candidates/:candidateId/documents   (multipart: documentTypeId, file, expiryDate?, remarks?)
 *        Saves the file under uploads/recruitment/<candidateId>/, after checking it against the
 *        Document Type (file type, size, one-vs-many files, expiry). Uploading again for a
 *        Rejected / Re-upload Required document replaces it and raises its version.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { deleteStoredFile, saveUploadedFile } from '@/lib/file-storage';
import { DOC_STATUS, applicableDocTypes, checkUpload, documentGate, refreshVerificationStage, stageOfDoc } from '@/lib/recruitment/document-rules';
import { getActor } from '@/lib/recruitment/interview-rules';
import { safeErrorMessage } from '@/lib/safeError';

const include = {
  documentType: { select: { id: true, documentName: true, category: true, mandatory: true, expiryRequired: true } },
  verifiedBy: { select: { id: true, firstName: true, lastName: true } },
} as const;

const EXTENSION_MIME: Record<string, string> = {
  pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
  doc: 'application/msword', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

export async function GET(_request: NextRequest, { params }: { params: Promise<{ candidateId: string }> }) {
  const { candidateId } = await params;
  const cid = parseInt(candidateId);
  const candidate = await prisma.candidate.findFirst({ where: { id: cid, deletedAt: null }, select: { id: true, departmentId: true, designationId: true, experienceType: true } });
  if (!candidate) return NextResponse.json({ error: 'Candidate not found' }, { status: 404 });

  // The offer's employment type decides any type-specific documents, once there is an offer.
  const latestOffer = await prisma.offerLetter.findFirst({ where: { candidateId: cid }, orderBy: { createdAt: 'desc' }, select: { employmentType: true } });
  const employmentType = latestOffer?.employmentType ?? null;

  const docs = await prisma.candidateDocument.findMany({ where: { candidateId: cid }, include, orderBy: { createdAt: 'desc' } });
  const types = await applicableDocTypes(candidate, employmentType);
  const [gate, joiningGate] = await Promise.all([
    documentGate(candidate, employmentType, 'BEFORE_OFFER'),
    documentGate(candidate, employmentType, 'BEFORE_JOINING'),
  ]);

  // One row per applicable type; a type with nothing uploaded is "Pending".
  const checklist = types.map((t) => {
    const mine = docs.filter((d) => d.documentTypeId === t.id);
    const status = mine.some((d) => d.status === DOC_STATUS.VERIFIED)
      ? DOC_STATUS.VERIFIED
      : mine[0]?.status ?? DOC_STATUS.PENDING;
    return {
      documentTypeId: t.id,
      documentName: t.documentName,
      documentCode: t.documentCode,
      category: t.category,
      mandatory: t.mandatory,
      requiredStage: t.mandatory ? stageOfDoc(t) : null,
      expiryRequired: t.expiryRequired,
      allowedFileTypes: t.allowedFileTypes,
      maxFileSizeMb: t.maxFileSizeMb,
      multipleFiles: t.multipleFiles,
      status,
      count: mine.length,
    };
  });

  return NextResponse.json({
    data: docs,
    checklist,
    gate: { ok: gate.ok, missing: gate.missing, notVerified: gate.notVerified },
    gates: {
      BEFORE_OFFER: { ok: gate.ok, missing: gate.missing, notVerified: gate.notVerified, requiredCount: gate.required.length },
      BEFORE_JOINING: { ok: joiningGate.ok, missing: joiningGate.missing, notVerified: joiningGate.notVerified, requiredCount: joiningGate.required.length },
    },
  });
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ candidateId: string }> }) {
  const { candidateId } = await params;
  const cid = parseInt(candidateId);

  const candidate = await prisma.candidate.findFirst({ where: { id: cid, deletedAt: null }, select: { id: true, departmentId: true, designationId: true, experienceType: true } });
  if (!candidate) return NextResponse.json({ error: 'Candidate not found' }, { status: 404 });

  const form = await request.formData();
  const documentTypeId = Number(form.get('documentTypeId'));
  const file = form.get('file') as File | null;
  const remarks = ((form.get('remarks') as string) ?? '').trim() || null;
  const expiryDate = ((form.get('expiryDate') as string) ?? '').trim() || null;

  if (!documentTypeId) return NextResponse.json({ error: 'Document type is required' }, { status: 400 });
  if (!file || typeof file === 'string') return NextResponse.json({ error: 'File is required' }, { status: 400 });

  const docType = await prisma.documentType.findFirst({ where: { id: documentTypeId, isActive: true, deletedAt: null } });
  if (!docType) return NextResponse.json({ error: 'Document type not found' }, { status: 404 });

  // A type that does not apply to this candidate cannot be uploaded for them.
  const applicable = await applicableDocTypes(candidate);
  if (!applicable.some((t) => t.id === docType.id)) {
    return NextResponse.json({ error: `${docType.documentName} does not apply to this candidate's department / designation.` }, { status: 400 });
  }

  const existing = await prisma.candidateDocument.findMany({ where: { candidateId: cid, documentTypeId } });

  // Replacing: a Rejected / Re-upload Required file of this type is superseded (version + 1).
  const replace = existing.find((d) => d.status === DOC_STATUS.REJECTED || d.status === DOC_STATUS.REUPLOAD);
  const live = replace ? existing.filter((d) => d.id !== replace.id) : existing;

  const problem = checkUpload({
    docType,
    fileName: file.name,
    fileSize: file.size,
    expiryDate,
    existing: live.map((d) => ({ id: d.id, status: d.status })),
  });
  if (problem) return NextResponse.json({ error: problem }, { status: 400 });

  let storagePath: string;
  try {
    storagePath = await saveUploadedFile(Buffer.from(await file.arrayBuffer()), `recruitment/${cid}`, file.name);
  } catch (e) {
    return NextResponse.json({ error: safeErrorMessage(e, 'Could not save the file') }, { status: 400 });
  }
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  const mimeType = file.type || EXTENSION_MIME[ext] || 'application/octet-stream';
  const actor = await getActor(request);

  const data = {
    fileName: file.name.slice(0, 200),
    storagePath,
    mimeType: mimeType.slice(0, 100),
    fileSize: file.size,
    expiryDate: expiryDate ? new Date(expiryDate) : null,
    status: DOC_STATUS.UPLOADED,
    remarks,
    verifiedById: null,
    verifiedAt: null,
    verifierRemarks: null,
  };

  let recordId: number;
  if (replace) {
    if (replace.storagePath) await deleteStoredFile(replace.storagePath);
    await prisma.candidateDocument.update({ where: { id: replace.id }, data: { ...data, version: replace.version + 1 } });
    recordId = replace.id;
  } else {
    const created = await prisma.candidateDocument.create({ data: { candidateId: cid, documentTypeId, ...data } });
    recordId = created.id;
  }
  const record = await prisma.candidateDocument.update({
    where: { id: recordId },
    data: { fileUrl: `/api/recruitment/candidates/${cid}/documents/${recordId}/file` },
    include,
  });

  await prisma.candidateActivityLog.create({
    data: {
      candidateId: cid,
      action: `Document ${replace ? 're-uploaded' : 'uploaded'} — ${docType.documentName}${replace ? ` (v${replace.version + 1})` : ''}`,
      remarks: file.name,
      performedById: actor.userId,
    },
  });
  await refreshVerificationStage(cid, actor.userId);

  return NextResponse.json(record, { status: 201 });
}
