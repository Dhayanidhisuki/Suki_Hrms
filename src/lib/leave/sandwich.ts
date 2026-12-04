/**
 * Sandwich rule — the database side (see sandwichRules.ts for the rule itself).
 *
 *   - loadSandwichRule: the company's rule (Masters > Leave Masters), defaults
 *     when none is saved or the table is not there yet;
 *   - sideTypeOf: a leave type as the rule sees it on a date;
 *   - applyNeighbourSandwich: "across separate requests" — when a leave is
 *     approved, the off days between it and another approved leave of the same
 *     employee are counted per the rule, attached to whichever of the two leaves
 *     has the type they count as (numberOfDays and the balance move with them);
 *   - releaseNeighbourSandwiches: the reverse, after a leave is cancelled — any
 *     off day that no longer has a leave day on both sides goes back to its
 *     weekly off / holiday, and its leave gives the day back.
 *
 * Inside one leave request nothing changes here: computeLeaveDays counts those
 * off days as it always did (plus the company's holiday rule).
 */

import { prisma } from '@/lib/prisma';
import type { LeaveApplication } from '@prisma/client';
import { upsertDailyAttendanceWithHistory } from '@/lib/attendanceHistory';
import { refreshSummariesForCalendarMonth } from '@/lib/biometricConversion';
import { getAttendanceLockInRange } from '@/lib/attendanceFreeze';
import { buildWeeklyOffResolver, buildHolidayLookup } from '@/lib/weeklyOff';
import { creditCompOff, debitCompOff } from '@/lib/compOffTransactions';
import { policyActive } from '@/lib/leave/policy';
import { DEFAULT_SANDWICH_RULE, offDayMayCount, sandwichTypeFor, toSandwichRule, type SandwichRule, type SideType } from '@/lib/leave/sandwichRules';
import { buildRestoreContext, restoreLeaveDay, utcMidnight, ymd, LEAVE_TX_OPTS } from '@/lib/leave/leaveDays';

export async function loadSandwichRule(companyId: number): Promise<SandwichRule> {
  try {
    const row = await prisma.leaveSandwichConfig.findUnique({ where: { companyId } });
    return toSandwichRule(row);
  } catch {
    // Table not migrated on this database yet: the behaviour from before.
    return DEFAULT_SANDWICH_RULE;
  }
}

export interface SandwichTypeFields {
  id: number;
  isPaid: boolean;
  countSandwichedNonWorking: boolean;
  sandwichPaid: boolean;
  policyEffectiveFrom: Date | null;
}

export const SANDWICH_TYPE_SELECT = { id: true, isPaid: true, countSandwichedNonWorking: true, sandwichPaid: true, policyEffectiveFrom: true } as const;

/** The type's own tick, as it stands on `on`. */
export function sideTypeOf(lm: SandwichTypeFields, on: Date): SideType {
  return {
    leaveMasterId: lm.id,
    isPaid: lm.isPaid,
    countsSandwich: lm.isPaid ? lm.sandwichPaid && policyActive(lm, on) : lm.countSandwichedNonWorking,
  };
}

const DAY = 86_400_000;
const addDays = (d: Date, n: number) => new Date(d.getTime() + n * DAY);

interface LeaveDayRow {
  date: Date;
  leaveApplicationId: number | null;
  leaveDayKind: string | null;
  inTime: Date | null;
  outTime: Date | null;
}

/**
 * Applies the across-requests rule around one approved leave (or the parts of
 * one split leave: `applicationIds`, the first being the one approved now).
 * Off days already attached somewhere, worked, or in a locked month are left
 * alone. Does nothing unless the company's rule counts separate requests.
 */
