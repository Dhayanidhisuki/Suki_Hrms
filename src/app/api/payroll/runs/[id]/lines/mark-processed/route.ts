/**
 * POST /api/payroll/runs/[id]/lines/mark-processed
 *
 * Kept for older callers. Since 2026-11-18 the salary-credited step is a
 * per-employee payment status inside a batch (lines/pay-status), and this
 * route is the same as pay-status with payStatus CREDITED: processed
 * employees become Credited; Pending ones are refused (HR processes them
 * into a batch first), held ones are skipped.
 *
 * Body: { lineIds: number[], paymentDate?: 'YYYY-MM-DD', reference?: string }
 * Permission: payroll.processing.approve.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { checkDesk } from '@/lib/monthClose/server';
import { setPayStatus } from '@/lib/payroll/payFlow';

const bodySchema = z.object({
  lineIds: z.array(z.number().int().positive()).min(1).max(5000),
  paymentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  reference: z.string().trim().max(100).optional(),
});

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkSpecificPermission(request, 'payroll.processing.approve');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const deskErr = await checkDesk(request, scope.companyId, 'pay-status');
  if (deskErr) return deskErr;

  const runId = parseInt((await params).id, 10);
  if (!Number.isInteger(runId)) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  const userId = Number(request.headers.get('x-user-id')) || null;
  const r = await setPayStatus(scope.companyId, runId, { ...parsed.data, payStatus: 'CREDITED', from: 'reports' }, userId);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json(r);
}
