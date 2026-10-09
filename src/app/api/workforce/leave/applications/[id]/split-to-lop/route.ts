/**
 * POST /api/workforce/leave/applications/[id]/split-to-lop
 *
 * HR converts some of an approved leave's days to LOP (e.g. an employee
 * applied 4 days from ESS; HR decides 2 should be unpaid). Body: { dates:
 * ["YYYY-MM-DD", ...], reason? }. The work — refund, shrink the original,
 * create the LOP application, flip attendance — is in
 * src/lib/leave/splitToLop.ts.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { splitLeaveDaysToLop } from '@/lib/leave/splitToLop';

const bodySchema = z.object({
  dates: z.array(z.coerce.date()).min(1, 'Pick at least one date'),
  reason: z.string().max(500).optional().nullable(),
});

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkSpecificPermission(request, 'workforce.leave.edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { id } = await params;
  const applicationId = parseInt(id);
  if (!Number.isInteger(applicationId)) return NextResponse.json({ error: 'Invalid id' }, { status: 400 });

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  const userId = Number(request.headers.get('x-user-id')) || null;
  const result = await splitLeaveDaysToLop(applicationId, scope.companyId, userId, parsed.data.dates, parsed.data.reason);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ original: result.original, lopApplication: result.lopApplication });
}
