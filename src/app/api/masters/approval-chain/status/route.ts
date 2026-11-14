/**
 * GET /api/masters/approval-chain/status
 *   Live / Hold of every approval flow, and how many requests each has pending.
 * PUT /api/masters/approval-chain/status   { modules: string[], status: 'LIVE' | 'HOLD' }
 *   Sets the flows' status. A flow with pending requests can't go on Hold — it
 *   is returned in `blocked` and left Live.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { APPROVAL_FLOWS, APPROVAL_FLOW_CODES } from '@/lib/approvalFlows';
import { flowStatuses, pendingCount, pendingTracked } from '@/lib/approvalFlowAccess';

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'masters.definition.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const statuses = await flowStatuses(scope.companyId);
  const pending: Record<string, number> = {};
  await Promise.all(APPROVAL_FLOWS.filter((f) => pendingTracked(f.code)).map(async (f) => { pending[f.code] = await pendingCount(scope.companyId, f.code); }));
  return NextResponse.json({ statuses: Object.fromEntries(statuses), pending });
}

const bodySchema = z.object({
  modules: z.array(z.string().min(1).max(50)).min(1).max(100),
  status: z.enum(['LIVE', 'HOLD']),
});

export async function PUT(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'masters.definition.edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }
  const { modules, status } = parsed.data;
  const unknown = modules.filter((m) => !APPROVAL_FLOW_CODES.has(m));
  if (unknown.length) return NextResponse.json({ error: `Unknown approval flow: ${unknown.join(', ')}` }, { status: 400 });

  const userId = Number(request.headers.get('x-user-id')) || null;
  const updated: string[] = [];
  const blocked: { code: string; label: string; pending: number }[] = [];
  const skipped: { code: string; label: string; reason: string }[] = [];
  for (const module of modules) {
    // Headcount Extension: Connected means "needs approval", so it needs someone to approve.
    // Skipped (not a failure of the whole request), so "Connect all" still connects the other flows.
    if (status === 'LIVE' && module === 'RECRUIT_HEADCOUNT') {
      const approvers = await prisma.approvalChainConfig.count({ where: { companyId: scope.companyId, module, isActive: true } });
      if (approvers === 0) {
        if (modules.length === 1) {
          return NextResponse.json(
            { error: 'Add at least one approver to Headcount Extension before connecting it. Without approvers it stays Blocked — headcount changes apply at once.' },
            { status: 400 }
          );
        }
        skipped.push({ code: module, label: APPROVAL_FLOWS.find((f) => f.code === module)?.label ?? module, reason: 'needs at least one approver first' });
        continue;
      }
    }
    if (status === 'HOLD') {
      const pending = await pendingCount(scope.companyId, module);
      if (pending > 0) {
        blocked.push({ code: module, label: APPROVAL_FLOWS.find((f) => f.code === module)?.label ?? module, pending });
        continue;
      }
    }
    await prisma.approvalFlowSetting.upsert({
      where: { companyId_module: { companyId: scope.companyId, module } },
      update: { status, updatedByUserId: userId },
      create: { companyId: scope.companyId, module, status, updatedByUserId: userId },
    });
    updated.push(module);
  }
  return NextResponse.json({ updated, blocked, skipped });
}
