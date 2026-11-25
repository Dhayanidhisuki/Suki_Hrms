/**
 * POST /api/payroll/manual-arrears/[id]/reject
 * Body: { reason: string }
 *
 * Who may reject: the current approver on Masters > Approval Chain, else HR —
 * never whoever added it (src/lib/manualArrearApproval.ts).
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getCompanyId } from '@/lib/companyScope';
import { decideManualArrear } from '@/lib/manualArrearApproval';

const bodySchema = z.object({ reason: z.string().min(1).max(500) });

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { id } = await params;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Reason required' }, { status: 400 });
  }

  const result = await decideManualArrear(request, scope.companyId, parseInt(id), 'reject', parsed.data.reason);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });

  return NextResponse.json({ status: result.status, message: result.message });
}
