/**
 * GET /api/payroll/revisions/[id]/arrear-estimate
 *
 * What approving this revision would generate as arrear, month by month, so the
 * approver sees the amount before approving. Nothing is saved.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { arrearMonths, arrearTotals } from '@/lib/arrearCalculation';
import { plannedPeriod } from '@/lib/plannedArrear';

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkSpecificPermission(request, 'payroll.revision.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { id } = await params;

  const record = await prisma.salaryRevisionRequest.findFirst({ where: { id: Number(id), companyId: scope.companyId } });
  if (!record) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const months = await arrearMonths(record);
  return NextResponse.json({ months, ...arrearTotals(months), plannedArrear: plannedPeriod(record) });
}
