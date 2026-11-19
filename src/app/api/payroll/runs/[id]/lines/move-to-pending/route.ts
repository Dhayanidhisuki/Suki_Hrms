/**
 * POST /api/payroll/runs/[id]/lines/move-to-pending
 *
 * HR on Salary Processing: take In Progress / Payment Hold employees out of
 * their batch and back to Pending (e.g. attendance was wrong when the salary
 * was pushed). Credited or circulated employees are refused — that salary is
 * paid. An emptied batch is removed. See moveBackToPending in
 * src/lib/payroll/payFlow.ts.
 *
 * Body: { lineIds: number[], reason: string }
 * Permission: payroll.processing.edit. Audit-logged with the reason.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { moveBackToPending } from '@/lib/payroll/payFlow';

const bodySchema = z.object({
  lineIds: z.array(z.number().int().positive()).min(1).max(5000),
  reason: z.string().trim().min(1, 'Give a reason').max(500),
});

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkSpecificPermission(request, 'payroll.processing.edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const runId = parseInt((await params).id, 10);
  if (!Number.isInteger(runId)) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Validation failed', details: parsed.error.flatten() }, { status: 400 });

  const userId = Number(request.headers.get('x-user-id')) || null;
  const r = await moveBackToPending(scope.companyId, runId, parsed.data.lineIds, parsed.data.reason, userId);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json(r);
}
