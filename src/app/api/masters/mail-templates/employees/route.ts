/**
 * GET /api/masters/mail-templates/employees?q=
 *   Active employees of the company — all (alphabetical) or those matching a
 *   name or code — max 50, each
 *   with the address a mail would use — their official email, else their
 *   login email. For picking CC / BCC on a mail trigger.
 *
 * Masters → Mail Templates. Permission: masters.definition.view.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { getCompanyId } from '@/lib/companyScope';
import { empId } from '@/lib/employeeId';

export async function GET(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  // No search term → the first employees alphabetically, so the dropdown has a list the moment it opens.
  const q = (request.nextUrl.searchParams.get('q') ?? '').trim().slice(0, 60);

  const rows = await prisma.employee.findMany({
    where: {
      companyId: scope.companyId,
      deletedAt: null,
      status: { in: ['active', 'on-leave'] },
      ...(q ? { OR: [{ firstName: { contains: q } }, { lastName: { contains: q } }, { employeeCode: { contains: q } }] } : {}),
    },
    select: {
      id: true, firstName: true, lastName: true, employeeCode: true, oldEmployeeCode: true,
      user: { select: { email: true } },
      jobInfos: { orderBy: { id: 'desc' }, take: 1, select: { officialEmail: true, designation: { select: { name: true } } } },
    },
    orderBy: { firstName: 'asc' },
    take: 50,
  });

  return NextResponse.json({
    data: rows.map((e) => ({
      id: e.id,
      name: `${e.firstName} ${e.lastName ?? ''}`.trim(),
      code: empId(e),
      designation: e.jobInfos[0]?.designation?.name ?? null,
      email: e.jobInfos[0]?.officialEmail?.trim() || e.user?.email?.trim() || null,
    })),
  });
}
