/**
 * GET /api/employees/[id]/salary-negotiation-log
 * Read-only "Pre-joining negotiation history": every salary change made while
 * this employee was an applicant (stage, who, when, before → after). Kept for
 * future salary discussions; it never changes after conversion.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkEmployeePermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { negotiationLog } from '@/lib/recruitment/candidate-salary';

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkEmployeePermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const employeeId = Number((await params).id);
  const emp = await prisma.employee.findFirst({ where: { id: employeeId, companyId: scope.companyId, deletedAt: null }, select: { id: true } });
  if (!emp) return NextResponse.json({ error: 'Employee not found' }, { status: 404 });
  return NextResponse.json({ data: await negotiationLog({ employeeId }) });
}
