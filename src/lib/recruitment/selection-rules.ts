/**
 * Final Selection eligibility (BRD §4.13): a candidate can be proposed for
 * selection only when
 *   - their status is Documents Verified,
 *   - every mandatory level of their Interview Process is passed,
 *   - no interview-result override is still awaiting approval, and
 *   - every mandatory document is verified.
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

export async function checkSelectionEligibility(
  candidate: { id: number; departmentId: number | null; designationId: number | null; createdAt: Date; currentStatus?: { statusCode: string } | null },
  employmentType?: string | null,
): Promise<SelectionCheck> {
  const problems: string[] = [];

  const status = candidate.currentStatus?.statusCode ?? null;
  if (status !== 'DOCUMENTS_VERIFIED') {
    problems.push(
      status === 'FINAL_APPROVAL'
        ? 'A selection proposal is already awaiting approval.'
        : 'The candidate must complete interviews and document verification first (status must be Documents Verified).',
    );
  }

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
