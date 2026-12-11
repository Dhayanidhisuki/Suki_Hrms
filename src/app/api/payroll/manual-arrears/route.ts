/**
 * GET  /api/payroll/manual-arrears
 * POST /api/payroll/manual-arrears
 *
 * List and create manual arrears (ALLOWANCE, DEDUCTION_REVERSAL,
 * ATTENDANCE, INCENTIVE, MANUAL — BRD §5). Approval: src/lib/manualArrearApproval.ts.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId, findEmployeeInCompany } from '@/lib/companyScope';
import { chainStart, loadChain } from '@/lib/approvalChainEngine';
import { flowOnHoldResponse } from '@/lib/approvalFlowAccess';
import { ARREAR_FLOW, appendHistory, notifyApprovers, parseHistory, pendingState, sinceLastEdit, stageLabels, userNames } from '@/lib/manualArrearApproval';

const createSchema = z.object({
  employeeId: z.coerce.number().int().positive(),
  arrearType: z.enum(['ALLOWANCE', 'DEDUCTION_REVERSAL', 'ATTENDANCE', 'INCENTIVE', 'MANUAL']),
  amountType: z.enum(['EARNING', 'DEDUCTION']).default('EARNING'),
  amount: z.coerce.number().min(0.01),
  arrearYear: z.coerce.number().int().min(2000).max(2100),
  arrearMonth: z.coerce.number().int().min(1).max(12),
  description: z.string().max(500).optional().nullable(),
});

export async function GET(request: NextRequest) {
  const viewErr = await checkSpecificPermission(request, 'payroll.processing.view');
  const canManage = (await checkSpecificPermission(request, 'payroll.processing.manage')) === null;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { searchParams } = new URL(request.url);
  const status = searchParams.get('status');
  const where: Record<string, unknown> = { companyId: scope.companyId };
  if (status) where.status = status;

  const rows = await prisma.manualArrear.findMany({
    // Without the view permission, only what is waiting for this approver (below).
    where: viewErr ? { ...where, status: 'PENDING' } : where,
    include: {
      employee: { select: { id: true, oldEmployeeCode: true, firstName: true, lastName: true } },
    },
    orderBy: { createdAt: 'desc' },
  });

  const chain = await loadChain(scope.companyId, ARREAR_FLOW);
  const [labels, names] = await Promise.all([
    stageLabels(chain),
    userNames(rows.flatMap((r) => [r.createdByUserId, r.approvedByUserId, ...parseHistory(r.approvalHistory).map((h) => h.userId)])),
  ]);
  const nameOf = (id: number | null | undefined) => (id ? (names.get(id) ?? null) : null);

  const data = [];
  for (const { approvalHistory, ...r } of rows) {
    // Approvals given before the last edit no longer count, so they aren't shown.
    const history = sinceLastEdit(parseHistory(approvalHistory));
    const state = r.status === 'PENDING' ? await pendingState(request, scope.companyId, { ...r, approvalHistory }, chain) : null;
    if (viewErr && !state?.canAct) continue;
    const rejectedBy = history.filter((h) => h.action === 'rejected').at(-1);
    const approvers = history.filter((h) => h.action === 'approved').map((h) => nameOf(h.userId)).filter(Boolean);
    data.push({
      ...r,
      addedBy: nameOf(r.createdByUserId),
      approvedBy: approvers.length ? approvers.join(', ') : nameOf(r.approvedByUserId),
      rejectedBy: nameOf(rejectedBy?.userId),
      waitingFor: state ? (state.stage ? (labels.get(state.stage.stageOrder) ?? 'Approver') : 'HR') : null,
      canAct: state?.canAct ?? false,
    });
  }
  if (viewErr && data.length === 0) return viewErr;

  return NextResponse.json({ data, canManage });
}

export async function POST(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'payroll.processing.manage');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const held = await flowOnHoldResponse(scope.companyId, ARREAR_FLOW);
  if (held) return held;

  const parsed = createSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  if (!(await findEmployeeInCompany(parsed.data.employeeId, scope.companyId))) {
    return NextResponse.json({ error: 'Employee not found' }, { status: 404 });
  }

  const userId = Number(request.headers.get('x-user-id'));
  // Masters > Approval Chain: with approvers set, start at Approver 1.
  const start = await chainStart(scope.companyId, ARREAR_FLOW, parsed.data.employeeId);
  const record = await prisma.manualArrear.create({
    data: {
      ...parsed.data,
      companyId: scope.companyId,
      description: parsed.data.description ?? null,
      createdByUserId: userId,
      approvalStage: start?.stage ?? null,
      approvalHistory: appendHistory(null, 'added', userId),
    },
    include: {
      employee: { select: { oldEmployeeCode: true, firstName: true, lastName: true } },
    },
  });

  await notifyApprovers(scope.companyId, record);

  return NextResponse.json(record, { status: 201 });
}
