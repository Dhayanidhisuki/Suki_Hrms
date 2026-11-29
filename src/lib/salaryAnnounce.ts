/**
 * Announce a salary revision to the employee (Employee > Salary Details >
 * Announce, and Employees > Lifecycle > Increment > Announce Revisions).
 *
 * For one revision:
 *  1. issues the chosen documents — the Increment letter through the normal
 *     letter flow (reference no., the company's wording / uploaded design,
 *     filed in the employee's documents) and the CTC break-up (filed as a
 *     CTC_BREAKUP document). The employee sees both in ESS > My Documents.
 *  2. records one "salary_revision_announced" EmployeeActivity row listing
 *     what was issued.
 *  3. raises the SALARY_REVISED notification (wording, channels and on/off in
 *     Masters > Mail Templates). Its mail to the employee carries exactly the
 *     documents of step 1 (mail-attachments.ts reads them from the activity
 *     row); a copy to the reporting manager carries none.
 *
 * Nothing is sent when the company has not set up / switched on the
 * "Salary revised" mail — the documents are still issued and the result says so.
 */

import { prisma } from '@/lib/prisma';
import { ctcBreakupData } from '@/lib/ctcBreakup';
import { generateCtcBreakupPdf } from '@/lib/payroll/ctc-breakup-pdf';
import { buildLetterFields } from '@/lib/letters/letter-input';
import { issueHrLetter } from '@/lib/letters/generate-letter';
import { ensureDocumentType, indexGeneratedPdf } from '@/lib/platform/document/index-document';
import { notify } from '@/lib/platform/notification/service';
import type { PlatformActor } from '@/lib/platform/contracts';

export const ANNOUNCE_DOCS = ['INCREMENT_LETTER', 'CTC_BREAKUP'] as const;
export type AnnounceDoc = (typeof ANNOUNCE_DOCS)[number];
export const SALARY_REVISED_EVENT = 'SALARY_REVISED';
export const ANNOUNCED_ACTIVITY = 'salary_revision_announced';

export type AnnouncedDocument = { type: AnnounceDoc; referenceNo: string | null; platformDocumentId: number | null };
export type AnnounceResult = {
  revisionId: number;
  employeeId: number | null;
  name: string;
  code: string;
  ok: boolean;
  error?: string;
  documents: AnnouncedDocument[];
  /** 'QUEUED' = handed to the notification engine; 'OFF' = "Salary revised" mail not set up / switched off. */
  notification: 'QUEUED' | 'OFF' | 'NOT_ASKED' | 'FAILED';
};

