/**
 * GET /api/payroll/bank-mail/dispatches?runId=X
 *
 * The send log for a run (newest first) — who was mailed what, and whether
 * it went out. Needs payroll.processing.view.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'payroll.processing.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const runId = Number(new URL(request.url).searchParams.get('runId'));
  if (!Number.isInteger(runId) || runId <= 0) return NextResponse.json({ error: 'runId is required' }, { status: 400 });

  const rows = await prisma.bankMailDispatch.findMany({
    where: { companyId: scope.companyId, payrollRunId: runId },
    orderBy: { sentAt: 'desc' },
    take: 200,
  });

  // Show who sent it without a relation: one lookup for the distinct senders.
  const ids = [...new Set(rows.map((r) => r.sentByUserId).filter((v): v is number => v != null))];
  const users = ids.length ? await prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, email: true } }) : [];
  const email = new Map(users.map((u) => [u.id, u.email]));

  return NextResponse.json({
    data: rows.map((r) => ({
      id: r.id,
      bankName: r.bankName,
      toEmails: r.toEmails,
      ccEmails: r.ccEmails,
      subject: r.subject,
      attachments: r.attachments,
      status: r.status,
      error: r.error,
      sentAt: r.sentAt,
      sentBy: r.sentByUserId != null ? email.get(r.sentByUserId) ?? null : null,
    })),
  });
}
