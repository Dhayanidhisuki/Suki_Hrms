/**
 * GET /api/workforce/attendance/hrms-punch-photo?employeeId=&date=YYYY-MM-DD
 *
 * The liveness selfie(s) captured by an in-app HRMS attendance punch
 * (AttendanceSourceDay.inPhoto/outPhoto, source='hrms' — see
 * src/app/api/ess/attendance/punch-in/route.ts). Fetched on demand, not
 * embedded in the daily attendance list response, since a base64 photo per
 * employee per day would bloat that payload for every row whether or not
 * anyone looks at it.
 *
 * Same permission as the daily attendance view itself — this is HR/Admin
 * audit evidence, not a general-purpose photo endpoint.
 *
 * Also returns facePhoto: the straight photo from the employee's face setup
 * (the in-use set), so HR can compare the punch selfie with the person the
 * account belongs to. Null when the employee has no face setup.
 */
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId, findEmployeeInCompany } from '@/lib/companyScope';

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'workforce.attendance.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { searchParams } = new URL(request.url);
  const employeeId = Number(searchParams.get('employeeId'));
  const dateParam = searchParams.get('date');
  if (!employeeId || !dateParam) {
    return NextResponse.json({ error: 'employeeId and date are required' }, { status: 400 });
  }
  const date = new Date(dateParam);
  if (Number.isNaN(date.getTime())) {
    return NextResponse.json({ error: 'Invalid date' }, { status: 400 });
  }

  const employee = await findEmployeeInCompany(employeeId, scope.companyId);
  if (!employee) return NextResponse.json({ error: 'Employee not found' }, { status: 404 });

  const [row, enrollment] = await Promise.all([prisma.attendanceSourceDay.findUnique({
    where: { employeeId_date_source: { employeeId, date, source: 'hrms' } },
    select: { inTime: true, outTime: true, inPhoto: true, outPhoto: true, inPhotoCheck: true, inPhotoScore: true, inPhotoMatch: true, outPhotoCheck: true, outPhotoScore: true, outPhotoMatch: true },
  }), prisma.faceEnrollment.findFirst({
    where: { employeeId, status: 'approved' },
    orderBy: { reviewedAt: 'desc' },
    select: { samples: { where: { pose: 'front' }, select: { photo: true }, take: 1 } },
  })]);

  return NextResponse.json({
    inTime: row?.inTime ?? null,
    outTime: row?.outTime ?? null,
    inPhoto: row?.inPhoto ?? null,
    outPhoto: row?.outPhoto ?? null,
    inPhotoCheck: row?.inPhotoCheck ?? null,
    inPhotoScore: row?.inPhotoScore ?? null,
    inPhotoMatch: row?.inPhotoMatch ?? null,
    outPhotoCheck: row?.outPhotoCheck ?? null,
    outPhotoScore: row?.outPhotoScore ?? null,
    outPhotoMatch: row?.outPhotoMatch ?? null,
    facePhoto: enrollment?.samples[0]?.photo ?? null,
  });
}
