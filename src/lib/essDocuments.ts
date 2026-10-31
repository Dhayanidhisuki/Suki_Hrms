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

export type RequiredDocState = 'done' | 'review' | 'action' | 'missing';

/**
 * Where each document HR requires stands for this employee: Verified beats
 * in-review beats needs-action beats not-uploaded. Superseded / withdrawn /
 * revoked files don't count. HR-only types are never asked of the employee.
 */
export function requiredDocumentStates<
  T extends { code: string; mandatoryFlag: boolean; uploadMode?: string },
>(types: T[], docs: { documentTypeCode: string; verificationStatus: string }[]): { type: T; state: RequiredDocState }[] {
  return types
    .filter((t) => t.mandatoryFlag && t.uploadMode !== 'HR_ONLY')
    .map((type) => {
      const mine = docs.filter(
        (d) => d.documentTypeCode === type.code && !['Superseded', 'Withdrawn', 'Revoked'].includes(d.verificationStatus),
      );
      const has = (...st: string[]) => mine.some((d) => st.includes(d.verificationStatus));
      const state: RequiredDocState = has('Verified') ? 'done'
        : has('Uploaded', 'UnderVerification') ? 'review'
        : has('Rejected', 'ReuploadRequired', 'Expired') ? 'action' : 'missing';
      return { type, state };
    });
}

export const REQUIRED_STATE_LABEL: Record<RequiredDocState, string> = {
  done: 'Verified',
  review: 'With HR for review',
  action: 'Upload again',
  missing: 'Not uploaded',
};
export const REQUIRED_STATE_TONE = { done: 'success', review: 'info', action: 'danger', missing: 'warning' } as const;
