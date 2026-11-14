/**
 * GET /api/reports/employee/[type]
 *   summary  — directory register: code, name, dept/designation/type/unit,
 *              join date, status, contact.
 *   birthday — employees with a date of birth, with the next upcoming
 *              birthday date (client sorts/groups by month).
 *   kyc      — EmployeeKyc verification register. PAN/Aadhaar are encrypted
 *              at rest — this reports presence (set/not set), never values.
 */

import { NextRequest, NextResponse } from 'next/server';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { prisma } from '@/lib/prisma';
import { istWallClock } from '@/lib/attendancePunch';

const TYPES = ['summary', 'birthday', 'kyc'] as const;
type ReportType = (typeof TYPES)[number];

export async function GET(request: NextRequest, { params }: { params: Promise<{ type: string }> }) {
  const permErr = await checkSpecificPermission(request, 'employee.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { type } = await params;
  const rt = type.toLowerCase() as ReportType;
  if (!TYPES.includes(rt)) {
    return NextResponse.json({ error: `Unknown report type '${type}' — expected ${TYPES.join(' | ')}` }, { status: 400 });
  }

  if (rt === 'kyc') {
    // Every employee, not only those with a KYC record — someone with no KYC
    // at all is exactly who this report has to show (all documents missing).
    const emps = await prisma.employee.findMany({
      where: { companyId: scope.companyId, deletedAt: null },
      select: {
        id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true, status: true,
        kyc: {
          select: {
            pfNumber: true, uanNumber: true, esiNumber: true, panNumberEnc: true, aadhaarNumberEnc: true,
            drivingLicenceNumber: true, verificationStatus: true, verifiedDate: true,
          },
        },
      },
      orderBy: { employeeCode: 'asc' },
    });
    return NextResponse.json({
      data: emps.map((e) => {
        const r = e.kyc;
        return {
          id: e.id,
          employeeCode: e.oldEmployeeCode ?? e.employeeCode,
          employeeName: `${e.firstName} ${e.lastName}`.trim(),
          employeeStatus: e.status,
          hasPf: !!r?.pfNumber,
          uanNumber: r?.uanNumber ?? null,
          esiNumber: r?.esiNumber ?? null,
          hasPan: !!r?.panNumberEnc,
          hasAadhaar: !!r?.aadhaarNumberEnc,
          hasDrivingLicence: !!r?.drivingLicenceNumber,
          verificationStatus: r ? r.verificationStatus ?? 'pending' : 'not submitted',
          verifiedDate: r?.verifiedDate ?? null,
        };
      }),
    });
  }

  const employees = await prisma.employee.findMany({
    where: { companyId: scope.companyId, deletedAt: null },
    select: {
      id: true,
      employeeCode: true,
      oldEmployeeCode: true,
      firstName: true,
      lastName: true,
      officeEmail: true,
      status: true,
      isActive: true,
      personalDetails: { select: { dateOfBirth: true } },
      jobInfos: { orderBy: { effectiveFrom: 'asc' }, take: 1, select: { joinDate: true } },
    },
    orderBy: { employeeCode: 'asc' },
  });
  // Current job row for dept/designation.
  const currentJobs = await prisma.jobInfo.findMany({
    where: { employeeId: { in: employees.map((e) => e.id) }, effectiveTo: null },
    select: {
      employeeId: true,
      department: { select: { name: true } },
      designation: { select: { name: true } },
      employeeType: { select: { name: true } },
      unit: { select: { name: true } },
    },
  });
  const jobByEmp = new Map(currentJobs.map((j) => [j.employeeId, j]));

  if (rt === 'birthday') {
    // Dates of birth are stored either at UTC midnight or at Indian midnight
    // (18:30 UTC the day before). Reading every date on the Indian calendar
    // gives the right day for both — reading the UTC date showed half the
    // birthdays one day early. Today is the Indian date too.
    const today = istWallClock(new Date());
    const todayStart = Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate());
    const rows = employees
      // Current employees only — not people who have left.
      .filter((e) => e.personalDetails?.dateOfBirth && e.isActive && !['terminated', 'resigned'].includes(e.status))
      .map((e) => {
        const dob = istWallClock(e.personalDetails!.dateOfBirth!);
        const next = new Date(Date.UTC(today.getUTCFullYear(), dob.getUTCMonth(), dob.getUTCDate()));
        if (next.getTime() < todayStart) {
          next.setUTCFullYear(next.getUTCFullYear() + 1);
        }
        return {
          id: e.id,
          employeeCode: e.oldEmployeeCode ?? e.employeeCode,
          employeeName: `${e.firstName} ${e.lastName}`.trim(),
          department: jobByEmp.get(e.id)?.department?.name ?? null,
          dateOfBirth: dob.toISOString().slice(0, 10),
          nextBirthday: next.toISOString().slice(0, 10),
          daysUntil: Math.round((next.getTime() - todayStart) / 86400000),
        };
      })
      .sort((a, b) => a.daysUntil - b.daysUntil);
    return NextResponse.json({ data: rows });
  }

  // summary
  return NextResponse.json({
    data: employees.map((e) => {
      const job = jobByEmp.get(e.id);
      return {
        id: e.id,
        employeeCode: e.oldEmployeeCode ?? e.employeeCode,
        referenceCode: e.employeeCode,
        employeeName: `${e.firstName} ${e.lastName}`.trim(),
        department: job?.department?.name ?? null,
        designation: job?.designation?.name ?? null,
        employeeType: job?.employeeType?.name ?? null,
        unit: job?.unit?.name ?? null,
        joinDate: e.jobInfos[0]?.joinDate ?? null,
        officeEmail: e.officeEmail,
        status: e.status,
      };
    }),
  });
}
