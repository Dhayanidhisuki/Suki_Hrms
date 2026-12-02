/**
 * GET /api/workforce/my-dashboard?year=YYYY&month=1-12
 *   One aggregate payload for the ESS dashboard page: profile card fields,
 *   today's attendance, the requested month's daily rows (for the flag
 *   chart) + monthly summary, missing/absent entry lists, leave balances,
 *   the employee's own pending request counts, pending approval counts
 *   (when the employee manages others), and the latest published payslip.
 *   Self-service: employeeId is resolved from the session, never taken
 *   from the client. year/month default to the current month.
 */

import { salaryCycle } from '@/lib/salaryCycle';
import { cycleRuleForEmployee } from '@/lib/salaryCycleDb';
import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { loadLateAfterGrace } from '@/lib/lateGrace';
import { effectivePermissionHours } from '@/lib/permissionUsage';
import { getCompanyId } from '@/lib/companyScope';
import { resolveOwnEmployeeId, listAllReports } from '@/lib/reportingManager';
import { getFreeHoursPerMonth } from '@/lib/permissionPolicy';
import { empId } from '@/lib/employeeId';

const TWO_STAGE_PENDING = ['pending_manager', 'pending_hr'];

export async function GET(request: NextRequest) {
  try {
    const userId = Number(request.headers.get('x-user-id'));
    if (!userId) {
      return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
    }
    const scope = getCompanyId(request);
    if ('error' in scope) return scope.error;

    const ownEmployeeId = await resolveOwnEmployeeId(userId);
    if (!ownEmployeeId) {
      return NextResponse.json({ error: 'This login has no linked employee record' }, { status: 403 });
    }

    const now = new Date();
  const { searchParams } = new URL(request.url);
  const year = Number(searchParams.get('year')) || now.getUTCFullYear();
  const month = Number(searchParams.get('month')) || now.getUTCMonth() + 1;
  if (month < 1 || month > 12) {
    return NextResponse.json({ error: 'month must be 1-12' }, { status: 400 });
  }

  const monthStart = new Date(Date.UTC(year, month - 1, 1));
  const monthEnd = new Date(Date.UTC(year, month, 1));
  // Attendance follows the salary cycle (Masters > Payroll Workflow Config), like its monthly summary.
  const cycleRule = await cycleRuleForEmployee(ownEmployeeId);
  const cycle = salaryCycle(year, month, cycleRule);
  const todayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const todayEnd = new Date(todayStart);
  todayEnd.setUTCDate(todayEnd.getUTCDate() + 1);
  // Same `year` the leave balance table below is scoped to — "taken this
  // year" should mean the same year across every service on this page.
  const yearStart = new Date(Date.UTC(year, 0, 1));
  const yearEnd = new Date(Date.UTC(year + 1, 0, 1));

  const employee = await prisma.employee.findFirst({
    where: { id: ownEmployeeId, deletedAt: null },
    select: {
      employeeCode: true,
      oldEmployeeCode: true,
      firstName: true,
      middleName: true,
      lastName: true,
      status: true,
      lifecycleState: true,
      profilePhotoPath: true,
      officeEmail: true,
      company: { select: { name: true } },
      // Shown on the ESS profile card so the employee can see who their
      // requests route to. Name only — no contact details, since this is a
      // read-only label, not a directory entry.
      reportingManager: {
        select: { firstName: true, middleName: true, lastName: true, employeeCode: true, oldEmployeeCode: true },
      },
      personalDetails: { select: { personalEmail: true, dateOfBirth: true } },
      contactDetails: { select: { presentMobile: true, permanentMobile: true } },
      jobInfos: {
        where: { effectiveTo: null },
        take: 1,
        select: {
          joinDate: true,
          department: { select: { name: true } },
          designation: { select: { name: true } },
          employeeType: { select: { name: true } },
          category: { select: { name: true } },
        },
      },
    },
  });
  if (!employee) {
    return NextResponse.json({ error: 'Employee not found' }, { status: 404 });
  }

  const daySelect = {
    id: true,
    date: true,
    status: true,
    inTime: true,
    outTime: true,
    workingMinutes: true,
    lateMinutes: true,
    earlyOutMinutes: true,
    otMinutesCalculated: true,
    otMinutesApproved: true,
    otApprovalStatus: true,
    shiftMasterId: true,
    shiftMaster: { select: { code: true, name: true } },
  } as const;

  const [
    monthDays,
    today,
    monthSummary,
    leaveBalances,
    reports,
    latestPayslip,
    reqLeave,
    reqMispunch,
    reqPermission,
    reqOnDuty,
    reqWfh,
    reqCompOff,
    reqShiftChange,
    reqLoan,
    reqEncashment,
    monthLeaveApplications,
    monthCompOffRequests,
    reqOtRequest,
    compOffBalance,
    wfhApprovedYear,
    onDutyApprovedYear,
    mispunchApprovedYear,
    shiftChangeApprovedYear,
    otApprovedYear,
    otPendingNow,
  ] = await Promise.all([
    prisma.dailyAttendance.findMany({
      where: { employeeId: ownEmployeeId, date: { gte: cycle.start, lt: cycle.endExclusive } },
      select: daySelect,
      orderBy: { date: 'asc' },
    }),
    prisma.dailyAttendance.findFirst({
      where: { employeeId: ownEmployeeId, date: { gte: todayStart, lt: todayEnd } },
      select: daySelect,
    }),
    prisma.monthlyAttendanceSummary.findUnique({
      where: { employeeId_year_month: { employeeId: ownEmployeeId, year, month } },
    }),
    prisma.leaveBalance.findMany({
      // A soft-deleted/deactivated leave type shouldn't keep showing on the
      // dashboard even though its old LeaveBalance rows remain.
      where: { employeeId: ownEmployeeId, year, leaveMaster: { isActive: true, deletedAt: null } },
      include: { leaveMaster: { select: { id: true, code: true, name: true } } },
      orderBy: { leaveMaster: { name: 'asc' } },
    }),
    listAllReports(ownEmployeeId),
    prisma.payrollLine.findFirst({
      where: {
        employeeId: ownEmployeeId,
        payrollRun: { companyId: scope.companyId, status: { in: ['APPROVED', 'LOCKED'] } },
        // Pushed-from-attendance runs: only after HR circulated the payslip.
        OR: [{ circulatedAt: { not: null } }, { payrollRun: { payslipOnCirculate: false } }],
      },
      select: {
        id: true,
        netSalary: true,
        payrollRun: { select: { year: true, month: true } },
      },
      orderBy: [{ payrollRun: { year: 'desc' } }, { payrollRun: { month: 'desc' } }],
    }),
    // Own pending request counts — "open" means still somewhere in the
    // approval pipeline, matching each module's status convention.
    prisma.leaveApplication.count({ where: { employeeId: ownEmployeeId, status: { in: TWO_STAGE_PENDING } } }),
    prisma.mispunchCorrection.count({ where: { employeeId: ownEmployeeId, status: { in: TWO_STAGE_PENDING } } }),
    prisma.permissionRequest.count({ where: { employeeId: ownEmployeeId, status: { in: TWO_STAGE_PENDING } } }),
    prisma.onDutyRequest.count({ where: { employeeId: ownEmployeeId, status: { in: TWO_STAGE_PENDING } } }),
    prisma.wfhRequest.count({ where: { employeeId: ownEmployeeId, status: { in: TWO_STAGE_PENDING } } }),
    prisma.compOffRequest.count({ where: { employeeId: ownEmployeeId, status: 'pending' } }),
    prisma.shiftChangeRequest.count({ where: { employeeId: ownEmployeeId, status: 'pending' } }),
    prisma.loan.count({ where: { employeeId: ownEmployeeId, status: 'pending' } }),
    prisma.leaveEncashmentRequest.count({ where: { employeeId: ownEmployeeId, status: 'SUBMITTED' } }),
    // For labeling the Absent/LOP list below with what was actually applied
    // for that day, rather than the generic attendance status.
    prisma.leaveApplication.findMany({
      where: {
        employeeId: ownEmployeeId,
        status: { notIn: ['rejected', 'cancelled', 'revoked'] },
        fromDate: { lt: monthEnd },
        toDate: { gte: monthStart },
      },
      select: { fromDate: true, toDate: true, status: true, leaveMaster: { select: { name: true } } },
    }),
    prisma.compOffRequest.findMany({
      where: {
        employeeId: ownEmployeeId,
        status: { notIn: ['rejected', 'revoked'] },
        requestedDate: { gte: monthStart, lt: monthEnd },
      },
      select: { requestedDate: true, status: true },
    }),
    prisma.oTRequest.count({ where: { employeeId: ownEmployeeId, status: { in: TWO_STAGE_PENDING } } }),
    // The "how much have I taken / how much is left" side of the picture —
    // the counts above are pending-only, which answers "what's still in
    // flight" but not "what have I actually used this year." Comp-off has a
    // real running balance (earned/used/expired); the rest have no quota
    // concept, so "approved this year" is the closest analogue to a balance.
    prisma.compOffBalance.findUnique({ where: { employeeId: ownEmployeeId } }),
    // Rows, not counts — the dashboard shows days (sum of each request's
    // span) as well as the request count.
    prisma.wfhRequest.findMany({ where: { employeeId: ownEmployeeId, status: 'approved', fromDate: { gte: yearStart, lt: yearEnd } }, select: { fromDate: true, toDate: true } }),
    prisma.onDutyRequest.findMany({ where: { employeeId: ownEmployeeId, status: 'approved', fromDate: { gte: yearStart, lt: yearEnd } }, select: { fromDate: true, toDate: true } }),
    prisma.mispunchCorrection.count({ where: { employeeId: ownEmployeeId, status: 'approved', date: { gte: yearStart, lt: yearEnd } } }),
    prisma.shiftChangeRequest.count({ where: { employeeId: ownEmployeeId, status: 'approved', requestedDate: { gte: yearStart, lt: yearEnd } } }),
    prisma.dailyAttendance.aggregate({
      where: { employeeId: ownEmployeeId, otApprovalStatus: 'approved', date: { gte: yearStart, lt: yearEnd } },
      _sum: { otMinutesApproved: true },
    }),
    prisma.dailyAttendance.count({ where: { employeeId: ownEmployeeId, otApprovalStatus: { in: TWO_STAGE_PENDING } } }),
  ]);

  // date (yyyy-mm-dd) -> label to show instead of the raw attendance status,
  // e.g. "Casual Leave" or "Comp-Off" instead of a flat "LOP" — the attendance
  // status only reflects punches, not what the employee actually applied for.
  const dayLabel = new Map<string, string>();
  const dKey = (d: Date) => d.toISOString().slice(0, 10);
  for (const la of monthLeaveApplications) {
    const suffix = la.status === 'approved' ? '' : ' (Pending)';
    for (let d = new Date(la.fromDate); d <= la.toDate; d.setUTCDate(d.getUTCDate() + 1)) {
      dayLabel.set(dKey(d), `${la.leaveMaster.name}${suffix}`);
    }
  }
  for (const co of monthCompOffRequests) {
    dayLabel.set(dKey(co.requestedDate), co.status === 'approved' ? 'Comp-Off' : 'Comp-Off (Pending)');
  }

  // Pending approvals awaiting this employee as reporting manager (level 1
  // or 2 — listAllReports covers both). Zero for pure ICs.
  const reportIds = reports.map((r) => r.id);
  let approvals = { leave: 0, mispunch: 0, permission: 0, onDuty: 0, wfh: 0, ot: 0 };
  if (reportIds.length > 0) {
    const [aLeave, aMispunch, aPermission, aOnDuty, aWfh, aOt] = await Promise.all([
      prisma.leaveApplication.count({ where: { status: 'pending_manager', employeeId: { in: reportIds } } }),
      prisma.mispunchCorrection.count({ where: { status: 'pending_manager', employeeId: { in: reportIds } } }),
      prisma.permissionRequest.count({ where: { status: 'pending_manager', employeeId: { in: reportIds } } }),
      prisma.onDutyRequest.count({ where: { status: 'pending_manager', employeeId: { in: reportIds } } }),
      prisma.wfhRequest.count({ where: { status: 'pending_manager', employeeId: { in: reportIds } } }),
      prisma.dailyAttendance.count({ where: { otApprovalStatus: 'pending_manager', employeeId: { in: reportIds } } }),
    ]);
    approvals = { leave: aLeave, mispunch: aMispunch, permission: aPermission, onDuty: aOnDuty, wfh: aWfh, ot: aOt };
  }

  // Permission balance for the selected month (the dashboard's year/month
  // selector). Uses the same helper as the ESS permission page and the HR
  // usage view, and counts pending hours the same way, so all three agree on
  // what is left.
  const permMonthStart = monthStart;
  const permMonthEnd = monthEnd;
  const [permFreeHours, permRequests] = await Promise.all([
    getFreeHoursPerMonth(scope.companyId),
    prisma.permissionRequest.findMany({
      where: {
        employeeId: ownEmployeeId,
        date: { gte: permMonthStart, lt: permMonthEnd },
        status: { in: ['pending_manager', 'pending_hr', 'approved'] },
      },
      select: { hours: true, usedHours: true, status: true },
    }),
  ]);
  // Approved requests count only what was used once settled (permissionUsage.ts).
  const permApproved = permRequests.filter((r) => r.status === 'approved').reduce((s, r) => s + effectivePermissionHours(r), 0);
  const permPending = permRequests.filter((r) => r.status !== 'approved').reduce((s, r) => s + Number(r.hours), 0);
  const permUsed = permApproved + permPending;

  const job = employee.jobInfos[0];

  // Calendar days covered by a set of requests (inclusive from/to).
  const spanDays = (rows: { fromDate: Date; toDate: Date }[]) =>
    rows.reduce((acc, r) => acc + Math.max(0, Math.round((r.toDate.getTime() - r.fromDate.getTime()) / 86400000) + 1), 0);

    // Late-in shown after the shift grace and approved permission (same order as LOM).
    const own = (d: { date: Date; shiftMasterId: number | null; lateMinutes: number }) => ({ ...d, employeeId: ownEmployeeId });
    const lateShown = await loadLateAfterGrace(scope.companyId, [...monthDays.map(own), ...(today ? [own(today)] : [])]);

    return NextResponse.json({
      // Read-only flag for the assistant's birthday greeting — the date itself is not sent.
      birthdayToday: (() => {
        const dob = employee.personalDetails?.dateOfBirth;
        if (!dob) return false;
        const ist = new Date(Date.now() + 5.5 * 3_600_000);
        return dob.getUTCMonth() === ist.getUTCMonth() && dob.getUTCDate() === ist.getUTCDate();
      })(),
      profile: {
        employeeCode: empId(employee),
        oldEmployeeCode: employee.oldEmployeeCode,
        firstName: employee.firstName,
        name: [employee.firstName, employee.middleName, employee.lastName].filter(Boolean).join(' '),
        status: employee.status,
        lifecycleState: employee.lifecycleState,
        photoPath: employee.profilePhotoPath,
        email: employee.officeEmail ?? employee.personalDetails?.personalEmail ?? null,
        mobile: employee.contactDetails?.presentMobile ?? employee.contactDetails?.permanentMobile ?? null,
        company: employee.company?.name ?? null,
        joinDate: job?.joinDate ?? null,
        department: job?.department?.name ?? null,
        designation: job?.designation?.name ?? null,
        employeeType: job?.employeeType?.name ?? null,
        category: job?.category?.name ?? null,
        reportingManager: employee.reportingManager
          ? [
              employee.reportingManager.firstName,
              employee.reportingManager.middleName,
              employee.reportingManager.lastName,
            ]
              .filter(Boolean)
              .join(' ')
          : null,
        reportingManagerCode: employee.reportingManager ? empId(employee.reportingManager) : null,
      },
      today: today ? { ...today, lateMinutes: lateShown(own(today)) } : today,
      month: {
        year,
        month,
        days: monthDays.map((d) => ({ ...d, lateMinutes: lateShown(own(d)), requestLabel: dayLabel.get(dKey(d.date)) ?? null })),
        summary: monthSummary,
        cycleRule,
      },
      leaveBalances: leaveBalances.map((b) => ({
        leaveMasterId: b.leaveMasterId,
        code: b.leaveMaster.code,
        name: b.leaveMaster.name,
        opening: Number(b.openingBalance),
        accrued: Number(b.accrued),
        availed: Number(b.availed),
        carryForwardIn: Number(b.carryForwardIn),
        adjusted: Number(b.adjusted),
        total: Number(b.openingBalance) + Number(b.accrued) + Number(b.carryForwardIn) + Number(b.adjusted),
        used: Number(b.availed),
        available: Number(b.closingBalance),
        closing: Number(b.closingBalance),
        pendingApproval: Number(b.pendingApproval),
      })),
      requests: {
        leave: reqLeave,
        mispunch: reqMispunch,
        permission: reqPermission,
        onDuty: reqOnDuty,
        wfh: reqWfh,
        compOff: reqCompOff,
        shiftChange: reqShiftChange,
        loan: reqLoan,
        encashment: reqEncashment,
        otRequest: reqOtRequest,
      },
      permission: {
        year,
        month,
        freeHoursPerMonth: permFreeHours,
        approvedHours: Number(permApproved.toFixed(2)),
        pendingHours: Number(permPending.toFixed(2)),
        usedHours: Number(permUsed.toFixed(2)),
        remainingHours: Number(Math.max(0, permFreeHours - permUsed).toFixed(2)),
      },
      compOffBalance: compOffBalance
        ? {
            available: Number(compOffBalance.balance),
            earned: Number(compOffBalance.earned),
            used: Number(compOffBalance.used),
            expired: Number(compOffBalance.expired),
            encashed: Number(compOffBalance.encashed),
          }
        : null,
      // One row per service with no quota/balance of its own — "approved this
      // year" is the closest analogue to "how much have I used," alongside
      // the same pending count `requests` above already carries.
      serviceRecords: {
        // approvedYear stays a request count; approvedDaysYear sums the days.
        wfh: { approvedYear: wfhApprovedYear.length, approvedDaysYear: spanDays(wfhApprovedYear), pendingNow: reqWfh },
        onDuty: { approvedYear: onDutyApprovedYear.length, approvedDaysYear: spanDays(onDutyApprovedYear), pendingNow: reqOnDuty },
        mispunch: { approvedYear: mispunchApprovedYear, pendingNow: reqMispunch },
        shiftChange: { approvedYear: shiftChangeApprovedYear, pendingNow: reqShiftChange },
        ot: {
          approvedHoursYear: Math.round(((otApprovedYear._sum.otMinutesApproved ?? 0) / 60) * 100) / 100,
          // Two independent sources can each have OT awaiting a decision for
          // this employee: biometric-flagged claims (DailyAttendance.
          // otApprovalStatus) and self-raised OTRequest rows. Both count
          // toward "how much OT of mine is still pending," so they're summed
          // rather than shown as two separate, easy-to-miss figures.
          pendingNow: otPendingNow + reqOtRequest,
        },
      },
      approvals,
      isManager: reportIds.length > 0,
      latestPayslip,
    });
  } catch (err) {
    console.error('[my-dashboard] error:', err);
    return NextResponse.json({ error: 'Failed to load dashboard' }, { status: 500 });
  }
}
