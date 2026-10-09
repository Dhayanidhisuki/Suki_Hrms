/**
 * POST /api/workforce/ot-conversion-request/[id]/reject
 *   — HR only (workforce.ot.approve). Body: { reason? }. Leaves the day's
 *     settlement unchanged.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { rejectConversion } from '@/lib/otConversion';

const bodySchema = z.object({ reason: z.string().max(500).optional() });

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
  const permErr = await checkSpecificPermission(request, 'workforce.ot.approve');
  if (permErr) return permErr;

  const parsed = bodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed' }, { status: 400 });

  const { id } = await params;
  const result = await rejectConversion(Number(id), userId, parsed.data.reason);
  if ('error' in result) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ ok: true });
}
