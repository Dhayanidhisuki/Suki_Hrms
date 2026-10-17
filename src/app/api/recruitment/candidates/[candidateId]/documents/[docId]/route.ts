/**
 * Candidate Document [id] — verify / reject / re-upload (BRD §5.13).
 *
 * PATCH /api/recruitment/candidates/:candidateId/documents/:docId
 *   { status: 'Verified' | 'Rejected' | 'Re-upload', remarks?: string }
 *
 * Stage effect: once every uploaded document is Verified the candidate moves
 * DOCUMENT_VERIFICATION → DOCUMENTS_VERIFIED (ready for final selection); a
 * later Rejected / Re-upload drops them back to DOCUMENT_VERIFICATION.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { candidateDocumentVerifySchema } from '@/lib/validations/recruitment';
import { setCandidateStatus } from '@/lib/recruitment/status-transitions';

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ candidateId: string; docId: string }> }
) {
  const { candidateId, docId } = await params;
  const cid = parseInt(candidateId);
  const did = parseInt(docId);

  const body = await request.json();
  const parsed = candidateDocumentVerifySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  const existing = await prisma.candidateDocument.findFirst({ where: { id: did, candidateId: cid } });
  if (!existing) return NextResponse.json({ error: 'Document not found' }, { status: 404 });

  // Get verifier from header (in production, from auth context)
  const roleId = request.headers.get('x-role-id');
  const verifierEmployeeId = roleId ? null : null; // TODO: resolve from auth

  const record = await prisma.candidateDocument.update({
    where: { id: did },
    data: {
      status: parsed.data.status,
      remarks: parsed.data.remarks ?? existing.remarks,
      verifiedAt: parsed.data.status === 'Verified' ? new Date() : null,
    },
    include: {
      documentType: { select: { id: true, documentName: true, category: true } },
      verifiedBy: { select: { id: true, firstName: true, lastName: true } },
    },
  });

  // Log activity
  await prisma.candidateActivityLog.create({
    data: {
      candidateId: cid,
      action: `Document ${parsed.data.status} — ${record.documentType?.documentName ?? ''}`,
      remarks: parsed.data.remarks ?? null,
    },
  });

  // Stage effect — only while the candidate is in the verification stage.
  const candidate = await prisma.candidate.findUnique({
    where: { id: cid },
    select: { currentStatus: { select: { statusCode: true } } },
  });
  const code = candidate?.currentStatus?.statusCode;
  if (code === 'DOCUMENT_VERIFICATION' || code === 'DOCUMENTS_VERIFIED') {
    const docs = await prisma.candidateDocument.findMany({ where: { candidateId: cid }, select: { status: true } });
    const allVerified = docs.length > 0 && docs.every((d) => d.status === 'Verified');
    if (allVerified && code === 'DOCUMENT_VERIFICATION') {
      await setCandidateStatus(cid, 'DOCUMENTS_VERIFIED', {
        action: `All ${docs.length} document${docs.length === 1 ? '' : 's'} verified`,
      });
    } else if (!allVerified && code === 'DOCUMENTS_VERIFIED') {
      await setCandidateStatus(cid, 'DOCUMENT_VERIFICATION', {
        action: `Document ${parsed.data.status} — verification reopened`,
        remarks: parsed.data.remarks ?? null,
      });
    }
  }

  return NextResponse.json(record);
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ candidateId: string; docId: string }> }
) {
  const { candidateId, docId } = await params;
  await prisma.candidateDocument.delete({
    where: { id: parseInt(docId) },
  });
  return NextResponse.json({ message: 'Deleted' }, { status: 200 });
}
