/**
 * GET /api/workforce/fingerprint-enrollment?view=check|requests|enrolled&search=
 *
 * Workforce › Face Enrollment › Fingerprint (workforce.face.manage): active
 * employees of the caller's company with a fingerprint in use (mobile app).
 *   check    — set up by the employee, HR hasn't checked yet
 *   requests — asking to change it (new phone…), or allowed to now
 *   enrolled — every fingerprint in use
 * Also returns the count of each, for the tabs.
 */

import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { empId } from '@/lib/employeeId';

type View = 'check' | 'requests' | 'enrolled';
const VIEWS: readonly View[] = ['check', 'requests', 'enrolled'];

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

  const base: Prisma.FingerprintEnrollmentWhereInput = { companyId, status: 'approved', employee: { deletedAt: null, isActive: true } };
  const where: Record<View, Prisma.FingerprintEnrollmentWhereInput> = {
    check: { hrCheckedAt: null },
    requests: { OR: [{ updateRequestedAt: { not: null } }, { updateAllowedUntil: { gt: now } }] },
    enrolled: {},
  };
  const searchWhere: Prisma.FingerprintEnrollmentWhereInput = search
    ? { employee: { OR: [{ firstName: { contains: search } }, { lastName: { contains: search } }, { employeeCode: { contains: search } }] } }
    : {};

  const [counts, rows] = await Promise.all([
    Promise.all(VIEWS.map((v) => prisma.fingerprintEnrollment.count({ where: { AND: [base, where[v]] } }))),
    prisma.fingerprintEnrollment.findMany({
      where: { AND: [base, where[view], searchWhere] },
      orderBy: view === 'requests' ? [{ updateRequestedAt: 'asc' }] : view === 'check' ? [{ submittedAt: 'asc' }] : [{ employee: { firstName: 'asc' } }],
      take: 300,
      select: {
        id: true, origin: true, deviceName: true, platform: true, submittedAt: true, hrCheckedAt: true,
        updateAllowedUntil: true, updateRequestedAt: true, updateRequestNote: true,
        employee: {
          select: {
            id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true,
            jobInfos: { where: { effectiveTo: null }, take: 1, select: { department: { select: { name: true } }, designation: { select: { name: true } } } },
            faceEnrollments: { where: { status: 'approved' }, take: 1, select: { id: true } },
            _count: { select: { fingerprintEnrollments: { where: { status: 'replaced' } } } },
          },
        },
      },
    }),
  ]);

  const data = rows.map((r) => ({
    id: r.id,
    employeeId: r.employee.id,
    code: empId(r.employee),
    name: `${r.employee.firstName} ${r.employee.lastName ?? ''}`.trim(),
    department: r.employee.jobInfos[0]?.department?.name ?? null,
    designation: r.employee.jobInfos[0]?.designation?.name ?? null,
    hasFace: r.employee.faceEnrollments.length > 0,
    origin: r.origin,
    deviceName: r.deviceName,
    platform: r.platform,
    since: r.submittedAt.toISOString(),
    hrChecked: !!r.hrCheckedAt,
    /** A change (it replaced an earlier fingerprint setup) rather than a first setup. */
    isUpdate: r.employee._count.fingerprintEnrollments > 0,
    allowedUntil: r.updateAllowedUntil && r.updateAllowedUntil > now ? r.updateAllowedUntil.toISOString() : null,
    request: r.updateRequestedAt ? { at: r.updateRequestedAt.toISOString(), note: r.updateRequestNote } : null,
  }));

  return NextResponse.json({ view, counts: Object.fromEntries(VIEWS.map((v, i) => [v, counts[i]])), data });
}
