/**
 * POST /api/workforce/attendance/monthly/finalize
 * Body: { year, month, employeeId? }
 *
 * Computes MonthlyAttendanceSummary from that month's DailyAttendance rows
 * (present/absent/leave/LOP day counts, OT/late/early-out minute totals) and
 * upserts it with status FINALIZED — the "Time Office Final" step, done for
 * one employee if employeeId is given, otherwise every active employee in
 * the company for that month.
 *
 * Auto-generates DailyAttendance rows for missing days:
 * - Sundays → WeeklyOff
 * - Declared holidays → Holiday
 * - All other missing days → LOP
 *
 * Also reclassifies existing Absent / MissingPunch days with no in/out
 * punches to LOP, and uses refreshMonthlySummary to roll up the counts
 * including the approved-leave type breakdown (CL, SL, EL, etc.).
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { checkDesk } from '@/lib/monthClose/server';
import { checkMonthNotFrozen, getPayrollMonthLock, LOCKED_SUMMARY_STATUSES } from '@/lib/attendanceFreeze';
import { upsertDailyAttendanceWithHistory } from '@/lib/attendanceHistory';
import { refreshMonthlySummary } from '@/lib/biometricConversion';
import { classifyBlankDays, fillBlankDays } from '@/lib/blankDays';
import { salaryCycle } from '@/lib/salaryCycle';
import { cycleRuleForCompany } from '@/lib/salaryCycleDb';

/** Runs fn over items with at most `limit` in flight — the database is remote, so one-at-a-time writes made a month take ~15 minutes. */
async function forEachLimited<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const item = items[next++];
        await fn(item);
      }
    })
  );
}

const FINALIZE_CONCURRENCY = 8;

