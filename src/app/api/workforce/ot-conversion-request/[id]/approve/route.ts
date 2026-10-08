/**
 * POST /api/workforce/ot-conversion-request/[id]/approve
 *   — HR only (workforce.ot.approve). Flips the day's settlement between OT and
 *     comp-off and moves the comp-off balance. Refused once payroll for that
 *     month is approved. See src/lib/otConversion.ts.
 */

import { NextRequest, NextResponse } from 'next/server';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { approveConversion } from '@/lib/otConversion';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
  const permErr = await checkSpecificPermission(request, 'workforce.ot.approve');
  if (permErr) return permErr;

  const { id } = await params;
  const result = await approveConversion(Number(id), userId);
  if ('error' in result) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ ok: true });
}
