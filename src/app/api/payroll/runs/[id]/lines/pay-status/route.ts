/**
 * POST /api/payroll/runs/[id]/lines/pay-status
 *
 * Salary credit status per employee inside a batch: In Progress, Payment Hold
 * or Credited. The same call serves finance on Reports > Payroll > Overall
 * Salary Processing and HR on Salary Processing — it is one column, so a change
 * on either page shows on the other at once.
 *
 * Body: {
 *   lineIds: number[],
 *   payStatus: 'IN_PROGRESS' | 'HOLD' | 'CREDITED',
 *   reason?: string,            // required for HOLD
 *   paymentDate?: 'YYYY-MM-DD', // CREDITED
 *   reference?: string,         // CREDITED (bank UTR)
 *   from?: 'reports' | 'salary-processing'
 * }
 *
 * Only processed employees (in a batch) change; a circulated payslip is final.
 * Permission: payroll.processing.approve. Audit-logged.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { checkDesk } from '@/lib/monthClose/server';
import { setPayStatus } from '@/lib/payroll/payFlow';

const bodySchema = z.object({
  lineIds: z.array(z.number().int().positive()).min(1).max(5000),
  payStatus: z.enum(['IN_PROGRESS', 'HOLD', 'CREDITED']),
  reason: z.string().trim().max(500).optional(),
  paymentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  reference: z.string().trim().max(100).optional(),
  from: z.enum(['reports', 'salary-processing']).optional(),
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
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });

  const userId = Number(request.headers.get('x-user-id')) || null;
  const r = await setPayStatus(scope.companyId, runId, { ...parsed.data, from: parsed.data.from ?? 'reports' }, userId);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
  return NextResponse.json(r);
}
