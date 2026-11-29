/**
 * Documents a mail trigger attaches (MailAttachmentRule — Masters →
 * Communication → Document Templates → "Used in mails").
 *
 * Letters are attached as the person's latest issued copy from the Document
 * Module (the same PDF HR issued); a payslip is made for the payroll run the
 * notification is about. A document already attached by the sending code (the
 * offer mail attaches its offer letter itself) is not attached twice.
 *
 * onFailure: BLOCK — the mail is not sent when a document can't be found;
 * SEND — it goes without it and the failure is reported.
 */

import { prisma } from '@/lib/prisma';
import { readStoredFile } from '@/lib/file-storage';
import { DOC_TYPE_INFO, isLetterDocType, isEditableDocType } from './content';

export type FileAttachment = { filename: string; content: Buffer; contentType: string };

export type MailAttachmentResult = {
  attachments: FileAttachment[];
  /** Documents that could not be attached, by label. */
  failed: string[];
  onFailure: 'BLOCK' | 'SEND';
};

export async function attachmentRule(companyId: number, triggerCode: string) {
  const rule = await prisma.mailAttachmentRule.findUnique({ where: { companyId_triggerCode: { companyId, triggerCode } } }).catch(() => null);
  if (!rule?.isEnabled) return null;
  const docTypes = rule.docTypes.split(',').map((d) => d.trim()).filter(isEditableDocType);
  return docTypes.length ? { docTypes, onFailure: (rule.onFailure === 'SEND' ? 'SEND' : 'BLOCK') as 'BLOCK' | 'SEND' } : null;
}

/** The person's latest filed copy of a letter, from the Document Module. */
async function latestFiledLetter(companyId: number, docType: string, owner: { type: 'CANDIDATE' | 'EMPLOYEE'; id: number }): Promise<FileAttachment | null> {
  const { letterDocumentTypeCode } = await import('@/lib/letters/generate-letter');
  if (!isLetterDocType(docType)) return null;
  const code = letterDocumentTypeCode(docType, owner.type);
  const type = await prisma.platformDocumentType.findFirst({ where: { companyId, code }, select: { id: true } });
  if (!type) return null;
  const doc = await prisma.platformDocument.findFirst({
    where: { companyId, documentTypeId: type.id, ownerEntityType: owner.type, ownerEntityId: owner.id, deletedAt: null, supersededByDocumentId: null },
    orderBy: { createdAt: 'desc' },
    select: { storageKey: true },
  });
  if (!doc) return null;
  try {
    const content = await readStoredFile(doc.storageKey);
    return { filename: `${DOC_TYPE_INFO[docType].label.replace(/[^A-Za-z0-9 ]+/g, '').replace(/\s+/g, '-')}.pdf`, content, contentType: 'application/pdf' };
  } catch {
    return null;
  }
}

async function payslipFor(companyId: number, employeeId: number, runId: number): Promise<FileAttachment | null> {
  const { generatePayslipPdf, loadPayslip } = await import('@/lib/payroll/payslip-pdf');
  const data = await loadPayslip(companyId, runId, employeeId).catch(() => null);
  if (!data) return null;
  const pdf = await generatePayslipPdf(data);
  return { filename: `Payslip-${data.year}-${String(data.month).padStart(2, '0')}.pdf`, content: Buffer.from(pdf), contentType: 'application/pdf' };
}

/** The files a salary revision announcement issued, for the employee's mail. */
async function announcedDocuments(companyId: number, employeeId: number, activityId: number): Promise<MailAttachmentResult> {
  const out: MailAttachmentResult = { attachments: [], failed: [], onFailure: 'SEND' };
  const activity = await prisma.employeeActivity.findFirst({
    where: { id: activityId, employeeId, activityType: 'salary_revision_announced' },
    select: { newValue: true },
  });
  let docs: { type: string; referenceNo: string | null; platformDocumentId: number | null }[] = [];
  try {
    docs = JSON.parse(activity?.newValue ?? '{}').documents ?? [];
  } catch {
    docs = [];
  }
  for (const d of docs) {
    const label = d.type === 'INCREMENT_LETTER' ? 'Increment letter' : 'CTC break-up';
    const file = d.platformDocumentId
      ? await prisma.platformDocument.findFirst({
          where: { id: d.platformDocumentId, companyId, ownerEntityType: 'EMPLOYEE', ownerEntityId: employeeId, deletedAt: null },
          select: { storageKey: true },
        })
      : null;
    if (!file) {
      out.failed.push(label);
      continue;
    }
    try {
      const content = await readStoredFile(file.storageKey);
      const name = d.type === 'INCREMENT_LETTER' ? `Increment-Letter${d.referenceNo ? `-${d.referenceNo.replace(/[^\w.-]+/g, '-')}` : ''}.pdf` : 'CTC-Break-Up.pdf';
      out.attachments.push({ filename: name, content, contentType: 'application/pdf' });
    } catch {
      out.failed.push(label);
    }
  }
  return out;
}