export async function applyNeighbourSandwich(applicationIds: number[], companyId: number, userId: number | null): Promise<void> {
  if (applicationIds.length === 0) return;
  const rule = await loadSandwichRule(companyId);
  if (!rule.acrossRequests) return;

  const apps = await prisma.leaveApplication.findMany({
    where: { id: { in: applicationIds }, status: 'approved' },
    include: { leaveMaster: { select: { ...SANDWICH_TYPE_SELECT, code: true } } },
  });
  if (apps.length === 0) return;
  const employeeId = apps[0].employeeId;
  const own = new Set(apps.map((a) => a.id));
  const rows = await prisma.dailyAttendance.findMany({
    where: { leaveApplicationId: { in: [...own] }, leaveDayKind: { in: ['LEAVE', 'HALF', 'SANDWICH'] } },
    select: { date: true, leaveApplicationId: true, leaveDayKind: true },
    orderBy: { date: 'asc' },
  });
  if (rows.length === 0) return;

  const first = rows[0];
  const last = rows[rows.length - 1];
  const windowFrom = addDays(first.date, -15);
  const windowTo = addDays(last.date, 15);
  const [weeklyOff, holidays, around] = await Promise.all([
    buildWeeklyOffResolver(companyId, [employeeId]),
    buildHolidayLookup(companyId, windowFrom, windowTo),
    prisma.dailyAttendance.findMany({
      where: { employeeId, date: { gte: windowFrom, lte: windowTo } },
      select: { date: true, leaveApplicationId: true, leaveDayKind: true, inTime: true, outTime: true },
    }),
  ]);
  const byDate = new Map<string, LeaveDayRow>(around.map((r) => [ymd(r.date), r]));
  const offKind = (d: Date): 'WEEKLY_OFF' | 'HOLIDAY' | null =>
    weeklyOff.isWeeklyOff(employeeId, d) ? 'WEEKLY_OFF' : holidays.has(ymd(d)) ? 'HOLIDAY' : null;

  const appById = new Map(apps.map((a) => [a.id, a]));
  for (const side of ['before', 'after'] as const) {
    const edge = side === 'before' ? first : last;
    // A half day at the edge never sandwiches.
    if (edge.leaveDayKind !== 'LEAVE' || edge.leaveApplicationId == null) continue;
    const step = side === 'before' ? -1 : 1;
    const run: { date: Date; kind: 'WEEKLY_OFF' | 'HOLIDAY' }[] = [];
    let cursor = addDays(edge.date, step);
    let blocked = false;
    for (let i = 0; i < 14; i++) {
      const kind = offKind(cursor);
      if (!kind) break;
      const row = byDate.get(ymd(cursor));
      // Already part of some leave, or worked: not an untouched off day.
      if (row && (row.leaveApplicationId != null || row.inTime || row.outTime)) {
        blocked = true;
        break;
      }
      run.push({ date: cursor, kind });
      cursor = addDays(cursor, step);
    }
    if (blocked || run.length === 0) continue;
    const borderRow = byDate.get(ymd(cursor));
    if (!borderRow || borderRow.leaveDayKind !== 'LEAVE' || borderRow.leaveApplicationId == null || own.has(borderRow.leaveApplicationId)) continue;
    const other = await prisma.leaveApplication.findFirst({
      where: { id: borderRow.leaveApplicationId, employeeId, status: 'approved' },
      include: { leaveMaster: { select: { ...SANDWICH_TYPE_SELECT, code: true } } },
    });
    if (!other) continue;
    const mine = appById.get(edge.leaveApplicationId);
    if (!mine) continue;

    const beforeApp = side === 'before' ? other : mine;
    const afterApp = side === 'before' ? mine : other;
    const beforeDate = side === 'before' ? cursor : edge.date;
    const afterDate = side === 'before' ? edge.date : cursor;
    const counted = sandwichTypeFor(sideTypeOf(beforeApp.leaveMaster, beforeDate), sideTypeOf(afterApp.leaveMaster, afterDate), rule);
    if (!counted) continue;
    const dates = run.filter((d) => offDayMayCount(d.kind, rule)).map((d) => d.date).sort((a, b) => a.getTime() - b.getTime());
    if (dates.length === 0) continue;
    // ALWAYS_LOP with paid leave on both sides: the day goes on the leave before
    // it but as LOP — no paid balance, no day added to that leave's count.
    const target = counted.asLop ? beforeApp : counted.leaveMasterId === mine.leaveMasterId ? mine : other;
    await attachSandwichDays(
      target,
      dates,
      userId,
      `Off day between leave #${beforeApp.id} and #${afterApp.id} (sandwich rule${counted.asLop ? ', LOP' : ''})`,
      !!counted.asLop
    );
  }
}

