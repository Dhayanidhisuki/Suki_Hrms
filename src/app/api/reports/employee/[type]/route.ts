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
    const rows = await prisma.employeeKyc.findMany({
      where: { employee: { companyId: scope.companyId, deletedAt: null } },
      include: { employee: { select: { employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true, status: true } } },
      orderBy: { id: 'asc' },
    });
    return NextResponse.json({
      data: rows.map((r) => ({
        id: r.id,
        employeeCode: r.employee.oldEmployeeCode ?? r.employee.employeeCode,
        employeeName: `${r.employee.firstName} ${r.employee.lastName}`.trim(),
        employeeStatus: r.employee.status,
        hasPf: !!r.pfNumber,
        uanNumber: r.uanNumber,
        esiNumber: r.esiNumber,
        hasPan: !!r.panNumberEnc,
        hasAadhaar: !!r.aadhaarNumberEnc,
        hasDrivingLicence: !!r.drivingLicenceNumber,
        verificationStatus: r.verificationStatus ?? 'pending',
        verifiedDate: r.verifiedDate,
      })),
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
    const now = new Date();
    const rows = employees
      .filter((e) => e.personalDetails?.dateOfBirth)
      .map((e) => {
        const dob = e.personalDetails!.dateOfBirth!;
        const next = new Date(Date.UTC(now.getUTCFullYear(), dob.getUTCMonth(), dob.getUTCDate()));
        if (next < new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))) {
          next.setUTCFullYear(next.getUTCFullYear() + 1);
        }
        return {
          id: e.id,
          employeeCode: e.oldEmployeeCode ?? e.employeeCode,
          employeeName: `${e.firstName} ${e.lastName}`.trim(),
          department: jobByEmp.get(e.id)?.department?.name ?? null,
          dateOfBirth: dob,
          nextBirthday: next.toISOString().slice(0, 10),
          daysUntil: Math.ceil((next.getTime() - now.getTime()) / 86400000),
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
