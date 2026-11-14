/**
 * POST /api/recruitment/job-postings/[id]/salary/preview  { salaryComponentId, amount }
 * Both options for the component Save dialog: adjust the other components
 * (gross unchanged) or change the gross. Nothing is saved.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { getCompanyId } from '@/lib/companyScope';
import { loadSalarySetup, toLines } from '@/lib/recruitment/salary-setup';
import { preview, previewSchema } from '@/lib/recruitment/salary-api';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { id } = await params;
  const parsed = previewSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  const posting = await prisma.jobPosting.findFirst({
    where: { id: Number(id), deletedAt: null, OR: [{ companyId: scope.companyId }, { companyId: null }] },
    select: { salaryComponents: { include: { salaryComponent: { select: { code: true, name: true } } } } },
  });
  if (!posting) return NextResponse.json({ error: 'Job opening not found' }, { status: 404 });
  const setup = await loadSalarySetup(scope.companyId);
  const lines = toLines(posting.salaryComponents, setup.rules);
  return NextResponse.json(preview(lines, setup.rules, setup.statutory, parsed.data.salaryComponentId, parsed.data.amount));
}
