/**
 * Which documents the ESS Documents page shows, and how they are named.
 *
 * The document module supersedes the previous version of a document type each
 * time a new one is filed, so asking for superseded versions returns every
 * letter or payslip HR ever issued. For those (HR_ONLY types) an earlier copy
 * is still a valid document the employee should keep; for a document the
 * employee uploaded themselves, a superseded one was simply replaced and stays
 * hidden.
 */

type EssDocLike = { uploadMode?: string; verificationStatus: string };

export const isIssuedByHr = (d: { uploadMode?: string }) => d.uploadMode === 'HR_ONLY';

export function visibleEssDocuments<T extends EssDocLike>(docs: T[]): T[] {
  return docs.filter((d) => d.verificationStatus !== 'Superseded' || isIssuedByHr(d));
}

/** Only HR-filed documents keep a Superseded row, and an earlier issue is not "superseded" in the employee's eyes. */
export const ESS_SUPERSEDED_LABEL = 'Earlier copy';

export function essStatusLabel(status: string): string {
  return status === 'Superseded' ? ESS_SUPERSEDED_LABEL : status;
}