export async function POST(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'workforce.attendance.edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const deskErr = await checkDesk(request, scope.companyId, 'finalize');
  if (deskErr) return deskErr;

  const body = await request.json().catch(() => null);
  const year = Number(body?.year);
  const month = Number(body?.month);
  const employeeIdFilter = body?.employeeId ? Number(body.employeeId) : undefined;

  if (!year || !month || month < 1 || month > 12) {
    return NextResponse.json({ error: 'year and month (1-12) are required' }, { status: 400 });
  }

  // Guard: do not re-finalize a locked month. Locked = FROZEN or
  // READY_FOR_PAYROLL (re-finalizing the latter used to silently downgrade
  // the hand-off state back to FINALIZED) or payroll already processed.
  if (employeeIdFilter) {
    const freezeErr = await checkMonthNotFrozen(employeeIdFilter, salaryCycle(year, month, await cycleRuleForCompany(scope.companyId)).start);
    if (freezeErr) return freezeErr;
  }
  // Whole month: employees whose month is still locked (frozen, handed to
  // payroll, or approved / processed in payroll) are left as they are and
  // the rest are finalized — after a partial reopen (2026-11-19) only the
  // reopened employees are open, and refusing the whole month would leave
  // them stuck.
  const skip = new Set<number>();
  if (!employeeIdFilter) {
    const payrollLock = await getPayrollMonthLock(scope.companyId, year, month);
    if (payrollLock?.all) {
      return NextResponse.json(
        { error: `Payroll for ${year}-${String(month).padStart(2, '0')} is ${payrollLock.runStatus.toLowerCase()} — attendance can no longer be re-finalized.` },
        { status: 409 }
      );
    }
    for (const id of payrollLock?.lines.keys() ?? []) skip.add(id);
    const lockedSummaries = await prisma.monthlyAttendanceSummary.findMany({
      where: {
        year, month, status: { in: [...LOCKED_SUMMARY_STATUSES] },
        employee: { companyId: scope.companyId, deletedAt: null },
      },
      select: { employeeId: true },
    });
    for (const s of lockedSummaries) skip.add(s.employeeId);
  }

  // The salary month's dates — Masters > Payroll Workflow Config (salaryCycle.ts).
  const cycle = salaryCycle(year, month, await cycleRuleForCompany(scope.companyId));
  const monthStart = cycle.start;
  const monthEnd = cycle.endExclusive;
  const firstIso = cycle.start.toISOString().slice(0, 10);
  const lastIso = cycle.end.toISOString().slice(0, 10);

  // Attendance cut-off (2026-11-19): management can finalise the month up to
  // a date (e.g. today, to process salary before month end). Only days up to
  // it are filled in and counted; later days get no row here, so they are neither
  // LOP nor absent (Freeze fills those that are over by then) — payable, as payroll counts days in month − absent − LOP.
  // Default: today (IST) for the running month, the last day otherwise.
  const istTodayIso = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
  const upToRaw = typeof body?.upTo === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.upTo) ? body.upTo : null;
  if (body?.upTo != null && (!upToRaw || upToRaw < firstIso || upToRaw > lastIso)) {
    return NextResponse.json({ error: `"Attendance up to" must be a date from ${firstIso} to ${lastIso}` }, { status: 400 });
  }
  if (firstIso > istTodayIso) {
    return NextResponse.json({ error: 'A month can only be finalised once it has started' }, { status: 400 });
  }
  const defaultUpTo = istTodayIso < lastIso ? istTodayIso : lastIso;
  const upToIso = upToRaw ?? defaultUpTo;
  if (upToIso > istTodayIso) {
    return NextResponse.json({ error: `Attendance can be finalised up to today at most (${istTodayIso})` }, { status: 400 });
  }
  const cutoff = new Date(`${upToIso}T00:00:00.000Z`);

  const employees = await prisma.employee.findMany({
    where: {
      companyId: scope.companyId,
      deletedAt: null,
      isActive: true,
      ...(employeeIdFilter ? { id: employeeIdFilter } : skip.size ? { id: { notIn: [...skip] } } : {}),
    },
    select: {
      id: true,
      jobInfos: { where: { effectiveTo: null }, take: 1, select: { joinDate: true } },
      exitInterview: { select: { exitDate: true } },
      dailyAttendances: { where: { date: { gte: monthStart, lt: monthEnd } } },
    },
  });

  if (employeeIdFilter && employees.length === 0) {
    return NextResponse.json({ error: 'Employee not found' }, { status: 404 });
  }
  if (!employeeIdFilter && employees.length === 0 && skip.size > 0) {
    return NextResponse.json(
      { error: `All ${skip.size} employee(s) are frozen, handed to payroll or approved in payroll for ${year}-${month}. Reopen first to re-finalize.` },
      { status: 409 }
    );
  }

  const userId = Number(request.headers.get('x-user-id'));
  const now = new Date();

  // Phase 0 — take back the rows an earlier finalise filled in after the
  // cut-off (no punches, no leave, written by the system: LOP / weekly off /
  // holiday). Before the cut-off existed, finalising mid-month marked every
  // remaining day of the month LOP. Each removed row is kept in history.
  let removedAfterCutoff = 0;
  await forEachLimited(employees, FINALIZE_CONCURRENCY, async (emp) => {
    const stale = emp.dailyAttendances.filter(
      (d) => d.date > cutoff && d.source === 'SYSTEM_AUTO' && !d.inTime && !d.outTime && d.leaveApplicationId == null
        && ['LOP', 'WeeklyOff', 'Holiday'].includes(d.status),
    );
    if (!stale.length) return;
    await prisma.$transaction([
      prisma.dailyAttendanceHistory.createMany({
        data: stale.map((d) => ({
          employeeId: emp.id,
          date: d.date,
          status: d.status,
          workingMinutes: d.workingMinutes,
          lateMinutes: d.lateMinutes,
          earlyOutMinutes: d.earlyOutMinutes,
          otMinutesCalculated: d.otMinutesCalculated,
          source: d.source,
          remarks: `Removed by finalise up to ${upToIso}`,
          changedByUserId: userId || null,
          changedBySource: 'system_finalize',
        })),
      }),
      prisma.dailyAttendance.deleteMany({ where: { id: { in: stale.map((d) => d.id) } } }),
    ]);
    removedAfterCutoff += stale.length;
    emp.dailyAttendances = emp.dailyAttendances.filter((d) => !stale.includes(d));
  });

  // Phase 1 — reclassify any existing no-punch days to LOP.
  // A day with status 'Absent' or 'MissingPunch' and no inTime/outTime
  // is treated as Loss-of-Pay per the BRD: no check-in/check-out = LOP.
  // Only up to the cut-off.
  await forEachLimited(employees, FINALIZE_CONCURRENCY, async (emp) => {
    for (const d of emp.dailyAttendances) {
      if (d.date > cutoff) continue;
      const noPunch = !d.inTime && !d.outTime;
      const lopStatus = d.status === 'Absent' || d.status === 'MissingPunch';
      if (lopStatus && noPunch) {
        await upsertDailyAttendanceWithHistory(
          prisma,
          emp.id,
          d.date,
          { status: 'LOP', source: 'SYSTEM_AUTO' },
          { userId: userId || null, changedBySource: 'system_finalize' }
        );
      }
    }
  });

  // Phase 2 — auto-generate attendance rows for missing days via the history
  // helper so every insert has a proper audit trail. Days before joining or
  // after exit are skipped (employedDays.ts): no row, and not paid. Declared
  // Holidays and the Yearly Leave Calendar both count.
  const blank = await classifyBlankDays(
    scope.companyId,
    cycle,
    employees.map((e) => ({ id: e.id, joinDate: e.jobInfos[0]?.joinDate, exitDate: e.exitInterview?.exitDate, rows: e.dailyAttendances })),
    () => upToIso,
  );
  await forEachLimited([...blank], FINALIZE_CONCURRENCY, async ([employeeId, days]) => {
    await fillBlankDays(employeeId, days, userId || null, 'system_finalize');
  });

  // Phase 3 — rollup the counts and set the finalized metadata.
  // refreshMonthlySummary computes the full summary including the approved
  // leave-type breakdown (CL, SL, EL, etc.).
  const results: Awaited<ReturnType<typeof prisma.monthlyAttendanceSummary.update>>[] = [];
  await forEachLimited(employees, FINALIZE_CONCURRENCY, async (e) => {
    await refreshMonthlySummary(e.id, year, month);
    results.push(
      await prisma.monthlyAttendanceSummary.update({
        where: { employeeId_year_month: { employeeId: e.id, year, month } },
        data: { status: 'FINALIZED', finalizedAt: now, finalizedByUserId: userId },
      })
    );
  });

  const upToLabel = new Date(`${upToIso}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  return NextResponse.json({
    message: [
      `Finalized ${results.length} employee(s) up to ${upToLabel}`,
      removedAfterCutoff ? `${removedAfterCutoff} auto-filled day(s) after ${upToLabel} cleared` : null,
      skip.size ? `${skip.size} already locked (frozen, pushed or in payroll) left as they are` : null,
    ].filter(Boolean).join('; '),
    upTo: upToIso,
    data: results,
  });
}
