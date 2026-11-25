/**
 * GET /api/visitor/hosts?q=  — "who are they meeting" search for the
 * Security Desk walk-in form. Returns only name, code and department, and
 * needs just the visitor view permission (Security has no employee access).
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkVisitorPermission } from '@/lib/rbac-visitor';
import { getCompanyId } from '@/lib/companyScope';
import { empId } from '@/lib/employeeId';

export async function GET(request: NextRequest) {
  const permErr = await checkVisitorPermission(request, 'view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const q = (request.nextUrl.searchParams.get('q') ?? '').trim();
  if (q.length < 2) return NextResponse.json({ data: [] });

  const rows = await prisma.employee.findMany({
    where: {
      companyId: scope.companyId,
      deletedAt: null,
      isActive: true,
      OR: [
        { firstName: { contains: q } },
        { lastName: { contains: q } },
        { employeeCode: { contains: q } },
        { oldEmployeeCode: { contains: q } },
      ],
    },
    orderBy: { firstName: 'asc' },
    take: 15,
    select: {
      id: true, firstName: true, lastName: true, employeeCode: true, oldEmployeeCode: true,
      jobInfos: { where: { effectiveTo: null }, take: 1, select: { department: { select: { name: true } } } },
    },
  });

  return NextResponse.json({
    data: rows.map((e) => ({
      id: e.id,
      name: `${e.firstName} ${e.lastName}`.trim(),
      code: empId(e),
      department: e.jobInfos[0]?.department?.name ?? null,
    })),
  });
}
