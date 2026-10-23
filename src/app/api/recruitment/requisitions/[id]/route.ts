/**
 * Manpower Requisition [id] — GET (with approval chain), PUT (edit while
 * Draft/Rejected), DELETE (cancel).
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requisitionSchema } from '@/lib/validations/recruitment';
import { latestChain } from '@/lib/recruitment/approval-chain';
import { GENERAL_APPROVER_LABEL } from '@/lib/recruitment/approval-notify';

const include = {
  department: { select: { id: true, name: true, code: true } },
  designation: { select: { id: true, name: true, code: true } },
  location: { select: { id: true, name: true } },
  raisedBy: { select: { id: true, email: true } },
  jobOpenings: { where: { deletedAt: null }, select: { id: true, jobCode: true, title: true, status: true } },
} as const;

export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const record = await prisma.manpowerRequisition.findFirst({ where: { id: parseInt(id), deletedAt: null }, include });
  if (!record) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const chain = await latestChain('Requisition', record.id);
  const approverIds = chain.map((s) => s.approverId).filter((x): x is number => x != null);
  const approvers = approverIds.length
    ? await prisma.employee.findMany({ where: { id: { in: approverIds } }, select: { id: true, firstName: true, lastName: true } })
    : [];
  const name = new Map(approvers.map((e) => [e.id, `${e.firstName} ${e.lastName}`]));

  return NextResponse.json({
    ...record,
    approvals: chain.map((s) => ({
      id: s.id,
      level: s.approvalLevel,
      approverType: s.approverType,
      approverName: s.approverType === 'Employee' && s.approverId ? name.get(s.approverId) ?? null : GENERAL_APPROVER_LABEL,
      // No Approval Matrix rule matched this request, so the general pool decides it.
      general: s.matrixId == null,
      mandatory: s.mandatory,
      status: s.status,
      dueAt: s.dueAt,
      decidedAt: s.decidedAt,
      remarks: s.remarks,
    })),
  });
}

export async function PUT(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const existing = await prisma.manpowerRequisition.findFirst({ where: { id: parseInt(id), deletedAt: null } });
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (existing.status !== 'Draft' && existing.status !== 'Rejected') {
    return NextResponse.json({ error: `This requisition is ${existing.status.toLowerCase()}, so it can no longer be edited.` }, { status: 409 });
  }

  const userId = Number(request.headers.get('x-user-id')) || null;
  if (existing.raisedByUserId && userId && existing.raisedByUserId !== userId && request.headers.get('x-is-superadmin') !== 'true') {
    return NextResponse.json({ error: 'Only the person who raised this requisition can edit it.' }, { status: 403 });
  }

  const parsed = requisitionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }
  const record = await prisma.manpowerRequisition.update({ where: { id: existing.id }, data: parsed.data, include });
  return NextResponse.json(record);
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const existing = await prisma.manpowerRequisition.findFirst({
    where: { id: parseInt(id), deletedAt: null },
    include: { jobOpenings: { where: { deletedAt: null }, select: { id: true } } },
  });
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (existing.jobOpenings.length > 0) {
    return NextResponse.json({ error: 'A job opening has been created from this requisition — close that first.' }, { status: 409 });
  }
  if (existing.status === 'Cancelled') return NextResponse.json({ error: 'Already cancelled.' }, { status: 409 });

  const userId = Number(request.headers.get('x-user-id')) || null;
  if (existing.raisedByUserId && userId && existing.raisedByUserId !== userId && request.headers.get('x-is-superadmin') !== 'true') {
    return NextResponse.json({ error: 'Only the person who raised this requisition can cancel it.' }, { status: 403 });
  }

  await prisma.$transaction([
    // Cancelling a pending request closes its open approval steps.
    prisma.recruitmentApproval.updateMany({
      where: { entityType: 'Requisition', entityId: existing.id, status: 'Pending' },
      data: { status: 'Skipped' },
    }),
    prisma.manpowerRequisition.update({ where: { id: existing.id }, data: { status: 'Cancelled' } }),
  ]);
  return NextResponse.json({ message: 'Cancelled' });
}
