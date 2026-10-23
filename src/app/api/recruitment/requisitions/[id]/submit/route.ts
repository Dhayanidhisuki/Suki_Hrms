/**
 * POST /api/recruitment/requisitions/:id/submit
 * Draft / Rejected → Pending Approval. Builds the approval chain from the
 * Recruitment Approval Matrix (process "Recruitment") for the requisition's
 * department, designation, employment type and top salary.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { activeStep, latestChain, startChain } from '@/lib/recruitment/approval-chain';
import { notifyRequisitionAwaiting } from '@/lib/recruitment/approval-notify';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const req = await prisma.manpowerRequisition.findFirst({ where: { id: parseInt(id), deletedAt: null } });
  if (!req) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (req.status !== 'Draft' && req.status !== 'Rejected') {
    return NextResponse.json({ error: `This requisition is ${req.status.toLowerCase()}, so it cannot be submitted for approval.` }, { status: 409 });
  }

  const userId = Number(request.headers.get('x-user-id')) || null;
  if (req.raisedByUserId && userId && req.raisedByUserId !== userId && request.headers.get('x-is-superadmin') !== 'true') {
    return NextResponse.json({ error: 'Only the person who raised this requisition can submit it.' }, { status: 403 });
  }

  const result = await prisma.$transaction(async (tx) => {
    const chain = await startChain(tx, 'Requisition', req.id, {
      departmentId: req.departmentId,
      designationId: req.designationId,
      employmentType: req.employmentType,
      amount: req.maxSalary != null ? Number(req.maxSalary) : req.minSalary != null ? Number(req.minSalary) : null,
    });
    await tx.manpowerRequisition.update({
      where: { id: req.id },
      data: { status: 'Pending Approval', approvalRound: chain.round, submittedAt: new Date(), rejectionReason: null, decidedAt: null },
    });
    return chain;
  });

  // Tell the first-level approver(s); the answer also says who the request is waiting on.
  const chain = await latestChain('Requisition', req.id);
  const first = activeStep(chain);
  const awaiting = first ? await notifyRequisitionAwaiting(req.id, first, chain.length) : null;

  return NextResponse.json({
    message: 'Submitted for approval',
    steps: result.steps,
    awaiting: awaiting ? { label: awaiting.label, general: awaiting.general, people: awaiting.people.map((p) => p.name) } : null,
    // True when no Approval Matrix rule matched, so a single general approval step was used.
    usedFallback: result.fallback,
  });
}
