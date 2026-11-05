/**
 * Final Selection eligibility (BRD §4.13): a candidate can be proposed for
 * selection only when
 *   - they have reached the documents stage,
 *   - every mandatory level of their Interview Process is passed,
 *   - no interview-result override is still awaiting approval, and
 *   - every document due before the offer letter is verified.
 */

import { prisma } from '@/lib/prisma';
import { documentGate, gateMessage, type DocumentGate } from './document-rules';
import { levelProgress, remainingMandatory, resolveProcess } from './interview-rules';

export interface SelectionCheck {
  ok: boolean;
  /** Reasons the proposal cannot be made yet (empty when ok). */
  problems: string[];
  documents: DocumentGate;
  /** Average of the passed levels' weighted scores, when any were scored. */
  interviewScore: number | null;
}

/** Why this status can't take a proposal, or null when it can. */
export function selectionStatusProblem(status: string | null): string | null {
  if (status === 'DOCUMENTS_VERIFIED' || status === 'DOCUMENT_VERIFICATION') return null;
  if (status === 'FINAL_APPROVAL') return 'A selection proposal is already awaiting approval.';
  if (status && /^(OFFER_|APPOINTMENT_|JOINING_|JOINED$|EMPLOYEE_CREATED$)/.test(status)) return 'The final selection for this candidate is already done.';
  if (status === 'REJECTED' || status === 'WITHDRAWN' || status === 'CANCELLED' || status === 'ON_HOLD') return 'This application is closed or on hold.';
  return 'The candidate must finish the interviews first.';
}

export async function checkSelectionEligibility(
  candidate: { id: number; departmentId: number | null; designationId: number | null; createdAt: Date; experienceType?: string | null; currentStatus?: { statusCode: string } | null },
  employmentType?: string | null,
): Promise<SelectionCheck> {
  const problems: string[] = [];

  const status = candidate.currentStatus?.statusCode ?? null;
  // Document Verification counts too: the document check below decides, so a candidate
  // with nothing due before the offer is not stuck waiting for a status that never moves.
  const statusProblem = selectionStatusProblem(status);
  if (statusProblem) problems.push(statusProblem);

  const pending = await prisma.interviewEvaluationSummary.count({
    where: { overrideStatus: 'Pending', schedule: { candidateId: candidate.id } },
  });
  if (pending > 0) problems.push('An interview-result override is still awaiting approval.');

  const proc = await resolveProcess(candidate);
  const progress = await levelProgress(candidate.id);
  if (proc) {
    const left = remainingMandatory(proc, progress);
    if (left.length) problems.push(`Mandatory interview level(s) not passed: ${left.map((l) => l.levelName).join(', ')}.`);
  }

  const summaries = await prisma.interviewEvaluationSummary.findMany({
    where: { result: 'Pass', schedule: { candidateId: candidate.id } },
    select: { weightedScore: true },
  });
  const interviewScore = summaries.length ? summaries.reduce((s, x) => s + Number(x.weightedScore), 0) / summaries.length : null;

  const documents = await documentGate(candidate, employmentType);
  const docProblem = gateMessage(documents);
  if (docProblem) problems.push(docProblem);

  return { ok: problems.length === 0, problems, documents, interviewScore };
}
