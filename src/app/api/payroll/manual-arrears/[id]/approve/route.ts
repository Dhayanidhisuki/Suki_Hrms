/**
 * POST /api/payroll/manual-arrears/[id]/approve
 *
 * Who may approve: the current approver on Masters > Approval Chain, else HR —
 * never whoever added it (src/lib/manualArrearApproval.ts).
 */

import { NextRequest, NextResponse } from 'next/server';
import { getCompanyId } from '@/lib/companyScope';
import { decideManualArrear } from '@/lib/manualArrearApproval';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { id } = await params;
  const result = await decideManualArrear(request, scope.companyId, parseInt(id), 'approve');
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });

  return NextResponse.json({ status: result.status, message: result.message });
}
