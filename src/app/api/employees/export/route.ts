/**
 * GET /api/employees/export — Excel export of the Employee Master: the Bulk
 * Upload template's sheets and columns, filled with every visible employee's
 * data (see lib/employee-bulk-export.ts), honoring the same search/status/
 * department/designation/type/unit filters and the same company + data
 * scope as the list view (GET /api/employees).
 *
 * Gated by employee.export (distinct from employee.view — being able to see
 * the list doesn't imply being able to extract it). PAN/Aadhaar are written
 * in full only when the caller also holds employee.kyc.reveal — the same
 * permission POST .../kyc/reveal requires — and each employee whose numbers
 * were included gets a kyc_revealed activity entry, as a single reveal does.
 * Everyone else gets the masked values.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { scopeContextFromHeaders, visibleEmployeeWhere } from '@/lib/employee/scope';
import { tryDecryptField, maskValue } from '@/lib/crypto';
import { buildEmployeeExportWorkbook } from '@/lib/employee-bulk-export';

const named = { select: { name: true } } as const;
const managerRef = { select: { employeeCode: true, oldEmployeeCode: true } } as const;

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'employee.export');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { searchParams } = new URL(request.url);
  const search = searchParams.get('search') ?? '';
  const status = searchParams.get('status');
  const departmentId = searchParams.get('departmentId');
  const designationId = searchParams.get('designationId');
  const employeeTypeId = searchParams.get('employeeTypeId');
  const unitId = searchParams.get('unitId');
  // Optional web-attendance site filter (same as GET /api/employees).
  const siteIdRaw = Number(searchParams.get('siteId'));
  const siteId = Number.isInteger(siteIdRaw) && siteIdRaw > 0 ? siteIdRaw : null;

  const jobInfoFilter =
    departmentId || designationId || employeeTypeId || unitId
      ? {
          some: {
            effectiveTo: null,
            ...(departmentId ? { departmentId: parseInt(departmentId) } : {}),
            ...(designationId ? { designationId: parseInt(designationId) } : {}),
            ...(employeeTypeId ? { employeeTypeId: parseInt(employeeTypeId) } : {}),
            ...(unitId ? { unitId: parseInt(unitId) } : {}),
          },
        }
      : undefined;

  const ctx = scopeContextFromHeaders(request.headers);
  const scopeWhere = await visibleEmployeeWhere(ctx.userId, scope.companyId, { isSuperAdmin: ctx.isSuperAdmin });

  const where = {
    AND: [scopeWhere],
    companyId: scope.companyId,
    deletedAt: null,
    ...(status ? { status } : {}),
    ...(jobInfoFilter ? { jobInfos: jobInfoFilter } : {}),
    ...(siteId ? { attendanceSites: { some: { siteId } } } : {}),
    ...(search
      ? {
          OR: [
            { employeeCode: { contains: search } },
            { oldEmployeeCode: { contains: search } },
            { firstName: { contains: search } },
            { lastName: { contains: search } },
          ],
        }
      : {}),
  };

  const [employees, revealErr] = await Promise.all([
    prisma.employee.findMany({
      where,
      orderBy: { employeeCode: 'asc' },
      // Photo bytes aren't exported — don't read ~75 KB per row for nothing.
      omit: { profilePhoto: true },
      include: {
        company: named,
        reportingManager: managerRef,
        secondReportingManager: managerRef,
        jobInfos: {
          where: { effectiveTo: null },
          take: 1,
          include: {
            unit: named,
            department: named,
            subDepartment: named,
            designation: named,
            employeeType: named,
            category: named,
            grade: named,
            level: named,
          },
        },
        personalDetails: true,
        contactDetails: true,
        passport: true,
        educations: { orderBy: { id: 'asc' } },
        experiences: { orderBy: { fromDate: 'asc' } },
        dependents: { orderBy: { id: 'asc' } },
        emergencyContacts: { orderBy: { id: 'asc' } },
        employeeBenefits: { where: { isActive: true }, include: { benefitRate: { select: { code: true } } } },
        assetAllocations: { where: { returnedDate: null }, include: { assetMaster: named } },
        skills: { orderBy: { id: 'asc' } },
        kyc: true,
        bankDetail: true,
      },
    }),
    checkSpecificPermission(request, 'employee.kyc.reveal'),
  ]);
  const kycFull = revealErr === null;

  // JobInfo carries the cost centre id only — resolve the names in one pass.
  const ccIds = [...new Set(employees.map((e) => e.jobInfos[0]?.costCentreId).filter((v): v is number => v != null))];
  const costCentres = ccIds.length ? await prisma.costCentre.findMany({ where: { id: { in: ccIds } }, select: { id: true, name: true } }) : [];
  const costCentreName = new Map(costCentres.map((c) => [c.id, c.name]));

  const revealedIds: number[] = [];
  const rows = employees.map((e) => {
    const pan = tryDecryptField(e.kyc?.panNumberEnc);
    const aadhaar = tryDecryptField(e.kyc?.aadhaarNumberEnc);
    if (kycFull && (pan || aadhaar)) revealedIds.push(e.id);
    return {
      ...e,
      costCentreName: costCentreName.get(e.jobInfos[0]?.costCentreId ?? 0) ?? null,
      panNumber: kycFull ? pan : maskValue(pan),
      aadhaarNumber: kycFull ? aadhaar : maskValue(aadhaar),
    };
  });

  if (revealedIds.length > 0) {
    await prisma.employeeActivity.createMany({
      data: revealedIds.map((employeeId) => ({
        employeeId,
        activityType: 'kyc_revealed',
        module: 'kyc',
        performedByUserId: ctx.userId || null,
        remarks: 'Sensitive KYC fields (PAN/Aadhaar) were included in full in an Employee Master export',
        source: 'web',
      })),
    });
  }

  const filters = [
    search && `Search "${search}"`,
    status && `Status ${status}`,
    departmentId && `Department #${departmentId}`,
    designationId && `Designation #${designationId}`,
    employeeTypeId && `Employee Type #${employeeTypeId}`,
    unitId && `Unit #${unitId}`,
    siteId && `Site #${siteId}`,
  ].filter((f): f is string => Boolean(f));

  const buffer = await buildEmployeeExportWorkbook(rows, { generatedAt: new Date(), filters, kycFull });
  const filename = `employee-master-${new Date().toISOString().slice(0, 10)}.xlsx`;

  return new NextResponse(buffer, {
    status: 200,
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${filename}"`,
    },
  });
}
