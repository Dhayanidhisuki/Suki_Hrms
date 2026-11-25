/**
 * GET /api/masters/document-templates/people?q=… — employees and candidates
 * to preview a template or "Check for a person" with (name, code, designation).
 * At most 8 of each.
 *
 * Permission: masters.definition.view and employee.edit (as the letter screen).
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { requirePersonAccess, scopedRequest } from '@/lib/doc-templates/route-scope';
import { empId } from '@/lib/employeeId';

export async function GET(request: NextRequest) {
  const s = await scopedRequest(request);
  if ('error' in s) return s.error;
  const personErr = await requirePersonAccess(request);
  if (personErr) return personErr;
  const q = (request.nextUrl.searchParams.get('q') ?? '').trim().slice(0, 60);
  if (q.length < 2) return NextResponse.json({ employees: [], candidates: [] });

  const [employees, candidates] = await Promise.all([
    prisma.employee.findMany({
      where: {
        companyId: s.companyId,
        deletedAt: null,
        OR: [{ firstName: { contains: q } }, { lastName: { contains: q } }, { employeeCode: { contains: q } }, { oldEmployeeCode: { contains: q } }],
      },
      take: 8,
      orderBy: { firstName: 'asc' },
      select: {
        id: true, firstName: true, lastName: true, employeeCode: true, oldEmployeeCode: true,
        jobInfos: { where: { effectiveTo: null }, take: 1, select: { designation: { select: { name: true } } } },
      },
    }),
    prisma.candidate.findMany({
      where: {
        deletedAt: null,
        OR: [{ companyId: s.companyId }, { companyId: null }],
        AND: [{ OR: [{ firstName: { contains: q } }, { lastName: { contains: q } }, { applicationNo: { contains: q } }] }],
      },
      take: 8,
      orderBy: { id: 'desc' },
      select: { id: true, firstName: true, lastName: true, applicationNo: true, designation: { select: { name: true } } },
    }),
  ]);
  return NextResponse.json({
    employees: employees.map((e) => ({
      id: e.id,
      name: `${e.firstName} ${e.lastName ?? ''}`.trim(),
      code: empId(e),
      designation: e.jobInfos[0]?.designation?.name ?? '',
    })),
    candidates: candidates.map((c) => ({
      id: c.id,
      name: `${c.firstName} ${c.lastName ?? ''}`.trim(),
      code: c.applicationNo,
      designation: c.designation?.name ?? '',
    })),
  });
}
