/**
 * GET  /api/masters/approval-chain
 *   — list approval chain configs for this company.
 *   ?module=SHIFT_CHANGE (optional filter)
 * POST /api/masters/approval-chain
 *   — create or update an approval chain stage.
 *   Body: { module, stageName, stageOrder, approverType, approverRoleId?, approverUserId? }
 * PUT  /api/masters/approval-chain
 *   — replace a flow's whole approver list (Approver 1..N, any count).
 *   Body: { module, approvers: [{ approverType, approverRoleId?, approverUserId? }] }
 *   An empty list clears the flow: it goes back to its built-in behaviour.
 *   Overtime has none: its requests wait until approvers are set, and changing
 *   its approvers sends waiting days back to Approver 1.
 * DELETE /api/masters/approval-chain
 *   — delete a stage. Body: { id }
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { APPROVAL_FLOW_CODES } from '@/lib/approvalFlows';
import { restartWaitingOt } from '@/lib/otFlow';

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'masters.definition.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const moduleFilter = request.nextUrl.searchParams.get('module');
  const where: Record<string, unknown> = { companyId: scope.companyId };
  if (moduleFilter) where.module = moduleFilter;

  const data = await prisma.approvalChainConfig.findMany({
    where,
    orderBy: [{ module: 'asc' }, { stageOrder: 'asc' }],
  });

  return NextResponse.json({ data });
}

const createSchema = z.object({
  module: z.string().min(1).max(50),
  stageName: z.string().min(1).max(50),
  stageOrder: z.number().int().positive(),
  approverType: z.enum(['REPORTING_MANAGER', 'HR', 'ROLE', 'SPECIFIC_USER']),
  approverRoleId: z.number().int().positive().optional(),
  approverUserId: z.number().int().positive().optional(),
});

export async function POST(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'masters.definition.edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const parsed = createSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  // Upsert: if [companyId, module, stageOrder] exists, update; otherwise create.
  const existing = await prisma.approvalChainConfig.findUnique({
    where: {
      companyId_module_stageOrder: {
        companyId: scope.companyId,
        module: parsed.data.module,
        stageOrder: parsed.data.stageOrder,
      },
    },
  });

  if (existing) {
    const updated = await prisma.approvalChainConfig.update({
      where: { id: existing.id },
      data: {
        stageName: parsed.data.stageName,
        approverType: parsed.data.approverType,
        approverRoleId: parsed.data.approverRoleId ?? null,
        approverUserId: parsed.data.approverUserId ?? null,
      },
    });
    return NextResponse.json(updated);
  }

  const created = await prisma.approvalChainConfig.create({
    data: {
      companyId: scope.companyId,
      module: parsed.data.module,
      stageName: parsed.data.stageName,
      stageOrder: parsed.data.stageOrder,
      approverType: parsed.data.approverType,
      approverRoleId: parsed.data.approverRoleId ?? null,
      approverUserId: parsed.data.approverUserId ?? null,
    },
  });
  return NextResponse.json(created);
}

const flowSchema = z.object({
  module: z.string().min(1).max(50),
  approvers: z
    .array(
      z.object({
        approverType: z.enum(['REPORTING_MANAGER', 'HR', 'ROLE', 'SPECIFIC_USER']),
        approverRoleId: z.number().int().positive().nullable().optional(),
        approverUserId: z.number().int().positive().nullable().optional(),
      })
    )
    .max(10),
});

export async function PUT(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'masters.definition.edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const parsed = flowSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }
  const { module, approvers } = parsed.data;
  if (!APPROVAL_FLOW_CODES.has(module)) {
    return NextResponse.json({ error: `Unknown approval flow: ${module}` }, { status: 400 });
  }

  // Every approver must be complete, and its role / user must belong to this company.
  for (const [i, a] of approvers.entries()) {
    if (a.approverType === 'ROLE' && !a.approverRoleId) {
      return NextResponse.json({ error: `Approver ${i + 1}: pick a role` }, { status: 400 });
    }
    if (a.approverType === 'SPECIFIC_USER' && !a.approverUserId) {
      return NextResponse.json({ error: `Approver ${i + 1}: pick an employee` }, { status: 400 });
    }
  }
  const roleIds = [...new Set(approvers.map((a) => a.approverRoleId).filter((x): x is number => !!x))];
  const userIds = [...new Set(approvers.map((a) => a.approverUserId).filter((x): x is number => !!x))];
  const [roleCount, userCount] = await Promise.all([
    roleIds.length ? prisma.role.count({ where: { id: { in: roleIds }, companyId: scope.companyId, deletedAt: null } }) : 0,
    userIds.length ? prisma.user.count({ where: { id: { in: userIds }, companyId: scope.companyId, deletedAt: null } }) : 0,
  ]);
  if (roleCount !== roleIds.length || userCount !== userIds.length) {
    return NextResponse.json({ error: 'A selected role or employee does not belong to this company' }, { status: 400 });
  }

  // What the flow was, to tell a real change from a re-save.
  const shape = (list: { approverType: string; approverRoleId?: number | null; approverUserId?: number | null }[]) =>
    JSON.stringify(list.map((a) => [a.approverType, a.approverRoleId ?? null, a.approverType === 'SPECIFIC_USER' ? a.approverUserId ?? null : null]));
  const previous = module === 'OT'
    ? await prisma.approvalChainConfig.findMany({ where: { companyId: scope.companyId, module }, orderBy: { stageOrder: 'asc' } })
    : [];

  await prisma.$transaction([
    prisma.approvalChainConfig.deleteMany({ where: { companyId: scope.companyId, module } }),
    ...approvers.map((a, i) =>
      prisma.approvalChainConfig.create({
        data: {
          companyId: scope.companyId,
          module,
          stageName: `Approver ${i + 1}`,
          stageOrder: i + 1,
          approverType: a.approverType,
          approverRoleId: a.approverRoleId ?? null,
          approverUserId: a.approverType === 'SPECIFIC_USER' ? a.approverUserId ?? null : null,
        },
      })
    ),
  ]);

  if (module === 'OT' && shape(previous) !== shape(approvers)) await restartWaitingOt(scope.companyId);

  const data = await prisma.approvalChainConfig.findMany({
    where: { companyId: scope.companyId, module },
    orderBy: { stageOrder: 'asc' },
  });
  return NextResponse.json({ data });
}

export async function DELETE(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'masters.definition.edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const body = await request.json().catch(() => null);
  const id = Number(body?.id);
  if (!id) {
    return NextResponse.json({ error: 'id is required' }, { status: 400 });
  }

  // Scoped to this company — a bare id must not delete another company's stage.
  const res = await prisma.approvalChainConfig.deleteMany({ where: { id, companyId: scope.companyId } });
  if (res.count === 0) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return NextResponse.json({ deleted: id });
}