type AppWithMaster = LeaveApplication & { leaveMaster: SandwichTypeFields & { code: string } };

/**
 * `asLop`: the days are LOP although `app` is a paid leave (ALWAYS_LOP, paid on
 * both sides). They are linked to it only so a cancel finds and frees them; its
 * numberOfDays, balance and comp-off ledger are not touched.
 */
async function attachSandwichDays(app: AppWithMaster, dates: Date[], userId: number | null, remark: string, asLop = false): Promise<void> {
  const from = dates[0];
  const to = dates[dates.length - 1];
  // Keep the leave inside one leave year — the balance year is its start date's.
  const year = app.fromDate.getUTCFullYear();
  if (from.getUTCFullYear() !== year || to.getUTCFullYear() !== year) return;
  const lock = await getAttendanceLockInRange(app.employeeId, from, to);
  if (lock) return;
  const n = asLop ? 0 : dates.length;
  const paidLedger = !asLop && app.leaveMaster.isPaid && app.leaveMaster.code !== 'COMPOFF';
  const touched = new Set<string>();
  await prisma.$transaction(async (tx) => {
    for (const date of dates) {
      await upsertDailyAttendanceWithHistory(
        tx,
        app.employeeId,
        date,
        {
          leaveApplicationId: app.id,
          leaveDayKind: 'SANDWICH',
          status: app.leaveMaster.isPaid && !asLop ? 'Leave' : 'LOP',
          inTime: null,
          outTime: null,
          workingMinutes: 0,
          lateMinutes: 0,
          earlyOutMinutes: 0,
          source: 'manual',
          remarks: remark.slice(0, 200),
        },
        { userId, changedBySource: 'manual' }
      );
      touched.add(`${date.getUTCFullYear()}-${date.getUTCMonth() + 1}`);
    }
    await tx.leaveApplication.update({
      where: { id: app.id },
      data: {
        numberOfDays: { increment: n },
        nonWorkingDaysCounted: { increment: n },
        fromDate: from < app.fromDate ? from : app.fromDate,
        toDate: to > app.toDate ? to : app.toDate,
      },
    });
    if (paidLedger) {
      await tx.leaveBalance.updateMany({
        where: { employeeId: app.employeeId, leaveMasterId: app.leaveMasterId, year },
        data: { availed: { increment: n }, closingBalance: { decrement: n } },
      });
    }
  }, LEAVE_TX_OPTS);
  if (n > 0 && app.leaveMaster.code === 'COMPOFF') {
    await debitCompOff(app.employeeId, n, from, 'LEAVE', app.id, `Comp-off leave #${app.id}: ${n} off day(s) counted (sandwich rule)`);
  }
  for (const key of touched) {
    const [y, m] = key.split('-').map(Number);
    await refreshSummariesForCalendarMonth(app.employeeId, y, m);
  }
}

/**
 * After leave days around [from, to] stopped being leave (a cancel, or a day
 * resolved as present): any off day counted as sandwich nearby that no longer has
 * a full leave day on both sides goes back to its weekly off / holiday, and its
 * leave gives the day back. Off days inside one request that still have leave on
 * both sides are left alone.
 */
