/**
 * The internship track of the Recruitment flow.
 *
 * A candidate is an intern when their Job Opening (or its requisition) is for
 * the "Intern" employment type. Interns go through the same screening, the
 * interview rounds and document verification as everyone else; after that,
 * instead of selection → offer → joining, they get:
 *
 *   Create Internship → Issue Acceptance Letter (status Accepted, emailed)
 *     → Start (Active) → Complete (Completed) → Issue Completion Certificate
 *
 * and, optionally, Convert to Employee (status Converted), which hands the
 * candidate to the normal Selection → Offer flow as a full-time hire.
 *
 * The letters are the Document Module files filed against the candidate
 * (letter types INTERNSHIP_ACCEPTANCE / INTERNSHIP_COMPLETION).
 */

import { prisma } from '@/lib/prisma';
import { letterDocumentTypeCode } from '@/lib/letters/generate-letter';

/** A certificate filed against the candidate (the intern is not an employee) has its own document type. */
const COMPLETION_CODE = letterDocumentTypeCode('INTERNSHIP_COMPLETION', 'CANDIDATE');

export const isInternType = (employmentType: string | null | undefined) => !!employmentType && /\bintern(ship)?\b/i.test(employmentType);

export const INTERNSHIP_STATUSES = ['Applied', 'Accepted', 'Active', 'Completed', 'Terminated', 'Converted', 'Closed'] as const;
export type InternshipStatus = (typeof INTERNSHIP_STATUSES)[number];

/** Status moves HR may make by hand. "Accepted" is set by issuing the acceptance letter. */
const NEXT: Record<string, InternshipStatus[]> = {
  Applied: ['Closed'],
  Accepted: ['Active', 'Terminated', 'Closed'],
  Active: ['Completed', 'Terminated'],
  Completed: ['Converted', 'Closed'],
  Terminated: ['Closed'],
  Converted: [],
  Closed: [],
};

export function allowedNextStatuses(current: string): InternshipStatus[] {
  return NEXT[current] ?? [];
}

/** An internship that still holds the candidate (one at a time). */
export const OPEN_INTERNSHIP_STATUSES = ['Applied', 'Accepted', 'Active', 'Completed'];

export type InternshipLetterKind = 'acceptance' | 'completion';
export const LETTER_TYPE_OF: Record<InternshipLetterKind, 'INTERNSHIP_ACCEPTANCE' | 'INTERNSHIP_COMPLETION'> = {
  acceptance: 'INTERNSHIP_ACCEPTANCE',
  completion: 'INTERNSHIP_COMPLETION',
};

export interface InternshipLetterDocs {
  acceptance: { documentId: number; issuedAt: Date } | null;
  completion: { documentId: number; issuedAt: Date } | null;
}

/**
 * Latest acceptance letter / completion certificate filed against each pipeline
 * candidate. Letters from the old applicant register share the CANDIDATE owner
 * type, so a document counts only when its register row has no applicant.
 */
export async function internshipLetterDocs(candidateIds: number[]): Promise<Map<number, InternshipLetterDocs>> {
  const out = new Map<number, InternshipLetterDocs>();
  if (!candidateIds.length) return out;
  const types = await prisma.platformDocumentType.findMany({
    where: { code: { in: ['INTERNSHIP_ACCEPTANCE', COMPLETION_CODE] } },
    select: { id: true, code: true },
  });
  if (!types.length) return out;
  const codeOf = new Map(types.map((t) => [t.id, t.code]));
  const docs = await prisma.platformDocument.findMany({
    where: { ownerEntityType: 'CANDIDATE', ownerEntityId: { in: candidateIds }, deletedAt: null, documentTypeId: { in: types.map((t) => t.id) } },
    orderBy: { id: 'desc' },
    select: { id: true, ownerEntityId: true, createdAt: true, documentTypeId: true },
  });
  if (!docs.length) return out;
  const legacy = new Set(
    (
      await prisma.generatedHrLetter.findMany({
        where: { platformDocumentId: { in: docs.map((d) => d.id) }, applicantId: { not: null } },
        select: { platformDocumentId: true },
      })
    ).map((r) => r.platformDocumentId),
  );
  for (const d of docs) {
    if (legacy.has(d.id)) continue;
    const entry = out.get(d.ownerEntityId) ?? { acceptance: null, completion: null };
    const kind = codeOf.get(d.documentTypeId) === 'INTERNSHIP_ACCEPTANCE' ? 'acceptance' : 'completion';
    if (!entry[kind]) entry[kind] = { documentId: d.id, issuedAt: d.createdAt };
    out.set(d.ownerEntityId, entry);
  }
  return out;
}

/** Employment type of each candidate's Job Opening (else its requisition). */
export async function candidateEmploymentTypes(candidates: { id: number; jobPostingId: number | null }[]): Promise<Map<number, string | null>> {
  const postingIds = [...new Set(candidates.map((c) => c.jobPostingId).filter((v): v is number => v != null))];
  const postings = postingIds.length
    ? await prisma.jobPosting.findMany({
        where: { id: { in: postingIds } },
        select: { id: true, employmentType: true, requisition: { select: { employmentType: true } } },
      })
    : [];
  const byPosting = new Map(postings.map((p) => [p.id, p.employmentType ?? p.requisition?.employmentType ?? null]));
  return new Map(candidates.map((c) => [c.id, c.jobPostingId != null ? (byPosting.get(c.jobPostingId) ?? null) : null]));
}

/** Is this candidate on the internship track (applied for an internship and not converted)? */
export async function isOnInternTrack(candidate: { id: number; jobPostingId: number | null }): Promise<boolean> {
  const [types, internship] = await Promise.all([
    candidateEmploymentTypes([candidate]),
    prisma.internship.findFirst({ where: { candidateId: candidate.id }, orderBy: { id: 'desc' }, select: { status: true } }),
  ]);
  if (internship?.status === 'Converted') return false;
  return isInternType(types.get(candidate.id)) || (internship != null && OPEN_INTERNSHIP_STATUSES.includes(internship.status));
}
