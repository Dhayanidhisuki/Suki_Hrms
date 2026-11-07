/**
 * GET /api/recruitment/designation-options?departmentId=
 *
 * The Designation master has no department link, so "the designations of a
 * department" is derived from where they are actually used: employees' job
 * records, the department's Interview Processes, job openings, requisitions and
 * candidates. When nothing is on record for the department yet the full list is
 * returned (`filtered: false`) so a new department is never left with an empty
 * dropdown. `all` is always the complete active list, for a "show all" toggle.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';

export async function GET(request: NextRequest) {
  // Security audit 2026-11-07 (H6): company-scoped (postings / requisitions / candidates).
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const own = { OR: [{ companyId: scope.companyId }, { companyId: null }] };
  const departmentId = Number(new URL(request.url).searchParams.get('departmentId')) || null;

  const all = await prisma.designation.findMany({
    where: { isActive: true, deletedAt: null },
    select: { id: true, code: true, name: true },
    orderBy: { name: 'asc' },
  });
  if (!departmentId) return NextResponse.json({ data: all, all, filtered: false });

  const [jobInfos, processes, postings, requisitions, candidates] = await Promise.all([
    prisma.jobInfo.findMany({ where: { departmentId }, select: { designationId: true }, distinct: ['designationId'] }),
    prisma.interviewProcess.findMany({ where: { departmentId, isActive: true, deletedAt: null }, select: { designationId: true }, distinct: ['designationId'] }),
    prisma.jobPosting.findMany({ where: { departmentId, deletedAt: null, designationId: { not: null }, ...own }, select: { designationId: true }, distinct: ['designationId'] }),
    prisma.manpowerRequisition.findMany({ where: { departmentId, deletedAt: null, ...own }, select: { designationId: true }, distinct: ['designationId'] }),
    prisma.candidate.findMany({ where: { departmentId, deletedAt: null, designationId: { not: null }, ...own }, select: { designationId: true }, distinct: ['designationId'] }),
  ]);

  const ids = new Set<number>();
  for (const list of [jobInfos, processes, postings, requisitions, candidates]) {
    for (const r of list) if (r.designationId != null) ids.add(r.designationId);
  }
  const inDepartment = all.filter((d) => ids.has(d.id));
  return NextResponse.json(
    inDepartment.length > 0
      ? { data: inDepartment, all, filtered: true }
      : { data: all, all, filtered: false },
  );
}
