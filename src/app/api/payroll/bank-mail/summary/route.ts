/**
 * GET /api/payroll/bank-mail/summary?runId=X
 *
 * What the "Send to Bank" page shows for a run: per bank the employee count,
 * net total, the saved contact (if any) and the latest dispatch, plus whether
 * the run is final enough to mail and whether outgoing mail is set up.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { isMailConfigured } from '@/lib/email/mailConfig';
import { loadRunBankRows } from '@/lib/payroll/bank-mail-data';
import { SENDABLE_RUN_STATUSES, findContact } from '@/lib/payroll/bank-mail';

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'payroll.processing.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const runId = Number(new URL(request.url).searchParams.get('runId'));
  if (!Number.isInteger(runId) || runId <= 0) return NextResponse.json({ error: 'runId is required' }, { status: 400 });

  const run = await prisma.payrollRun.findFirst({ where: { id: runId, companyId: scope.companyId }, select: { id: true, year: true, month: true, status: true } });
  if (!run) return NextResponse.json({ error: 'Payroll run not found' }, { status: 404 });

  const [{ rows }, contacts, dispatches, mailConfigured] = await Promise.all([
    loadRunBankRows(runId),
    prisma.bankMailContact.findMany({ where: { companyId: scope.companyId, isActive: true } }),
    prisma.bankMailDispatch.findMany({ where: { companyId: scope.companyId, payrollRunId: runId }, orderBy: { sentAt: 'desc' }, take: 200 }),
    isMailConfigured(),
  ]);

  const banks = rows.map((r) => {
    const contact = findContact(contacts, r.bank);
    const mine = dispatches.filter((d) => d.bankName.toLowerCase() === r.bank.toLowerCase());
    const last = mine[0];
    return {
      bank: r.bank,
      count: r.count,
      totalNet: r.totalNet,
      contact: contact ? { id: contact.id, toEmails: contact.toEmails, ccEmails: contact.ccEmails, contactName: contact.contactName } : null,
      lastDispatch: last ? { status: last.status, sentAt: last.sentAt, error: last.error } : null,
      sentCount: mine.filter((d) => d.status === 'SENT').length,
    };
  });

  return NextResponse.json({
    run,
    canSend: SENDABLE_RUN_STATUSES.includes(run.status),
    mailConfigured,
    banks,
  });
}
