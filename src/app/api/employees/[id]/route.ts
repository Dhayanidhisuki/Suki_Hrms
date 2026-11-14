/**
 * GET    /api/employees/[id]              — profile header summary (lightweight —
 *                                            tabs lazy-load their own data via
 *                                            dedicated routes)
 * DELETE /api/employees/[id]              — deactivate. Only flips `isActive` —
 *                                            `status` (active/on-leave/terminated/
 *                                            resigned) and `deletedAt` (reserved
 *                                            for genuine hard-delete) are untouched,
 *                                            so the profile stays reachable and
 *                                            reactivate (see .../reactivate) can
 *                                            restore it exactly as it was.
 */

import { NextRequest, NextResponse } from 'next/server';
import { onEmployeeLeft } from '@/lib/recruitment/auto-openings';
import { prisma } from '@/lib/prisma';
import { checkEmployeePermission, checkSpecificPermission } from '@/lib/rbac-employee';
import { logActivity } from '@/lib/activity-log';
import { getCompanyId } from '@/lib/companyScope';
import { scopeContextFromHeaders, visibleEmployeeWhere } from '@/lib/employee/scope';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const permErr = await checkEmployeePermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  // BRD 01 §20.3: a record outside the caller's data scope is absent (404),
  // matching the cross-tenant convention; superadmin bypasses.
  const ctx = scopeContextFromHeaders(request.headers);
  const scopeWhere = await visibleEmployeeWhere(ctx.userId, scope.companyId, { isSuperAdmin: ctx.isSuperAdmin });

  const { id } = await params;
  const employee = await prisma.employee.findFirst({
    where: { AND: [{ id: parseInt(id), companyId: scope.companyId, deletedAt: null }, scopeWhere] },
    select: {
      id: true,
      companyId: true,
      title: true,
      firstName: true,
      middleName: true,
      lastName: true,
      fatherName: true,
      employeeCode: true,
      oldEmployeeCode: true,
      profilePhotoPath: true,
      status: true,
      lifecycleState: true,
      isActive: true,
      createdAt: true,
      updatedAt: true,
      company: { select: { id: true, name: true } },
      reportingManager: {
        select: { id: true, firstName: true, lastName: true, employeeCode: true },
      },
      secondReportingManager: {
        select: { id: true, firstName: true, lastName: true, employeeCode: true },
      },
      jobInfos: {
        where: { effectiveTo: null },
        take: 1,
        select: {
          joinDate: true,
          confirmationDate: true,
          department: { select: { id: true, name: true } },
          designation: { select: { id: true, name: true } },
        },
      },
      personalDetails: { select: { id: true } },
      contactDetails: { select: { id: true } },
    },
  });

  if (!employee) {
    return NextResponse.json({ error: 'Employee not found' }, { status: 404 });
  }

  const currentJob = employee.jobInfos[0] ?? null;

  // Previous / next employee for the profile header's navigator. Ordering
  // mirrors the Employee Master list (createdAt desc) so "next" on the
  // profile is the row below on the list.
  const siblingSelect = { id: true, firstName: true, lastName: true, employeeCode: true, oldEmployeeCode: true };
  const siblingWhere = { companyId: employee.companyId, deletedAt: null };
  const [prev, next] = await Promise.all([
    prisma.employee.findFirst({
      where: { ...siblingWhere, createdAt: { gt: employee.createdAt } },
      orderBy: { createdAt: 'asc' },
      select: siblingSelect,
    }),
    prisma.employee.findFirst({
      where: { ...siblingWhere, createdAt: { lt: employee.createdAt } },
      orderBy: { createdAt: 'desc' },
      select: siblingSelect,
    }),
  ]);

  return NextResponse.json({
    prev,
    next,
    id: employee.id,
    companyId: employee.companyId,
    company: employee.company,
    title: employee.title,
    firstName: employee.firstName,
    middleName: employee.middleName,
    lastName: employee.lastName,
    fatherName: employee.fatherName,
    employeeCode: employee.employeeCode,
    oldEmployeeCode: employee.oldEmployeeCode,
    profilePhotoPath: employee.profilePhotoPath,
    status: employee.status,
    lifecycleState: employee.lifecycleState,
    isActive: employee.isActive,
    reportingManager: employee.reportingManager,
    department: currentJob?.department ?? null,
    designation: currentJob?.designation ?? null,
    joinDate: currentJob?.joinDate ?? null,
    confirmationDate: currentJob?.confirmationDate ?? null,
    // Simple per-tab completion indicator for the profile header.
    tabsCompleted: {
      personal: employee.personalDetails !== null,
      contact: employee.contactDetails !== null,
    },
  });
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const permErr = await checkSpecificPermission(request, 'employee.deactivate');
  if (permErr) return permErr;

  const { id } = await params;
  const employeeId = parseInt(id);
  const performedByUserId = Number(request.headers.get('x-user-id')) || null;

  const employee = await prisma.employee.findFirst({ where: { id: employeeId, deletedAt: null }, select: { isActive: true } });
  if (!employee) return NextResponse.json({ error: 'Employee not found' }, { status: 404 });
  if (!employee.isActive) return NextResponse.json({ error: 'Employee is already deactivated' }, { status: 409 });

  await prisma.$transaction(async (tx) => {
    await tx.employee.update({
      where: { id: employeeId },
      data: { isActive: false },
    });
    await logActivity(tx, {
      employeeId,
      activityType: 'deactivated',
      module: 'basic',
      performedByUserId,
      remarks: 'Employee deactivated',
    });
  });

  // Recruitment: the place they leave opens a Replacement draft job opening. Never blocks the deactivation.
  await onEmployeeLeft(employeeId, performedByUserId).catch((err) => console.error('[auto-openings] deactivate', err));

  return NextResponse.json({ message: 'Employee deactivated' }, { status: 200 });
}
