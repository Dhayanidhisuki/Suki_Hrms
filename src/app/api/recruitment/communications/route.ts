/**
 * Communication Log API — list, create (BRD §5.5, §5.21).
 * Records all emails/notifications sent to candidates.
 * GET  /api/recruitment/communications?candidateId=
 * POST /api/recruitment/communications
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { communicationLogSchema } from '@/lib/validations/recruitment';
import { getCompanyId } from '@/lib/companyScope';

const include = {
  emailTemplate: { select: { id: true, templateName: true } },
} as const;

export async function GET(request: NextRequest) {
  // Security audit 2026-11-07 (H6): company-scoped.
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { companyId } = scope;
  const { searchParams } = new URL(request.url);
  const candidateId = searchParams.get('candidateId');
  const where: Record<string, unknown> = { candidate: { OR: [{ companyId }, { companyId: null }] } };
  if (candidateId) where.candidateId = parseInt(candidateId);
  const records = await prisma.communicationLog.findMany({
    where,
    orderBy: { sentAt: 'desc' },
    include,
  });
  return NextResponse.json({ data: records });
}

export async function POST(request: NextRequest) {
  // Security audit 2026-11-07 (H6): company-scoped.
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { companyId } = scope;
  const body = await request.json();
  const parsed = communicationLogSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }
  const owned = await prisma.candidate.findFirst({
    where: { id: parsed.data.candidateId, OR: [{ companyId }, { companyId: null }] },
    select: { id: true },
  });
  if (!owned) return NextResponse.json({ error: 'Candidate not found' }, { status: 404 });

  const record = await prisma.communicationLog.create({
    data: {
      candidateId: parsed.data.candidateId,
      emailTemplateId: parsed.data.emailTemplateId ?? null,
      eventType: parsed.data.eventType,
      toEmail: parsed.data.toEmail,
      subject: parsed.data.subject,
      body: parsed.data.body,
      status: parsed.data.status,
      sentAt: new Date(),
    },
    include,
  });

  return NextResponse.json(record, { status: 201 });
}
