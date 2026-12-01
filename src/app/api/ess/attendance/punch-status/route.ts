/**
 * GET /api/ess/attendance/punch-status
 *
 * Today's HRMS in-app punch state for the signed-in employee, so the ESS
 * attendance page renders the right button across reloads. `enabled` is
 * false when the company hasn't opted in (see Company.hrmsAttendancePunchEnabled)
 * — the page hides the whole card in that case.
 */
import { NextRequest, NextResponse } from 'next/server';
import { ensureDbConnected } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { resolveOwnEmployeeId } from '@/lib/reportingManager';
import { SOURCE_LABEL, fromIstWallClock, isHrmsPunchEnabledForCompany, istWallClock, loadEffectiveIn, loadEffectiveOut, utcMidnight } from '@/lib/attendancePunch';
import { LATE_CHECKOUT_AFTER_MINUTES, findOpenDay } from '@/lib/lateCheckout';

export async function GET(request: NextRequest) {
  await ensureDbConnected();
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const enabled = await isHrmsPunchEnabledForCompany(scope.companyId);
  if (!enabled) {
    return NextResponse.json({ enabled: false, inTime: null, outTime: null, openDay: null });
  }

  const employeeId = await resolveOwnEmployeeId(userId);
  if (!employeeId) {
    return NextResponse.json({ error: 'No linked employee record' }, { status: 403 });
  }

  const today = utcMidnight(istWallClock());
  // Checked in on the biometric device or the app counts: show that time and let them punch out here.
  const effectiveIn = await loadEffectiveIn(employeeId, today);
  // Likewise a check-out on the device or the app: show it (last out wins); they can still punch out again here.
  const effectiveOut = await loadEffectiveOut(employeeId, today);
  // An earlier day still checked in with no check-out: the card offers only Check Out for it
  // (src/lib/lateCheckout.ts) until it is closed. When today already has a check-in (the device
  // took it without asking), the open day is offered next to today's punch: `todayCheckedIn`.
  const open = await findOpenDay(employeeId, today);

  // Stored as an IST wall clock; the page wants the real instant for its clock and timer.
  return NextResponse.json({
    enabled: true,
    inTime: effectiveIn ? fromIstWallClock(effectiveIn.inTime) : null,
    inSource: effectiveIn?.source ?? null,
    inSourceLabel: effectiveIn ? SOURCE_LABEL[effectiveIn.source] ?? effectiveIn.source : null,
    outTime: effectiveOut ? fromIstWallClock(effectiveOut.outTime) : null,
    outSource: effectiveOut?.source ?? null,
    outSourceLabel: effectiveOut ? SOURCE_LABEL[effectiveOut.source] ?? effectiveOut.source : null,
    openDay: open
      ? {
          date: open.date.toISOString().slice(0, 10),
          inTime: fromIstWallClock(open.inTime),
          inSourceLabel: SOURCE_LABEL[open.inSource] ?? open.inSource,
          shiftEnd: fromIstWallClock(open.shiftEnd),
          // After a check-in today the day closes at shift end with no OT, whatever the job says, so
          // no "worked late / forgot" choice is offered. Reported as false here so the web card and
          // the mobile app, which both key that choice on this flag, skip it.
          otEligible: open.otEligible && !open.todayIn,
          lateAfterMinutes: LATE_CHECKOUT_AFTER_MINUTES,
          todayCheckedIn: open.todayIn !== null,
        }
      : null,
  });
}
