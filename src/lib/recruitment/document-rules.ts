/**
 * Candidate document rules (BRD §4.12, masters §5):
 *  - which Document Types apply to a candidate (department / designation /
 *    employment type / Fresher or Experienced; blank = applies to all),
 *  - the verification gate per stage (every mandatory document due at that
 *    stage present AND verified): Before Offer Letter and Before Joining Letter,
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

/** When a mandatory document must be verified. A blank `requiredStage` means Before Offer. */
export type DocStage = 'BEFORE_OFFER' | 'BEFORE_JOINING';
export const DOC_STAGES: readonly DocStage[] = ['BEFORE_OFFER', 'BEFORE_JOINING'];
export const DOC_STAGE_LABEL: Record<DocStage, string> = {
  BEFORE_OFFER: 'Before Offer Letter',
  BEFORE_JOINING: 'Before Joining Letter',
};
export const stageOfDoc = (t: { requiredStage?: string | null }): DocStage =>
  t.requiredStage === 'BEFORE_JOINING' ? 'BEFORE_JOINING' : 'BEFORE_OFFER';

export const VERIFIER_STATUSES = [DOC_STATUS.UNDER_VERIFICATION, DOC_STATUS.VERIFIED, DOC_STATUS.REJECTED, DOC_STATUS.REUPLOAD] as const;

/** Statuses that mean "a usable file is on record and still counts" (a rejected / re-upload one does not). */
const LIVE = new Set<string>([DOC_STATUS.UPLOADED, DOC_STATUS.UNDER_VERIFICATION, DOC_STATUS.VERIFIED]);

export interface RequiredDoc { id: number; documentCode: string; documentName: string; mandatory: boolean; expiryRequired: boolean }

export interface DocCandidate { departmentId: number | null; designationId: number | null; experienceType?: string | null }

/** Does this document type apply to this candidate? */
export function docTypeApplies(
  t: { departmentId: number | null; designationId: number | null; employmentType: string | null; applicableTo?: string | null },
  c: DocCandidate,
  employmentType?: string | null,
): boolean {
  if (t.departmentId != null && t.departmentId !== c.departmentId) return false;
  if (t.designationId != null && t.designationId !== c.designationId) return false;
  if (t.employmentType && t.employmentType !== employmentType) return false;
  if (t.applicableTo && t.applicableTo !== c.experienceType) return false;
  return true;
}

/** Active document types that apply to this candidate. */
export async function applicableDocTypes(candidate: DocCandidate, employmentType?: string | null) {
  const types = await prisma.documentType.findMany({
    where: { isActive: true, deletedAt: null },
    orderBy: [{ mandatory: 'desc' }, { documentName: 'asc' }],
  });
  return types.filter((t) => docTypeApplies(t, candidate, employmentType));
}

export interface DocumentGate {
  ok: boolean;
  required: RequiredDoc[];
  /** Mandatory types with no live file at all. */
  missing: string[];
  /** Mandatory types with a file that is not Verified yet (or was rejected). */
  notVerified: string[];
}

type GateDocType = Parameters<typeof docTypeApplies>[0] & {
  id: number; documentCode: string; documentName: string; mandatory: boolean; expiryRequired: boolean; requiredStage?: string | null;
};

/**
 * Every mandatory document due at this stage must have a Verified file. Uploaded-but-unverified,
 * rejected and re-upload-required files do not satisfy it. Works on rows already loaded, so the
 * pipeline can check many candidates without a query per row.
 */
export function gateFromRecords(
  allTypes: GateDocType[],
  docs: { documentTypeId: number; status: string }[],
  candidate: DocCandidate,
  employmentType: string | null | undefined,
  stage: DocStage,
): DocumentGate {
  const required = allTypes.filter((t) => t.mandatory && stageOfDoc(t) === stage && docTypeApplies(t, candidate, employmentType));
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

export async function documentGate(
  candidate: DocCandidate & { id: number },
  employmentType?: string | null,
  stage: DocStage = 'BEFORE_OFFER',
): Promise<DocumentGate> {
  const [types, docs] = await Promise.all([
    prisma.documentType.findMany({ where: { isActive: true, deletedAt: null }, orderBy: [{ mandatory: 'desc' }, { documentName: 'asc' }] }),
    prisma.candidateDocument.findMany({ where: { candidateId: candidate.id }, select: { documentTypeId: true, status: true } }),
  ]);
  return gateFromRecords(types, docs, candidate, employmentType, stage);
}

/** Human-readable reason a gate is closed, or null when open. */
export function gateMessage(g: DocumentGate): string | null {
  if (g.ok) return null;
  const parts: string[] = [];
  if (g.missing.length) parts.push(`not uploaded: ${g.missing.join(', ')}`);
  if (g.notVerified.length) parts.push(`not verified: ${g.notVerified.join(', ')}`);
  return `Required documents are incomplete — ${parts.join('; ')}.`;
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
 * before-offer document is verified they move DOCUMENT_VERIFICATION →
 * DOCUMENTS_VERIFIED (ready for final selection); if that stops being true
 * (a rejection, a re-upload) they drop back. Does nothing outside those two stages.
 */
export async function refreshVerificationStage(candidateId: number, actorUserId: number | null = null): Promise<void> {
  const candidate = await prisma.candidate.findUnique({
    where: { id: candidateId },
    select: { id: true, departmentId: true, designationId: true, experienceType: true, currentStatus: { select: { statusCode: true } } },
  });
  const code = candidate?.currentStatus?.statusCode;
  if (!candidate || (code !== 'DOCUMENT_VERIFICATION' && code !== 'DOCUMENTS_VERIFIED')) return;

  const gate = await documentGate(candidate);
  // Nothing due at this stage (all moved to Before Joining) also counts as complete.
  const anyVerified = (await prisma.candidateDocument.count({ where: { candidateId, status: DOC_STATUS.VERIFIED } })) > 0;
  const open = gate.ok && (anyVerified || gate.required.length === 0);

  if (open && code === 'DOCUMENT_VERIFICATION') {
    await setCandidateStatus(candidateId, 'DOCUMENTS_VERIFIED', {
      action: 'All before-offer documents verified',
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
