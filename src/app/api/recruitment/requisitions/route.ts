/**
 * Manpower Requisitions (BRD §2/§3).
 *
 * GET  /api/recruitment/requisitions?status=&mine=1&search=&page=&limit=
 * POST /api/recruitment/requisitions            — creates a Draft with a unique MRF number
 *
 * A requisition is edited/cancelled while Draft or Rejected, submitted through
 * …/:id/submit (which builds the approval chain from the Recruitment Approval
 * Matrix), and — once Approved — converted to a Job Opening by HR.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requisitionSchema } from '@/lib/validations/recruitment';
import { allocateRequisitionNo } from '@/lib/recruitment/requisition-sequence';
import { latestChain } from '@/lib/recruitment/approval-chain';
import { resolveApprovers } from '@/lib/recruitment/approval-notify';
import { getCompanyId } from '@/lib/companyScope';

const requisitionInclude = {
  department: { select: { id: true, name: true, code: true } },
  designation: { select: { id: true, name: true, code: true } },
  location: { select: { id: true, name: true } },
  raisedBy: { select: { id: true, email: true } },
  jobOpenings: { where: { deletedAt: null }, select: { id: true, jobCode: true, title: true, status: true } },
} as const;

export async function GET(request: NextRequest) {
  // Security audit 2026-11-07 (H6): company-scoped.
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { companyId } = scope;
  const { searchParams } = new URL(request.url);
  const page = Math.max(1, parseInt(searchParams.get('page') ?? '1', 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(searchParams.get('limit') ?? '20', 10) || 20));
  const status = searchParams.get('status')?.trim();
  const search = searchParams.get('search')?.trim();
  const userId = Number(request.headers.get('x-user-id')) || null;

  const where = {
    deletedAt: null,
    // Security audit 2026-11-07 (H6): company-scoped. Legacy rows (companyId NULL) stay visible.
    AND: [{ OR: [{ companyId }, { companyId: null }] }],
    ...(status ? { status } : {}),
    ...(searchParams.get('mine') === '1' && userId ? { raisedByUserId: userId } : {}),
    ...(search ? { OR: [{ title: { contains: search } }, { requisitionNo: { contains: search } }] } : {}),
  };

  const [rows, total] = await Promise.all([
    prisma.manpowerRequisition.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: { createdAt: 'desc' },
      include: requisitionInclude,
    }),
    prisma.manpowerRequisition.count({ where }),
  ]);

  // Where each pending request currently stands in its approval chain.
  const data = await Promise.all(
    rows.map(async (r) => {
      if (r.status !== 'Pending Approval') return { ...r, approvalStep: null };
      const chain = await latestChain('Requisition', r.id);
      const step = chain.find((s) => s.status === 'Pending');
      if (!step) return { ...r, approvalStep: null };
      const who = await resolveApprovers(step, { companyId: r.companyId, excludeUserId: r.raisedByUserId });
      return {
        ...r,
        approvalStep: { level: step.approvalLevel, of: chain.length, dueAt: step.dueAt, approver: who.label, general: who.general },
      };
    }),
  );

  return NextResponse.json({ data, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
}

export async function POST(request: NextRequest) {
  const parsed = requisitionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }
  const userId = Number(request.headers.get('x-user-id')) || null;
  // Security audit 2026-11-07 (H6): company-scoped — via getCompanyId, never a silent NULL.
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { companyId } = scope;

  const requisitionNo = await allocateRequisitionNo();
  const record = await prisma.manpowerRequisition.create({
    data: {
      ...parsed.data,
      requisitionNo,
      companyId,
      raisedByUserId: userId,
      status: 'Draft',
    },
    include: requisitionInclude,
  });
  return NextResponse.json(record, { status: 201 });
}
