/**
 * GET /api/workforce/face-enrollment?view=check|requests|enrolled|none&search=
 *
 * Workforce › Face Enrollment (workforce.face.manage): active employees of
 * the caller's company and their face photos.
 *   check    — sets employees put in use themselves that HR hasn't checked yet
 *   requests — employees asking to replace their photos, or allowed to now
 *   enrolled — employees with photos in use
 *   none     — employees with no photos in use
 * Also returns the count of each, for the tabs.
 */

import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { empId } from '@/lib/employeeId';

type View = 'check' | 'requests' | 'enrolled' | 'none';
const VIEWS: readonly View[] = ['check', 'requests', 'enrolled', 'none'];

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'workforce.face.manage');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const companyId = scope.companyId;

  const viewParam = request.nextUrl.searchParams.get('view') as View | null;
  const view: View = viewParam && VIEWS.includes(viewParam) ? viewParam : 'check';
  const search = (request.nextUrl.searchParams.get('search') ?? '').trim();
  const now = new Date();

  const base: Prisma.EmployeeWhereInput = { companyId, deletedAt: null, isActive: true };
  const inUse = { some: { status: 'approved' } };
  const where: Record<View, Prisma.EmployeeWhereInput> = {
    check: { faceEnrollments: { some: { status: 'approved', hrCheckedAt: null } } },
    requests: { faceEnrollments: inUse, OR: [{ faceUpdateRequestedAt: { not: null } }, { faceUpdateAllowedUntil: { gt: now } }] },
    enrolled: { faceEnrollments: inUse },
    none: { faceEnrollments: { none: { status: 'approved' } } },
  };
  const searchWhere: Prisma.EmployeeWhereInput = search
    ? { OR: [{ firstName: { contains: search } }, { lastName: { contains: search } }, { employeeCode: { contains: search } }] }
    : {};

  const [counts, employees] = await Promise.all([
    Promise.all(VIEWS.map((v) => prisma.employee.count({ where: { ...base, ...where[v] } }))),
    prisma.employee.findMany({
      where: { AND: [base, where[view], searchWhere] },
      orderBy: [{ firstName: 'asc' }],
      take: 300,
      select: {
        id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true, faceConsentAt: true, profilePhotoPath: true,
        faceUpdateAllowedUntil: true, faceUpdateRequestedAt: true, faceUpdateRequestNote: true,
        jobInfos: { where: { effectiveTo: null }, take: 1, select: { department: { select: { name: true } }, designation: { select: { name: true } } } },
        faceEnrollments: {
          where: { status: 'approved' },
          take: 1,
          select: {
            id: true, origin: true, consistency: true, galleryScore: true, submittedAt: true, hrCheckedAt: true,
            samples: { select: { pose: true } },
          },
        },
      },
    }),
  ]);

  const rows = employees.map((e) => {
    const enr = e.faceEnrollments[0];
    const allowed = e.faceUpdateAllowedUntil && e.faceUpdateAllowedUntil > now ? e.faceUpdateAllowedUntil.toISOString() : null;
    return {
      employeeId: e.id,
      code: empId(e),
      name: `${e.firstName} ${e.lastName ?? ''}`.trim(),
      department: e.jobInfos[0]?.department?.name ?? null,
      designation: e.jobInfos[0]?.designation?.name ?? null,
      consented: !!e.faceConsentAt,
      hasProfilePhoto: !!e.profilePhotoPath,
      allowedUntil: allowed,
      request: e.faceUpdateRequestedAt ? { at: e.faceUpdateRequestedAt.toISOString(), note: e.faceUpdateRequestNote } : null,
      enrollment: enr ? {
        id: enr.id,
        origin: enr.origin,
        consistency: enr.consistency,
        galleryScore: enr.galleryScore,
        /** An update (it replaced earlier photos) rather than a first set. */
        isUpdate: enr.galleryScore != null,
        since: enr.submittedAt.toISOString(),
        hrChecked: !!enr.hrCheckedAt,
        poses: enr.samples.filter((s) => s.pose !== 'auto').length,
        learned: enr.samples.filter((s) => s.pose === 'auto').length,
      } : null,
    };
  });
  // Oldest first where HR has something to do.
  if (view === 'check') rows.sort((a, b) => (a.enrollment?.since ?? '').localeCompare(b.enrollment?.since ?? ''));
  if (view === 'requests') rows.sort((a, b) => (a.request?.at ?? '~').localeCompare(b.request?.at ?? '~'));

  return NextResponse.json({
    view,
    counts: Object.fromEntries(VIEWS.map((v, i) => [v, counts[i]])),
    data: rows,
  });
}
