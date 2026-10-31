/**
 * POST /api/payroll/bank-mail/preview   { runId, bank }
 *
 * The draft that would go to one bank: recipients from the saved contact,
 * subject/body from the company's draft with this bank's figures filled in,
 * the placeholder values (so the page can re-render live while the user
 * edits), and the attachment file names. Sends nothing.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { isMailConfigured } from '@/lib/email/mailConfig';
import { bankFileExtension, prepareBankMail } from '@/lib/payroll/bank-mail-data';
import {
  DEFAULT_BODY,
  DEFAULT_SUBJECT,
  SENDABLE_RUN_STATUSES,
  bankFileAttachmentName,
  findContact,
  letterFileName,
  renderSubject,
  renderText,
} from '@/lib/payroll/bank-mail';

export async function POST(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'payroll.processing.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const input = await request.json().catch(() => null);
  const runId = Number(input?.runId);
  const bank = typeof input?.bank === 'string' ? input.bank.trim() : '';
  if (!Number.isInteger(runId) || runId <= 0 || !bank) {
    return NextResponse.json({ error: 'runId and bank are required' }, { status: 400 });
  }

  const userId = Number(request.headers.get('x-user-id')) || 0;
  const prepared = await prepareBankMail(scope.companyId, runId, bank, userId);
  if (!prepared.ok) return NextResponse.json({ error: prepared.error }, { status: prepared.status });

  const [template, contacts, mailConfigured] = await Promise.all([
    prisma.bankMailTemplate.findUnique({ where: { companyId: scope.companyId } }),
    prisma.bankMailContact.findMany({ where: { companyId: scope.companyId, isActive: true } }),
    isMailConfigured(),
  ]);
  const contact = findContact(contacts, prepared.row.bank);
  const { run, row, values } = prepared;

  return NextResponse.json({
    bank: row.bank,
    count: row.count,
    totalNet: row.totalNet,
    runStatus: run.status,
    canSend: SENDABLE_RUN_STATUSES.includes(run.status),
    mailConfigured,
    to: contact?.toEmails ?? '',
    cc: contact?.ccEmails ?? '',
    contactFound: Boolean(contact),
    subject: renderSubject(template?.subject ?? DEFAULT_SUBJECT, values),
    body: renderText(template?.body ?? DEFAULT_BODY, values),
    values,
    attachments: {
      letter: letterFileName(row.bank, run),
      bankFile: bankFileAttachmentName(row.bank, run, await bankFileExtension(scope.companyId)),
    },
  });
}