export async function releaseNeighbourSandwiches(employeeId: number, companyId: number, from: Date, to: Date, userId: number | null): Promise<number> {
  // Candidates sit next to the changed days; the wider window holds the leave
  // days on their far side, so none is judged on missing data.
  const near = { from: addDays(utcMidnight(from), -10), to: addDays(utcMidnight(to), 10) };
  const windowFrom = addDays(near.from, -20);
  const windowTo = addDays(near.to, 20);
  const around = await prisma.dailyAttendance.findMany({
    where: { employeeId, date: { gte: windowFrom, lte: windowTo } },
    orderBy: { date: 'asc' },
  });
  const sandwiched = around.filter(
    (r) => r.leaveDayKind === 'SANDWICH' && r.leaveApplicationId != null && r.date >= near.from && r.date <= near.to
  );
  if (sandwiched.length === 0) return 0;
  const byDate = new Map(around.map((r) => [ymd(r.date), r]));
  const approvedIds = new Set(
    (
      await prisma.leaveApplication.findMany({
        where: { id: { in: [...new Set(around.map((r) => r.leaveApplicationId).filter((x): x is number => x != null))] }, status: 'approved' },
        select: { id: true },
      })
    ).map((a) => a.id)
  );
  const isLeaveDay = (d: Date) => {
    const r = byDate.get(ymd(d));
    return !!r && r.leaveDayKind === 'LEAVE' && r.leaveApplicationId != null && approvedIds.has(r.leaveApplicationId);
  };
  const isSandwich = (d: Date) => byDate.get(ymd(d))?.leaveDayKind === 'SANDWICH';
  const nearest = (d: Date, step: number) => {
    let c = addDays(d, step);
    for (let i = 0; i < 16 && isSandwich(c); i++) c = addDays(c, step);
    return c;
  };

  const stale = sandwiched.filter((r) => !(isLeaveDay(nearest(r.date, -1)) && isLeaveDay(nearest(r.date, 1))));
  if (stale.length === 0) return 0;
  const lock = await getAttendanceLockInRange(employeeId, stale[0].date, stale[stale.length - 1].date);
  if (lock) return 0;

  const ctx = await buildRestoreContext(companyId, employeeId, windowFrom, windowTo, userId);
  const staleApps = await prisma.leaveApplication.findMany({
    where: { id: { in: [...new Set(stale.map((r) => r.leaveApplicationId!))] } },
    select: { id: true, leaveMaster: { select: { isPaid: true } } },
  });
  const paidApp = new Set(staleApps.filter((a) => a.leaveMaster.isPaid).map((a) => a.id));
  // Days that were counted on their leave (its numberOfDays / balance / comp-off).
  // A LOP day on a PAID leave (ALWAYS_LOP, paid on both sides) never was.
  const perApp = new Map<number, number>();
  const touched = new Set<string>();
  await prisma.$transaction(async (tx) => {
    for (const row of stale) {
      const appId = row.leaveApplicationId!;
      const counted = !(row.status === 'LOP' && paidApp.has(appId));
      await restoreLeaveDay(tx, row, ctx);
      perApp.set(appId, (perApp.get(appId) ?? 0) + (counted ? 1 : 0));
      touched.add(`${row.date.getUTCFullYear()}-${row.date.getUTCMonth() + 1}`);
    }
    for (const [appId, n] of perApp) {
      const app = await tx.leaveApplication.findUnique({ where: { id: appId }, include: { leaveMaster: { select: { isPaid: true, code: true } } } });
      if (!app || app.status !== 'approved') continue;
      // The leave's dates shrink back to the days still on it.
      const left = await tx.dailyAttendance.findMany({ where: { leaveApplicationId: appId }, orderBy: { date: 'asc' }, select: { date: true } });
      await tx.leaveApplication.update({
        where: { id: appId },
        data: {
          numberOfDays: { decrement: n },
          nonWorkingDaysCounted: { decrement: n },
          ...(left.length ? { fromDate: left[0].date, toDate: left[left.length - 1].date } : {}),
          // A leave made only of off days (an approver's split put the LOP off
          // day on its own leave) has nothing left once they are freed.
          ...(left.length === 0 ? { status: 'cancelled', cancelledAt: new Date(), cancelledByUserId: userId } : {}),
        },
      });
      if (n > 0 && app.leaveMaster.isPaid && app.leaveMaster.code !== 'COMPOFF') {
        await tx.leaveBalance.updateMany({
          where: { employeeId, leaveMasterId: app.leaveMasterId, year: app.fromDate.getUTCFullYear() },
          data: { availed: { decrement: n }, closingBalance: { increment: n } },
        });
      }
    }
  }, LEAVE_TX_OPTS);
  for (const [appId, n] of perApp) {
    const app = await prisma.leaveApplication.findUnique({ where: { id: appId }, include: { leaveMaster: { select: { code: true } } } });
    if (n > 0 && app?.leaveMaster.code === 'COMPOFF') {
      await creditCompOff(employeeId, n, app.fromDate, 'LEAVE_CANCELLED', app.id, `Comp-off leave #${app.id}: ${n} off day(s) no longer counted`);
    }
  }
  for (const key of touched) {
    const [y, m] = key.split('-').map(Number);
    await refreshSummariesForCalendarMonth(employeeId, y, m);
  }
  return stale.length;
}
