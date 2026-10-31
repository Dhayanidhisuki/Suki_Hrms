/**
 * /api/payroll/bank-mail/template — the company's default "Send to Bank" mail
 * draft ({{placeholders}} are filled per bank at send time).
 *
 *   GET   the saved draft, else the built-in default (payroll.processing.view)
 *   PUT   save { subject, body } (payroll.processing.edit)
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { DEFAULT_BODY, DEFAULT_SUBJECT, MAX_BODY_LENGTH, MAX_SUBJECT_LENGTH, PLACEHOLDERS, unknownPlaceholders } from '@/lib/payroll/bank-mail';

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'payroll.processing.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const saved = await prisma.bankMailTemplate.findUnique({ where: { companyId: scope.companyId } });
  return NextResponse.json({
    subject: saved?.subject ?? DEFAULT_SUBJECT,
    body: saved?.body ?? DEFAULT_BODY,
    isDefault: !saved,
    defaults: { subject: DEFAULT_SUBJECT, body: DEFAULT_BODY },
    placeholders: PLACEHOLDERS,
  });
}

export async function PUT(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'payroll.processing.edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const input = await request.json().catch(() => null);
  const subject = typeof input?.subject === 'string' ? input.subject.replace(/[\r\n]+/g, ' ').trim() : '';
  const body = typeof input?.body === 'string' ? input.body.trim() : '';
  if (!subject) return NextResponse.json({ error: 'Subject is required' }, { status: 400 });
  if (subject.length > MAX_SUBJECT_LENGTH) return NextResponse.json({ error: `Subject is too long (max ${MAX_SUBJECT_LENGTH})` }, { status: 400 });
  if (!body) return NextResponse.json({ error: 'Body is required' }, { status: 400 });
  if (body.length > MAX_BODY_LENGTH) return NextResponse.json({ error: `Body is too long (max ${MAX_BODY_LENGTH})` }, { status: 400 });

  const bad = [...unknownPlaceholders(subject), ...unknownPlaceholders(body)];
  if (bad.length) {
    return NextResponse.json({ error: `Unknown placeholder: ${[...new Set(bad)].map((k) => `{{${k}}}`).join(', ')}` }, { status: 400 });
  }

  const userId = Number(request.headers.get('x-user-id')) || null;
  const saved = await prisma.bankMailTemplate.upsert({
    where: { companyId: scope.companyId },
    create: { companyId: scope.companyId, subject, body, updatedByUserId: userId },
    update: { subject, body, updatedByUserId: userId },
  });
  return NextResponse.json({ subject: saved.subject, body: saved.body, isDefault: false });
}
