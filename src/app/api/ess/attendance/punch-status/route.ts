/**
 * GET /api/ess/attendance/punch-status
 *
 * Today's HRMS in-app punch state for the signed-in employee, so the ESS
 * attendance page renders the right button across reloads. `enabled` is
 * false when the company hasn't opted in (see Company.hrmsAttendancePunchEnabled)
 * — the page hides the whole card in that case.
 */
import { NextRequest, NextResponse } from 'next/server';
import { prisma, ensureDbConnected } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { resolveOwnEmployeeId } from '@/lib/reportingManager';
import { SOURCE_LABEL, fromIstWallClock, isHrmsPunchEnabledForCompany, istWallClock, loadEffectiveIn, utcMidnight } from '@/lib/attendancePunch';

export async function GET(request: NextRequest) {
  await ensureDbConnected();
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const enabled = await isHrmsPunchEnabledForCompany(scope.companyId);
  if (!enabled) {
    return NextResponse.json({ enabled: false, inTime: null, outTime: null });
  }

  const employeeId = await resolveOwnEmployeeId(userId);
  if (!employeeId) {
    return NextResponse.json({ error: 'No linked employee record' }, { status: 403 });
  }

  const today = utcMidnight(istWallClock());
  const row = await prisma.attendanceSourceDay.findUnique({
    where: { employeeId_date_source: { employeeId, date: today, source: 'hrms' } },
    select: { inTime: true, outTime: true },
  });
  // Checked in on the biometric device or the app counts: show that time and let them punch out here.
  const effectiveIn = await loadEffectiveIn(employeeId, today);

  // Stored as an IST wall clock; the page wants the real instant for its clock and timer.
  return NextResponse.json({
    enabled: true,
    inTime: effectiveIn ? fromIstWallClock(effectiveIn.inTime) : null,
    inSource: effectiveIn?.source ?? null,
    inSourceLabel: effectiveIn ? SOURCE_LABEL[effectiveIn.source] ?? effectiveIn.source : null,
    outTime: row?.outTime ? fromIstWallClock(row.outTime) : null,
  });
}
