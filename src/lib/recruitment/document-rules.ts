/**
 * Candidate document rules (BRD §4.12, masters §5):
 *  - which Document Types apply to a candidate (department / designation /
 *    employment type; blank = applies to all),
 *  - the verification gate (every mandatory document present AND verified),
 *  - upload validation against the Document Type (file type, size, multiple files).
 */

import path from 'path';
import { prisma } from '@/lib/prisma';
import { setCandidateStatus } from './status-transitions';

export const DOC_STATUS = {
  PENDING: 'Pending',
  UPLOADED: 'Uploaded',
  UNDER_VERIFICATION: 'Under Verification',
  VERIFIED: 'Verified',
  REJECTED: 'Rejected',
  REUPLOAD: 'Re-upload Required',
} as const;

export const VERIFIER_STATUSES = [DOC_STATUS.UNDER_VERIFICATION, DOC_STATUS.VERIFIED, DOC_STATUS.REJECTED, DOC_STATUS.REUPLOAD] as const;

/** Statuses that mean "a usable file is on record and still counts" (a rejected / re-upload one does not). */
const LIVE = new Set<string>([DOC_STATUS.UPLOADED, DOC_STATUS.UNDER_VERIFICATION, DOC_STATUS.VERIFIED]);

export interface RequiredDoc { id: number; documentCode: string; documentName: string; mandatory: boolean; expiryRequired: boolean }

/** Active document types that apply to this candidate. */
export async function applicableDocTypes(
  candidate: { departmentId: number | null; designationId: number | null },
  employmentType?: string | null,
) {
  return prisma.documentType.findMany({
    where: {
      isActive: true,
      deletedAt: null,
      AND: [
        { OR: [{ departmentId: null }, ...(candidate.departmentId ? [{ departmentId: candidate.departmentId }] : [])] },
        { OR: [{ designationId: null }, ...(candidate.designationId ? [{ designationId: candidate.designationId }] : [])] },
        { OR: [{ employmentType: null }, ...(employmentType ? [{ employmentType }] : [])] },
      ],
    },
    orderBy: [{ mandatory: 'desc' }, { documentName: 'asc' }],
  });
}

export interface DocumentGate {
  ok: boolean;
  required: RequiredDoc[];
  /** Mandatory types with no live file at all. */
  missing: string[];
  /** Mandatory types with a file that is not Verified yet (or was rejected). */
  notVerified: string[];
}

/**
 * Every mandatory document type must have a Verified file. Uploaded-but-unverified,
 * rejected and re-upload-required files do not satisfy it.
 */
export async function documentGate(
  candidate: { id: number; departmentId: number | null; designationId: number | null },
  employmentType?: string | null,
): Promise<DocumentGate> {
  const types = await applicableDocTypes(candidate, employmentType);
  const docs = await prisma.candidateDocument.findMany({
    where: { candidateId: candidate.id },
    select: { documentTypeId: true, status: true },
  });
  const required = types.filter((t) => t.mandatory);
  const missing: string[] = [];
  const notVerified: string[] = [];
  for (const t of required) {
    const mine = docs.filter((d) => d.documentTypeId === t.id);
    if (mine.some((d) => d.status === DOC_STATUS.VERIFIED)) continue;
    if (mine.some((d) => LIVE.has(d.status))) notVerified.push(t.documentName);
    else missing.push(t.documentName);
  }
  return {
    ok: missing.length === 0 && notVerified.length === 0,
    required: required.map((t) => ({ id: t.id, documentCode: t.documentCode, documentName: t.documentName, mandatory: t.mandatory, expiryRequired: t.expiryRequired })),
    missing,
    notVerified,
  };
}

/** Human-readable reason a gate is closed, or null when open. */
export function gateMessage(g: DocumentGate): string | null {
  if (g.ok) return null;
  const parts: string[] = [];
  if (g.missing.length) parts.push(`not uploaded: ${g.missing.join(', ')}`);
  if (g.notVerified.length) parts.push(`not verified: ${g.notVerified.join(', ')}`);
  return `Mandatory documents are incomplete — ${parts.join('; ')}.`;
}

export interface UploadCheckInput {
  docType: { documentName: string; allowedFileTypes: string | null; maxFileSizeMb: number; multipleFiles: boolean; expiryRequired: boolean };
  fileName: string;
  fileSize: number;
  expiryDate: string | null;
  /** The candidate's existing documents of this type. */
  existing: { id: number; status: string }[];
}

/** Returns an error message, or null when the upload is acceptable. */
export function checkUpload(i: UploadCheckInput): string | null {
  const ext = path.extname(i.fileName).replace('.', '').toLowerCase();
  const allowed = (i.docType.allowedFileTypes ?? '').split(',').map((s) => s.trim().toLowerCase().replace(/^\./, '')).filter(Boolean);
  if (allowed.length && !allowed.includes(ext)) {
    return `${i.docType.documentName} accepts only ${allowed.join(', ').toUpperCase()} files (you chose .${ext || '?'}).`;
  }
  const maxBytes = i.docType.maxFileSizeMb * 1024 * 1024;
  if (i.fileSize > maxBytes) {
    return `${i.docType.documentName} must be ${i.docType.maxFileSizeMb} MB or smaller (this file is ${(i.fileSize / 1024 / 1024).toFixed(1)} MB).`;
  }
  if (i.fileSize === 0) return 'The file is empty.';
  if (i.docType.expiryRequired && !i.expiryDate) return `${i.docType.documentName} needs an expiry date.`;
  if (i.expiryDate && Number.isNaN(Date.parse(i.expiryDate))) return 'The expiry date is not a valid date.';
  const live = i.existing.filter((d) => LIVE.has(d.status));
  if (!i.docType.multipleFiles && live.length > 0) {
    return `${i.docType.documentName} already has a file on record — only one is allowed. Ask for a re-upload to replace it.`;
  }
  return null;
}

/**
 * Keeps the candidate's stage in step with their documents: once every
 * mandatory document is verified they move DOCUMENT_VERIFICATION →
 * DOCUMENTS_VERIFIED (ready for final selection); if that stops being true
 * (a rejection, a re-upload) they drop back. Does nothing outside those two stages.
 */
export async function refreshVerificationStage(candidateId: number, actorUserId: number | null = null): Promise<void> {
  const candidate = await prisma.candidate.findUnique({
    where: { id: candidateId },
    select: { id: true, departmentId: true, designationId: true, currentStatus: { select: { statusCode: true } } },
  });
  const code = candidate?.currentStatus?.statusCode;
  if (!candidate || (code !== 'DOCUMENT_VERIFICATION' && code !== 'DOCUMENTS_VERIFIED')) return;

  const gate = await documentGate(candidate);
  const anyVerified = (await prisma.candidateDocument.count({ where: { candidateId, status: DOC_STATUS.VERIFIED } })) > 0;
  const open = gate.ok && anyVerified;

  if (open && code === 'DOCUMENT_VERIFICATION') {
    await setCandidateStatus(candidateId, 'DOCUMENTS_VERIFIED', {
      action: 'All mandatory documents verified',
      performedById: actorUserId,
    });
  } else if (!open && code === 'DOCUMENTS_VERIFIED') {
    await setCandidateStatus(candidateId, 'DOCUMENT_VERIFICATION', {
      action: 'Document verification reopened',
      remarks: gateMessage(gate),
      performedById: actorUserId,
    });
  }
}
