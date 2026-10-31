/**
 * POST /api/payroll/bank-mail/send
 *   { runId, bank, to, cc?, subject, body, attachLetter, attachBankFile }
 *
 * Mails one bank its salary credit request, with the letter PDF and/or the
 * bank file attached. Only for a run whose figures are final (APPROVED /
 * LOCKED / POSTED). Every attempt — sent or failed — is logged in
 * BankMailDispatch. Needs payroll.processing.approve.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { isMailConfigured } from '@/lib/email/mailConfig';
import { sendEmail } from '@/lib/email/sendEmail';
import { buildBankFile, buildBankLetter, encodeBankFileAttachment, prepareBankMail } from '@/lib/payroll/bank-mail-data';
import {
  MAX_BODY_LENGTH,
  MAX_SUBJECT_LENGTH,
  SENDABLE_RUN_STATUSES,
  bankFileAttachmentName,
  letterFileName,
  parseEmailList,
  renderSubject,
  renderText,
  textToHtml,
} from '@/lib/payroll/bank-mail';

export async function POST(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'payroll.processing.approve');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const input = await request.json().catch(() => null);
  if (!input || typeof input !== 'object') return NextResponse.json({ error: 'Invalid request' }, { status: 400 });

  const runId = Number(input.runId);
  const bank = typeof input.bank === 'string' ? input.bank.trim() : '';
  if (!Number.isInteger(runId) || runId <= 0 || !bank) {
    return NextResponse.json({ error: 'runId and bank are required' }, { status: 400 });
  }
  const to = parseEmailList(input.to, { required: true, label: 'To' });
  if (!to.ok) return NextResponse.json({ error: to.error }, { status: 400 });
  const cc = parseEmailList(input.cc, { label: 'Cc' });
  if (!cc.ok) return NextResponse.json({ error: cc.error }, { status: 400 });
  if (typeof input.subject !== 'string' || typeof input.body !== 'string') {
    return NextResponse.json({ error: 'Subject and body are required' }, { status: 400 });
  }
  if (input.subject.length > 2000 || input.body.length > MAX_BODY_LENGTH * 2) {
    return NextResponse.json({ error: 'Subject or body is too long' }, { status: 400 });
  }
  const attachLetter = input.attachLetter === true;
  const attachBankFile = input.attachBankFile === true;

  const userId = Number(request.headers.get('x-user-id')) || 0;
  const prepared = await prepareBankMail(scope.companyId, runId, bank, userId);
  if (!prepared.ok) return NextResponse.json({ error: prepared.error }, { status: prepared.status });
  const { run, row, branch, values } = prepared;

  if (!SENDABLE_RUN_STATUSES.includes(run.status)) {
    return NextResponse.json({ error: `The payroll run is ${run.status} - approve it before mailing the bank` }, { status: 409 });
  }
  if (!(await isMailConfigured())) {
    return NextResponse.json({ error: 'Outgoing mail is not set up. Configure it under Admin > Email Configuration first.' }, { status: 400 });
  }

  // Fill any placeholders still in the text (idempotent on already-filled text).
  const subject = renderSubject(input.subject, values);
  const text = renderText(input.body, values).trim();
  if (!subject) return NextResponse.json({ error: 'Subject is required' }, { status: 400 });
  if (subject.length > MAX_SUBJECT_LENGTH) return NextResponse.json({ error: `Subject is too long (max ${MAX_SUBJECT_LENGTH})` }, { status: 400 });
  if (!text) return NextResponse.json({ error: 'Body is required' }, { status: 400 });
  if (text.length > MAX_BODY_LENGTH) return NextResponse.json({ error: `Body is too long (max ${MAX_BODY_LENGTH})` }, { status: 400 });

  const attachments: { filename: string; content: Buffer; contentType?: string }[] = [];
  if (attachLetter) {
    const pdf = await buildBankLetter(scope.companyId, run, row, branch);
    attachments.push({ filename: letterFileName(row.bank, run), content: Buffer.from(pdf), contentType: 'application/pdf' });
  }
  if (attachBankFile) {
    const file = await buildBankFile(scope.companyId, run, { onlyBank: row.bank });
    if (!file.ok) return NextResponse.json({ error: file.error }, { status: file.status });
    if (file.withBank === 0) {
      return NextResponse.json({ error: `No payable employees with account numbers at ${row.bank} for the bank file` }, { status: 400 });
    }
    const enc = await encodeBankFileAttachment(file);
    attachments.push({ filename: bankFileAttachmentName(row.bank, run, enc.ext), content: enc.content, contentType: enc.contentType });
  }

  const toEmails = to.emails.join(', ');
  const ccEmails = cc.emails.join(', ');
  const result = await sendEmail({
    to: toEmails,
    ...(ccEmails ? { cc: ccEmails } : {}),
    subject,
    text,
    html: textToHtml(text),
    attachments,
  });

  const status = result.ok ? 'SENT' : 'FAILED';
  const error = result.ok ? null : result.error.slice(0, 500);
  await prisma.bankMailDispatch.create({
    data: {
      companyId: scope.companyId,
      payrollRunId: run.id,
      bankName: row.bank,
      toEmails,
      ccEmails: ccEmails || null,
      subject,
      body: text,
      attachments: attachments.map((a) => a.filename).join(', ').slice(0, 500) || null,
      status,
      error,
      sentByUserId: userId || null,
    },
  });

  return NextResponse.json({ ok: result.ok, status, error }, { status: result.ok ? 200 : 502 });
}
