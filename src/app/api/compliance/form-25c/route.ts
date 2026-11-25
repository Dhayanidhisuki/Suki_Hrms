/**
 * GET /api/compliance/form-25c?employeeId=
 *   Form-25C Photo Identity Card (Rule 103-C, TN Factories Rules) — every
 *   field the printed card shows: identity, job, contact, blood group,
 *   father/emergency contact, photo path and the factory identity block.
 */

import { NextRequest, NextResponse } from 'next/server';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { prisma } from '@/lib/prisma';
import { empId } from '@/lib/employeeId';

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'employee.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const employeeId = Number(request.nextUrl.searchParams.get('employeeId'));
  if (!employeeId) return NextResponse.json({ error: 'employeeId is required' }, { status: 400 });

  const [employee, company] = await Promise.all([
    prisma.employee.findFirst({
      where: { id: employeeId, companyId: scope.companyId, deletedAt: null },
      select: {
        id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true,
        fatherName: true, profilePhotoPath: true,
        personalDetails: { select: { dateOfBirth: true, bloodGroup: true } },
        contactDetails: true,
        emergencyContacts: {
          where: { isPrimary: true }, take: 1,
          select: { contactName: true, mobile: true, homePhone: true },
        },
        jobInfos: {
          where: { effectiveTo: null }, take: 1,
          select: { joinDate: true, designation: { select: { name: true } }, department: { select: { name: true } } },
        },
      },
    }),
    prisma.company.findFirst({
      where: { id: scope.companyId },
      select: { name: true, factoryRegNo: true, addressLine1: true, addressLine2: true, city: true, state: true, pincode: true, address: true, phone: true },
    }),
  ]);
  if (!employee) return NextResponse.json({ error: 'Employee not found' }, { status: 404 });

  const cd = employee.contactDetails;
  const addr = cd?.presentAddressLine1
    ? [cd.presentAddressLine1, cd.presentAddressLine2, cd.presentCity, cd.presentState, cd.presentPincode].filter(Boolean).join(', ')
    : [cd?.permanentAddressLine1, cd?.permanentAddressLine2, cd?.permanentCity, cd?.permanentState, cd?.permanentPincode].filter(Boolean).join(', ');
  const companyAddress =
    company?.address ??
    [company?.addressLine1, company?.addressLine2, company?.city, company?.state, company?.pincode].filter(Boolean).join(', ');

  return NextResponse.json({
    employee: {
      id: employee.id,
      name: `${employee.firstName} ${employee.lastName}`.trim(),
      employeeCode: empId(employee),
      department: employee.jobInfos[0]?.department?.name ?? null,
      designation: employee.jobInfos[0]?.designation?.name ?? null,
      joinDate: employee.jobInfos[0]?.joinDate?.toISOString().slice(0, 10) ?? null,
      bloodGroup: employee.personalDetails?.bloodGroup ?? null,
      dateOfBirth: employee.personalDetails?.dateOfBirth?.toISOString().slice(0, 10) ?? null,
      contactNo: cd?.presentMobile ?? cd?.permanentMobile ?? null,
      address: addr || null,
      fatherName: employee.fatherName ?? null,
      emergencyContact: employee.emergencyContacts[0]?.mobile ?? employee.emergencyContacts[0]?.homePhone ?? null,
      photoUrl: employee.profilePhotoPath ?? null,
    },
    factory: {
      companyName: company?.name ?? null,
      address: companyAddress || null,
      registrationNo: company?.factoryRegNo ?? null,
      phone: company?.phone ?? null,
    },
  });
}
