/**
 * POST /api/workforce/ot-conversion-request/[id]/reject
 *   — HR only (workforce.ot.approve). Body: { reason? }. Leaves the day's
 *     settlement unchanged.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { prisma } from '@/lib/prisma';
import { decideChainReject } from '@/lib/approvalChainEngine';
import { rejectConversion } from '@/lib/otConversion';

const bodySchema = z.object({ reason: z.string().max(500).optional() });

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
  const permErr = await checkSpecificPermission(request, 'workforce.ot.approve');

  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed' }, { status: 400 });

  // Masters > Approval Chain: a request started under configured approvers follows them;
  // otherwise the built-in single HR step (workforce.ot.approve) applies.
  const { id } = await params;
  const conv = await prisma.otConversionRequest.findUnique({
    where: { id: Number(id) },
    select: { status: true, approvalStage: true, employeeId: true, employee: { select: { companyId: true } } },
  });
  if (!conv) return NextResponse.json({ error: 'Request not found' }, { status: 404 });
  const ctx = { request, userId, subjectEmployeeId: conv.employeeId, hrPermission: 'workforce.ot.approve', managerLevel: 'any' as const };
  const chainRecord = { currentStage: conv.approvalStage, status: conv.status === 'pending' ? 'pending_hr' : conv.status };
  const rej = await decideChainReject(conv.employee.companyId, 'OT_CONVERSION', chainRecord, ctx);
  if (rej.kind === 'forbidden') return NextResponse.json({ error: rej.message }, { status: 403 });
  if (rej.kind === 'legacy' && permErr) return permErr;
  const result = await rejectConversion(Number(id), userId, parsed.data.reason);
  if ('error' in result) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ ok: true });
}
