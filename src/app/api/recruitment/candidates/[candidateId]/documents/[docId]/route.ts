/**
 * Candidate Document [id] — verify / reject / ask for re-upload (BRD §4.12, masters §5.4).
 *
 * PATCH /api/recruitment/candidates/:candidateId/documents/:docId
 *   { status: 'Under Verification' | 'Verified' | 'Rejected' | 'Re-upload Required', remarks?: string }
 *
 * The signed-in employee is recorded as the verifier. Rejected and Re-upload
 * Required need a reason (shown to the candidate in the re-upload email).
 * Stage effect: see refreshVerificationStage — all mandatory documents verified
 * moves the candidate to DOCUMENTS_VERIFIED; a later rejection reopens it.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { deleteStoredFile } from '@/lib/file-storage';
import { candidateDocumentVerifySchema } from '@/lib/validations/recruitment';
import { DOC_STATUS, VERIFIER_STATUSES, refreshVerificationStage } from '@/lib/recruitment/document-rules';
import { getActor } from '@/lib/recruitment/interview-rules';
import { EVT, sendRecruitmentEmail } from '@/lib/recruitment/mailer';

const include = {
  documentType: { select: { id: true, documentName: true, category: true } },
  verifiedBy: { select: { id: true, firstName: true, lastName: true } },
} as const;

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ candidateId: string; docId: string }> }) {
  const { candidateId, docId } = await params;
  const cid = parseInt(candidateId);
  const did = parseInt(docId);

  const parsed = candidateDocumentVerifySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }
  // The old spelling is still accepted from older clients.
  const status = parsed.data.status === 'Re-upload' ? DOC_STATUS.REUPLOAD : parsed.data.status;
  if (!(VERIFIER_STATUSES as readonly string[]).includes(status)) {
    return NextResponse.json({ error: `Status must be one of: ${VERIFIER_STATUSES.join(', ')}.` }, { status: 400 });
  }
  const reason = parsed.data.remarks?.trim() ?? '';
  if ((status === DOC_STATUS.REJECTED || status === DOC_STATUS.REUPLOAD) && !reason) {
    return NextResponse.json({ error: 'Enter the reason — it is shown to the candidate (for example "PAN image unclear").' }, { status: 400 });
  }

  const existing = await prisma.candidateDocument.findFirst({ where: { id: did, candidateId: cid } });
  if (!existing) return NextResponse.json({ error: 'Document not found' }, { status: 404 });
  if (!existing.storagePath && status === DOC_STATUS.VERIFIED) {
    return NextResponse.json({ error: 'There is no stored file for this document (it was recorded before files were saved) — ask for a re-upload.' }, { status: 409 });
  }

  const actor = await getActor(request);
  const record = await prisma.candidateDocument.update({
    where: { id: did },
    data: {
      status,
      verifierRemarks: reason || null,
      verifiedById: status === DOC_STATUS.VERIFIED ? actor.employeeId : null,
      verifiedAt: status === DOC_STATUS.VERIFIED ? new Date() : null,
    },
    include,
  });

  await prisma.candidateActivityLog.create({
    data: {
      candidateId: cid,
      action: `Document ${status} — ${record.documentType?.documentName ?? ''}`,
      remarks: reason || null,
      performedById: actor.userId,
    },
  });

  await refreshVerificationStage(cid, actor.userId);

  // Tell the candidate what to fix.
  if (status === DOC_STATUS.REJECTED || status === DOC_STATUS.REUPLOAD) {
    await sendRecruitmentEmail({
      candidateId: cid,
      event: EVT.DOCUMENT_REUPLOAD,
      vars: { DocumentList: `• ${record.documentType?.documentName ?? 'Document'} — ${reason}` },
      triggeredBy: 'Auto',
      createdById: actor.userId,
    });
  }

  return NextResponse.json(record);
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ candidateId: string; docId: string }> }) {
  const { candidateId, docId } = await params;
  const cid = parseInt(candidateId);
  const existing = await prisma.candidateDocument.findFirst({ where: { id: parseInt(docId), candidateId: cid } });
  if (!existing) return NextResponse.json({ error: 'Document not found' }, { status: 404 });
  if (existing.status === DOC_STATUS.VERIFIED) {
    return NextResponse.json({ error: 'A verified document is part of the record and cannot be deleted. Mark it for re-upload instead.' }, { status: 409 });
  }
  if (existing.storagePath) await deleteStoredFile(existing.storagePath);
  await prisma.candidateDocument.delete({ where: { id: existing.id } });
  const actor = await getActor(request);
  await refreshVerificationStage(cid, actor.userId);
  return NextResponse.json({ message: 'Deleted' }, { status: 200 });
}