/**
 * The documents to attach to one mail, or null when the trigger attaches
 * nothing. `already` are attachments the sender added itself.
 */
export async function documentsForMail(input: {
  companyId: number;
  triggerCode: string;
  candidateId?: number | null;
  employeeId?: number | null;
  sourceEntityType?: string | null;
  sourceEntityId?: number | null;
  already?: { content: Buffer | Uint8Array }[];
}): Promise<MailAttachmentResult | null> {
  // A salary revision announcement attaches exactly the documents issued with it
  // (listed on its EmployeeActivity row — src/lib/salaryAnnounce.ts), only on the
  // employee's own copy.
  if (input.triggerCode === 'SALARY_REVISED' && input.sourceEntityType === 'EMPLOYEE_ACTIVITY' && input.sourceEntityId && input.employeeId) {
    return announcedDocuments(input.companyId, input.employeeId, input.sourceEntityId);
  }
  const rule = await attachmentRule(input.companyId, input.triggerCode);
  if (!rule) return null;
  const out: MailAttachmentResult = { attachments: [], failed: [], onFailure: rule.onFailure };
  const isDuplicate = (a: FileAttachment) => (input.already ?? []).some((b) => Buffer.from(b.content).equals(a.content));

  for (const docType of rule.docTypes) {
    let file: FileAttachment | null = null;
    try {
      if (isLetterDocType(docType)) {
        const owner = input.candidateId
          ? { type: 'CANDIDATE' as const, id: input.candidateId }
          : input.employeeId
            ? { type: 'EMPLOYEE' as const, id: input.employeeId }
            : null;
        file = owner ? await latestFiledLetter(input.companyId, docType, owner) : null;
      } else if (docType === 'PAYSLIP' && input.employeeId && input.sourceEntityType === 'PAYROLL_RUN' && input.sourceEntityId) {
        file = await payslipFor(input.companyId, input.employeeId, input.sourceEntityId);
      }
    } catch {
      file = null;
    }
    if (!file) out.failed.push(DOC_TYPE_INFO[docType].label);
    else if (!isDuplicate(file)) out.attachments.push(file);
  }
  return out;
}

/**
 * A recruitment mail that goes to the candidate themself (not to an
 * interviewer, HR or an approver) — the only recruitment mails that may carry
 * the candidate's letters.
 */
export async function isCandidateMail(code: string): Promise<boolean> {
  const { catalogTrigger } = await import('@/lib/email/mail-catalog');
  const t = catalogTrigger(code);
  return Boolean(t && t.group === 'Recruitment' && /^(candidate|intern|new employee)\b/i.test(t.recipients.trim()));
}

/** The mail triggers a document type can be attached to, for the "Used in mails" settings. */
export async function attachmentTriggers(companyId: number) {
  const { CATALOG } = await import('@/lib/email/mail-catalog');
  const events = await prisma.notificationEvent.findMany({
    where: { companyId, isActive: true, emailEnabled: true },
    select: { code: true, name: true },
    orderBy: { name: 'asc' },
  });
  const candidateMails = [];
  for (const t of CATALOG) if (await isCandidateMail(t.code)) candidateMails.push({ code: t.code, name: t.name, group: 'Recruitment', person: t.recipients });
  return [
    ...candidateMails,
    ...events.map((e) => ({ code: e.code, name: e.name, group: 'Notifications', person: 'the employee it is about (never managers or HR copied)' })),
  ];
}
