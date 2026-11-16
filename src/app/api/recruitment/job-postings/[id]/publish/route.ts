/**
 * POST /api/recruitment/job-postings/[id]/publish
 * Publishes a Draft (or On Hold) opening. Needs an Active JD (its title becomes
 * the opening's title) and a monthly gross. An opening tied to a
 * sub-department may not hold more places than the room left
 * (sanctioned − active − other places in hiring): then the answer is 409 with
 * `needExtension` so the page can offer a Headcount Extension.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { getCompanyId } from '@/lib/companyScope';
import { getVacancy } from '@/lib/recruitment/vacancy';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { id } = await params;
  const posting = await prisma.jobPosting.findFirst({
    where: { id: Number(id), deletedAt: null, OR: [{ companyId: scope.companyId }, { companyId: null }] },
    select: {
      id: true,
      status: true,
      vacancies: true,
      monthlyGross: true,
      subDepartmentId: true,
      jobDescription: { select: { id: true, title: true, status: true, designationId: true, deletedAt: true } },
      _count: { select: { candidates: { where: { convertedEmployeeId: { not: null } } } } },
    },
  });
  if (!posting) return NextResponse.json({ error: 'Job opening not found' }, { status: 404 });
  if (posting.status !== 'Draft' && posting.status !== 'OnHold') {
    return NextResponse.json({ error: `This opening is already ${posting.status}.` }, { status: 409 });
  }
  const jd = posting.jobDescription;
  const problems: string[] = [];
  if (!jd || jd.deletedAt || jd.status !== 'Active') problems.push('Select an Active JD from JD Master.');
  if (posting.monthlyGross == null || Number(posting.monthlyGross) <= 0) problems.push('Enter the monthly gross.');
  if (problems.length) return NextResponse.json({ error: problems.join(' ') }, { status: 400 });

  if (posting.subDepartmentId) {
    const v = await getVacancy(posting.subDepartmentId, scope.companyId);
    if (v && v.sanctioned != null) {
      // This opening's own places are already inside v.inHiring.
      const mine = Math.max(0, posting.vacancies - posting._count.candidates);
      const room = v.sanctioned - v.active - (v.inHiring - mine);
      if (mine > room) {
        return NextResponse.json(
          {
            error: `Only ${Math.max(0, room)} place${room === 1 ? '' : 's'} left in this sub-department — the opening asks for ${mine}.`,
            needExtension: true,
            extendBy: mine - Math.max(0, room),
            vacancy: { sanctioned: v.sanctioned, active: v.active, inHiring: v.inHiring - mine, room: Math.max(0, room) },
          },
          { status: 409 }
        );
      }
    }
  }

  const record = await prisma.jobPosting.update({
    where: { id: posting.id },
    data: { status: 'Open', publishedAt: new Date(), title: jd!.title, designationId: jd!.designationId },
    select: { id: true, status: true, title: true },
  });
  return NextResponse.json(record);
}