const rupees = (n: number) => `Rs. ${n.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;
const showDate = (d: Date) => d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** Whether the company's "Salary revised" notification exists and is switched on. */
export async function salaryRevisedMailActive(companyId: number): Promise<boolean> {
  const ev = await prisma.notificationEvent.findFirst({ where: { companyId, code: SALARY_REVISED_EVENT }, select: { isActive: true } });
  return Boolean(ev?.isActive);
}

/** Letter inputs for the Increment letter: effective date, previous and revised CTC, increase %. */
async function incrementInputs(employeeId: number, revisionId: number, effectiveFrom: Date, annualCtc: number) {
  const prev = await prisma.employeeSalaryRevision.findFirst({
    where: { employeeId, effectiveFrom: { lt: effectiveFrom } },
    orderBy: { effectiveFrom: 'desc' },
    select: { id: true },
  });
  const prevData = prev && prev.id !== revisionId ? await ctcBreakupData(employeeId, prev.id) : null;
  const prevAnnual = prevData && !('error' in prevData) ? prevData.figures.annualCtc : null;
  return {
    effectiveDate: effectiveFrom,
    ctcText: `${rupees(annualCtc)} / Annum`,
    previousCtcText: prevAnnual != null ? `${rupees(prevAnnual)} / Annum` : undefined,
    incrementPercentText: prevAnnual ? `${Math.round(((annualCtc - prevAnnual) / prevAnnual) * 1000) / 10}%` : undefined,
    prevAnnual,
  };
}

/** The Increment letter PDF as it would be issued, without issuing it (dialog preview). */
export async function previewIncrementLetter(companyId: number, revisionId: number): Promise<Uint8Array | { error: string }> {
  const rev = await prisma.employeeSalaryRevision.findFirst({ where: { id: revisionId, employee: { companyId, deletedAt: null } }, select: { employeeId: true } });
  if (!rev) return { error: 'Salary revision not found' };
  const doc = await ctcBreakupData(rev.employeeId, revisionId);
  if ('error' in doc) return { error: doc.error ?? 'Not found' };
  const inc = await incrementInputs(rev.employeeId, revisionId, doc.revision.effectiveFrom, doc.figures.annualCtc);
  const built = await buildLetterFields(companyId, { letterType: 'INCREMENT_LETTER', employeeId: rev.employeeId, purpose: 'Salary revision', ...inc });
  if (!built.ok) return { error: built.error };
  const { publishedLetterTemplate, renderLetterFromTemplate, wordingFor } = await import('@/lib/doc-templates/templates');
  const editable = await publishedLetterTemplate(companyId, 'INCREMENT_LETTER');
  if (editable) {
    const { pdf } = await renderLetterFromTemplate({
      companyId,
      docType: 'INCREMENT_LETTER',
      content: wordingFor(editable.content, built.fields.match ?? {}, undefined),
      letter: { ...built.fields, companyId },
      mode: 'preview',
    });
    return pdf;
  }
  const { generateLetterPdf, SPECS } = await import('@/lib/letters/generate-letter');
  return generateLetterPdf(SPECS.INCREMENT_LETTER.title, 'PREVIEW', { ...built.fields, companyId }, 'INCREMENT_LETTER');
}

export async function announceRevision(input: {
  companyId: number;
  revisionId: number;
  documents: AnnounceDoc[];
  sendNotification: boolean;
  notifyManager: boolean;
  actor: PlatformActor;
}): Promise<AnnounceResult> {
  const { companyId, revisionId, actor } = input;
  const base: AnnounceResult = { revisionId, employeeId: null, name: '', code: '', ok: false, documents: [], notification: 'NOT_ASKED' };

  const rev = await prisma.employeeSalaryRevision.findFirst({
    where: { id: revisionId, employee: { companyId, deletedAt: null } },
    select: { employeeId: true },
  });
  if (!rev) return { ...base, error: 'Salary revision not found' };
  const doc = await ctcBreakupData(rev.employeeId, revisionId);
  if ('error' in doc) return { ...base, employeeId: rev.employeeId, error: doc.error ?? 'Not found' };
  const out: AnnounceResult = { ...base, employeeId: rev.employeeId, name: doc.employee.name, code: doc.employee.code };

  try {
    const inc = await incrementInputs(rev.employeeId, revisionId, doc.revision.effectiveFrom, doc.figures.annualCtc);

    if (input.documents.includes('INCREMENT_LETTER')) {
      const built = await buildLetterFields(companyId, { letterType: 'INCREMENT_LETTER', employeeId: rev.employeeId, purpose: 'Salary revision', ...inc });
      if (!built.ok) throw new Error(built.error);
      const issued = await issueHrLetter({ companyId, letterType: 'INCREMENT_LETTER', employeeId: rev.employeeId, fields: built.fields, actor, purpose: 'Salary revision' });
      out.documents.push({ type: 'INCREMENT_LETTER', referenceNo: issued.referenceNo, platformDocumentId: issued.platformDocumentId });
    }

    if (input.documents.includes('CTC_BREAKUP')) {
      const pdf = await generateCtcBreakupPdf(doc.fields);
      await ensureDocumentType(companyId, 'CTC_BREAKUP', {
        name: 'CTC Break-Up',
        category: 'EMPLOYMENT',
        businessCategory: 'LETTERS_CERTIFICATES',
        uploadMode: 'HR_ONLY',
        appliesToEntity: 'EMPLOYEE',
        documentClass: 'CONFIDENTIAL',
        verificationRequired: false,
        allowedFileTypes: 'pdf',
        maxFileSizeMb: 10,
      });
      const filed = await indexGeneratedPdf({
        companyId,
        documentTypeCode: 'CTC_BREAKUP',
        ownerEntityType: 'EMPLOYEE',
        ownerEntityId: rev.employeeId,
        fileName: doc.fileName,
        bytes: Buffer.from(pdf),
        actor: { ...actor, source: 'system' },
      });
      out.documents.push({ type: 'CTC_BREAKUP', referenceNo: null, platformDocumentId: filed?.id ?? null });
    }

    const mailOn = input.sendNotification ? await salaryRevisedMailActive(companyId) : false;
    const activity = await prisma.employeeActivity.create({
      data: {
        employeeId: rev.employeeId,
        activityType: ANNOUNCED_ACTIVITY,
        module: 'salary',
        performedByUserId: actor.userId ?? null,
        relatedRecordId: revisionId,
        source: 'web',
        newValue: JSON.stringify({
          effectiveFrom: doc.revision.effectiveFrom.toISOString().slice(0, 10),
          annualCtc: doc.figures.annualCtc,
          documents: out.documents,
          notification: !input.sendNotification ? 'not sent' : mailOn ? 'sent' : 'mail not set up',
          managerCopied: input.sendNotification && mailOn && input.notifyManager,
        }).slice(0, 2000),
        remarks: [
          out.documents.map((d) => (d.type === 'INCREMENT_LETTER' ? `Increment letter ${d.referenceNo ?? ''}`.trim() : 'CTC break-up')).join(', ') || 'No documents',
          !input.sendNotification ? 'not notified' : mailOn ? 'notified' : '"Salary revised" mail not set up',
        ].join(' · '),
      },
      select: { id: true },
    });

    if (!input.sendNotification) out.notification = 'NOT_ASKED';
    else if (!mailOn) out.notification = 'OFF';
    else {
      try {
        await notify(companyId, SALARY_REVISED_EVENT, {
          moduleCode: 'PAYR',
          subjectEmpId: rev.employeeId,
          sourceEntityType: 'EMPLOYEE_ACTIVITY',
          sourceEntityId: activity.id,
          correlationId: `salrev-${revisionId}-${activity.id}`,
          linkPath: '/ess/documents',
          recipients: input.notifyManager ? ['SUBJECT_MANAGER_L1'] : [],
          data: {
            Salary: {
              EffectiveFrom: showDate(doc.revision.effectiveFrom),
              AnnualCtc: rupees(doc.figures.annualCtc),
              MonthlyCtc: rupees(doc.figures.monthlyCtc),
              PreviousAnnualCtc: inc.prevAnnual != null ? rupees(inc.prevAnnual) : '',
              Increase: inc.prevAnnual != null ? rupees(doc.figures.annualCtc - inc.prevAnnual) : '',
              IncreasePercent: inc.incrementPercentText ?? '',
              GrossMonthly: rupees(doc.figures.gross),
              NetMonthly: rupees(doc.figures.net),
              FinancialYear: doc.revision.financialYear ?? '',
              Documents: out.documents.map((d) => (d.type === 'INCREMENT_LETTER' ? 'Increment letter' : 'CTC break-up')).join(', '),
            },
          },
        });
        out.notification = 'QUEUED';
      } catch (err) {
        console.error('[salary-announce] notify failed', err);
        out.notification = 'FAILED';
      }
    }
    out.ok = true;
    return out;
  } catch (err) {
    return { ...out, ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/** Latest announcement per revision, for the Salary Details table and the bulk page. */
export async function announcementsFor(revisionIds: number[]): Promise<Record<number, { at: string; summary: string }>> {
  if (!revisionIds.length) return {};
  const rows = await prisma.employeeActivity.findMany({
    where: { activityType: ANNOUNCED_ACTIVITY, relatedRecordId: { in: revisionIds } },
    orderBy: { activityAt: 'desc' },
    select: { relatedRecordId: true, activityAt: true, remarks: true },
  });
  const out: Record<number, { at: string; summary: string }> = {};
  for (const r of rows) {
    if (r.relatedRecordId != null && !out[r.relatedRecordId]) out[r.relatedRecordId] = { at: r.activityAt.toISOString(), summary: r.remarks ?? '' };
  }
  return out;
}
