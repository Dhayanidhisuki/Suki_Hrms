/**
 * POST /api/recruitment/headcount-extensions/[id]/decide  { action: 'approve' | 'reject', remarks? }
 * Approves or rejects a pending Headcount Extension at its current approval
 * stage (RECRUIT_HEADCOUNT on Masters > Approval Chain). The final approval
 * raises the sub-department's sanctioned headcount (department follows) and
 * opens the job opening.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { canAccessHeadcountRequests, decideExtension } from '@/lib/recruitment/headcount';

const bodySchema = z.object({
  action: z.enum(['approve', 'reject']),
  remarks: z.string().trim().max(500).nullish(),
});

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (!(await canAccessHeadcountRequests(request, scope.companyId))) {
    return NextResponse.json({ error: 'Forbidden — you are not an approver for headcount extensions.' }, { status: 403 });
  }
  const { id } = await params;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  if (parsed.data.action === 'reject' && !parsed.data.remarks) {
    return NextResponse.json({ error: 'Give a reason for rejecting.' }, { status: 400 });
  }

  const req = await prisma.headcountExtensionRequest.findFirst({ where: { id: Number(id), companyId: scope.companyId }, select: { id: true } });
  if (!req) return NextResponse.json({ error: 'Request not found' }, { status: 404 });

  const result = await decideExtension(request, req.id, parsed.data.action, userId, parsed.data.remarks ?? null);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ status: result.status });
}
