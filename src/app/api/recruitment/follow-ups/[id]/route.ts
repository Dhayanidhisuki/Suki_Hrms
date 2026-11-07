/**
 * One follow-up — PATCH to reschedule, reassign, mark done or cancel.
 * PATCH /api/recruitment/follow-ups/:id
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { firstIssue, followUpUpdateSchema } from '@/lib/validations/recruitment';

const include = {
  candidate: { select: { id: true, applicationNo: true, firstName: true, lastName: true, mobile: true, email: true, currentStatus: { select: { statusName: true } } } },
  assignedTo: { select: { id: true, firstName: true, lastName: true } },
} as const;

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  // Security audit 2026-11-07 (H6): company-scoped.
  const company = getCompanyId(request);
  if ('error' in company) return company.error;
  const { id } = await params;
  const parsed = followUpUpdateSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: firstIssue(parsed.error), details: parsed.error.flatten() }, { status: 400 });
  }

  const existing = await prisma.candidateFollowUp.findFirst({ where: { id: parseInt(id), candidate: { OR: [{ companyId: company.companyId }, { companyId: null }] } } });
  if (!existing) return NextResponse.json({ error: 'Follow-up not found' }, { status: 404 });

  const closing = parsed.data.status && parsed.data.status !== 'Open' && existing.status === 'Open';
  const record = await prisma.candidateFollowUp.update({
    where: { id: existing.id },
    data: {
      ...parsed.data,
      ...(closing ? { completedAt: new Date() } : parsed.data.status === 'Open' ? { completedAt: null } : {}),
    },
    include,
  });

  if (closing) {
    await prisma.candidateActivityLog.create({
      data: {
        candidateId: record.candidateId,
        action: `Follow-up ${record.status === 'Done' ? 'done' : 'cancelled'} — ${record.type}`,
        remarks: record.outcome ?? record.notes,
        performedById: Number(request.headers.get('x-user-id')) || null,
      },
    });
  }
  return NextResponse.json(record);
}
