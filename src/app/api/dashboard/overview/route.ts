/**
 * GET /api/dashboard/overview
 *
 * Single aggregation behind the org-wide HR dashboard on `/`. One round trip
 * instead of the eight the page would otherwise make — every panel on that
 * page reads one slice of this payload.
 *
 * Every section is company-scoped through getCompanyId(). The attendance /
 * leave / comp-off tables carry no companyId of their own, so they scope
 * through `employee: { companyId }` (LeaveApplication's own companyId is
 * nullable on legacy rows, so the relation filter is the reliable one).
 *
 * Sections with no rows return empty arrays / zeros rather than placeholder
 * figures — the dashboard renders an explicit empty state for those.
 *
 * Optional ?unitId=&departmentId=&shiftId=&employeeId= narrow every
 * employee-based section to the matching employees (lib/dashboardOrgFilter);
 * without them the response is unchanged.
 *
 * Optional ?from=&to= (YYYY-MM-DD) is the dashboard's date range: the day
 * snapshots (today's attendance, punches, on leave, unmarked) are taken on
 * its end date, the leave / exit / payroll windows cover the whole range,
 * and `attendanceRange` / `leaveRange` total it. Without them the windows
 * are the fixed trailing ones as before.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { loadLateAfterGrace } from '@/lib/lateGrace';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { attendanceOverview } from '@/lib/attendanceOverview';
import { employeeOrgWhere, hasOrgFilter, parseOrgFilter } from '@/lib/dashboardOrgFilter';

// DailyAttendance.status is a free string (see schema); these are the values
// upsertDailyAttendanceWithHistory writes. Anything else falls into "other".
const PRESENT_STATUSES = ['Present', 'HalfDay', 'OnDuty'];
const LEAVE_STATUSES = ['Leave', 'Permission'];
const ABSENT_STATUSES = ['Absent', 'LOP'];

const PENDING_LEAVE_STATUSES = ['pending_manager', 'pending_hr'];
/** Not attendance opportunities — excluded from the "present %" denominator. */
const OFF_STATUSES = ['WeeklyOff', 'Holiday'];
/**
 * Employee.status values that mean the person has left, even if `isActive`
 * was never flipped (see schema: active | on-leave | terminated | resigned).
 */
const EXITED_EMPLOYEE_STATUSES = ['terminated', 'resigned'];

/** Payroll line statuses that mean "paid": OK, plus PROCESSED (Auto Payroll) and PAID — as in the payroll reports. */
const PAYABLE_LINE = ['OK', 'PROCESSED', 'PAID'];

function startOfDay(d: Date) {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

function addDays(d: Date, n: number) {
  const out = new Date(d);
  out.setUTCDate(out.getUTCDate() + n);
  return out;
}

/** Month key "YYYY-MM" — the bucket key for every month-series below. */
function monthKey(d: Date) {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** Every calendar month from `start` to `end`, oldest first (capped at 36). */
function monthsBetween(start: Date, end: Date) {
  const out: Array<{ key: string; label: string; year: number; month: number }> = [];
  let d = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1));
  while (d <= end && out.length < 36) {
    out.push({
      key: monthKey(d),
      label: d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' }),
      year: d.getUTCFullYear(),
      month: d.getUTCMonth() + 1,
    });
    d = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
  }
  return out;
}

/** ?from=&to= → a validated UTC-day range ending no later than today, or null. */
function parseRange(from: string | null, to: string | null, today: Date) {
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  if (!from || !to || !iso.test(from) || !iso.test(to)) return null;
  let start = startOfDay(new Date(`${from}T00:00:00Z`));
  let end = startOfDay(new Date(`${to}T00:00:00Z`));
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;
  if (start > end) [start, end] = [end, start];
  if (end > today) end = today;
  if (start > end) start = end;
  return { start, end };
}

/** The last `count` months ending with the month containing `end`, oldest first. */
function monthSpan(end: Date, count: number) {
  const out: Array<{ key: string; label: string; year: number; month: number }> = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - i, 1));
    out.push({
      key: monthKey(d),
      label: d.toLocaleString('en-US', { month: 'short', timeZone: 'UTC' }),
      year: d.getUTCFullYear(),
      month: d.getUTCMonth() + 1,
    });
  }
  return out;
}


export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'employee.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { companyId } = scope;
  const sp = new URL(request.url).searchParams;
  const org = parseOrgFilter(sp);
  const orgWhere = employeeOrgWhere(org);
  /** PayrollLine fragment for the same filter (lines key on employeeId). */
  const lineOrg = hasOrgFilter(org) ? { employee: orgWhere } : {};

  // "Today" is the Indian calendar day (IST = UTC+5:30), not the UTC day — otherwise it is a day behind from midnight to 05:30.
  const realToday = startOfDay(new Date(Date.now() + 330 * 60_000));
  const range = parseRange(sp.get('from'), sp.get('to'), realToday);
  // With a range, its end date is the day every "today" snapshot is taken on.
  const today = range ? range.end : realToday;
  const weeksBack = 12;
  // 12 whole weeks ending today, aligned to today's weekday.
  const trendStart = addDays(today, -7 * weeksBack + 1);
  const months6 = range ? monthsBetween(range.start, range.end) : monthSpan(today, 6);
  const months12 = range ? monthsBetween(range.start, range.end) : monthSpan(today, 12);
  const leaveStart = range ? range.start : new Date(Date.UTC(months6[0].year, months6[0].month - 1, 1));
  // The attendance scan has to cover whichever window reaches back further:
  // 12 whole weeks for the weekly view, 6 calendar months for the monthly one.
  const attendanceScanStart = trendStart < leaveStart ? trendStart : leaveStart;
  const exitStart = range ? range.start : new Date(Date.UTC(months12[0].year, months12[0].month - 1, 1));
  // Exclusive upper bound for "up to and including today" — future-dated
  // exits (notice still running) are not exits yet.
  const tomorrow = addDays(today, 1);

  const employeeScope = { employee: { companyId, deletedAt: null, ...orgWhere } };
  // One definition of "active employee" for headcount, today's attendance and
  // the attrition closing balance: not deleted, active flag on, and not
  // carrying a leaver status.
  const activeEmployeeWhere = {
    companyId,
    deletedAt: null,
    isActive: true,
    status: { notIn: EXITED_EMPLOYEE_STATUSES },
    ...orgWhere,
    // A past end date is "as on that day": leave out people who joined after it.
    ...(range && range.end < realToday ? { AND: [{ jobInfos: { some: { joinDate: { lte: range.end } } } }] } : {}),
  };
  const activeEmployeeScope = { employee: activeEmployeeWhere };

  const [
    activeEmployees,
    todayRows,
    lateToday,
    unmarkedToday,
    pendingLeave,
    pendingOt,
    pendingCompOff,
    trendRows,
    leaveRows,
    exitRows,
    joins12m,
    runs,
    punchedInToday,
    leaveTodayRows,
  ] = await Promise.all([
    // Headcount + department split. Same filter and "Unassigned" bucket as
    // /api/reports/headcount so the two never disagree.
    prisma.employee.findMany({
      where: activeEmployeeWhere,
      select: {
        id: true,
        employeeCode: true,
        oldEmployeeCode: true,
        firstName: true,
        lastName: true,
        jobInfos: {
          where: { effectiveTo: null },
          take: 1,
          select: { joinDate: true, department: { select: { name: true } }, designation: { select: { name: true } }, unit: { select: { name: true } } },
        },
      },
    }),
    // Today's rows of active employees only — a leaver's stray row must not
    // count as "marked" against a headcount that no longer includes them.
    prisma.dailyAttendance.groupBy({
      by: ['status'],
      where: { date: today, ...activeEmployeeScope },
      _count: { _all: true },
    }),
    // Late is a property of a present day, not a status of its own — the
    // gauge needs it as a separate slice, so it is counted separately and
    // subtracted from Present on the way out.
    // Late = still late after the shift grace (rows over 0 raw, filtered below).
    prisma.dailyAttendance.findMany({
      where: {
        date: today,
        lateMinutes: { gt: 0 },
        status: { in: PRESENT_STATUSES },
        ...activeEmployeeScope,
      },
      select: { employeeId: true, date: true, lateMinutes: true, shiftMasterId: true },
    }),
    // Active employees with no DailyAttendance row for today at all.
    prisma.employee.count({
      where: { ...activeEmployeeWhere, dailyAttendances: { none: { date: today } } },
    }),
    prisma.leaveApplication.count({
      where: { status: { in: PENDING_LEAVE_STATUSES }, ...employeeScope },
    }),
    prisma.dailyAttendance.count({
      where: { otApprovalStatus: { in: PENDING_LEAVE_STATUSES }, ...employeeScope },
    }),
    prisma.compOffRequest.count({
      where: { status: 'pending', ...employeeScope },
    }),
    prisma.dailyAttendance.groupBy({
      by: ['date', 'status'],
      where: { date: { gte: attendanceScanStart, lte: today }, ...employeeScope },
      _count: { _all: true },
    }),
    prisma.leaveApplication.findMany({
      where: { fromDate: { gte: leaveStart, ...(range ? { lte: range.end } : {}) }, ...employeeScope },
      select: { fromDate: true, status: true },
    }),
    prisma.exitInterview.findMany({
      where: { exitDate: { gte: exitStart, lt: tomorrow }, ...employeeScope },
      select: {
        exitDate: true,
        // For the Attrition KPI's drill-down dialog.
        employee: {
          select: {
            id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true,
            jobInfos: { where: { effectiveTo: null }, take: 1, select: { department: { select: { name: true } } } },
          },
        },
      },
    }),
    // Joiners in the same window: first (earliest) JobInfo.joinDate falls in
    // it. Feeds the opening balance for the average-headcount denominator.
    prisma.employee.count({
      where: {
        companyId,
        deletedAt: null,
        ...orgWhere,
        AND: [
          { jobInfos: { some: { joinDate: { gte: exitStart, lt: tomorrow } } } },
          { jobInfos: { none: { joinDate: { lt: exitStart } } } },
        ],
      },
    }),
    prisma.payrollRun.findMany({
      where: {
        companyId,
        ...(range ? { OR: months6.map((m) => ({ year: m.year, month: m.month })) } : {}),
      },
      orderBy: [{ year: 'desc' }, { month: 'desc' }],
      take: range ? 36 : 6,
      select: { id: true, year: true, month: true, status: true },
    }),
    // Active employees with an in-punch today — the same "Punched in"
    // definition as Workforce › Daily Attendance (a row with inTime).
    prisma.dailyAttendance.count({
      where: { date: today, inTime: { not: null }, ...activeEmployeeScope },
    }),
    // Approved leave covering today, whether or not attendance is marked yet.
    prisma.leaveApplication.findMany({
      where: { status: 'approved', fromDate: { lte: today }, toDate: { gte: today }, ...activeEmployeeScope },
      select: {
        fromDate: true, toDate: true, isHalfDay: true,
        leaveMaster: { select: { name: true } },
        employee: {
          select: {
            id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true,
            jobInfos: { where: { effectiveTo: null }, take: 1, select: { department: { select: { name: true } } } },
          },
        },
      },
      orderBy: { fromDate: 'asc' },
    }),
  ]);

  // ---- Range totals (only with ?from=&to=) ----------------------------------
  const [rangeAttendance, rangeLeave, rangePunchDays, rangeLeaveRows, rangePunchRows, rangeAbsentRows] = range
    ? await Promise.all([
        prisma.dailyAttendance.groupBy({
          by: ['employeeId', 'status'],
          where: { date: { gte: range.start, lte: range.end }, ...employeeScope },
          _count: { _all: true },
        }),
        prisma.leaveApplication.findMany({
          where: { fromDate: { lte: range.end }, toDate: { gte: range.start }, ...employeeScope },
          select: { status: true, numberOfDays: true, leaveMaster: { select: { name: true } } },
        }),
        // In-punches per day — the range form of the Total Punched In KPI.
        prisma.dailyAttendance.groupBy({
          by: ['date'],
          where: { date: { gte: range.start, lte: range.end }, inTime: { not: null }, ...employeeScope },
          _count: { _all: true },
          orderBy: { date: 'asc' },
        }),
        // Approved leave overlapping the range — the range form of On Leave.
        prisma.leaveApplication.findMany({
          where: { status: 'approved', fromDate: { lte: range.end }, toDate: { gte: range.start }, ...employeeScope },
          select: {
            fromDate: true, toDate: true, isHalfDay: true, numberOfDays: true,
            leaveMaster: { select: { name: true } },
            employee: {
              select: {
                id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true,
                jobInfos: { where: { effectiveTo: null }, take: 1, select: { department: { select: { name: true } } } },
              },
            },
          },
          orderBy: { fromDate: 'asc' },
        }),
        // Who punched in on each day — only for ranges under 62 days, to keep the payload small.
        (range.end.getTime() - range.start.getTime()) / 86_400_000 < 62
          ? prisma.dailyAttendance.findMany({
              where: { date: { gte: range.start, lte: range.end }, inTime: { not: null }, ...employeeScope },
              select: {
                date: true, inTime: true, outTime: true,
                employee: {
                  select: {
                    id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true,
                    jobInfos: { where: { effectiveTo: null }, take: 1, select: { department: { select: { name: true } } } },
                  },
                },
              },
              orderBy: [{ date: 'asc' }],
            })
          : Promise.resolve([]),
        // Every employee-day in the range (ranges of ≤35 days): feeds the Attendance gauge's per-status
        // dialogs and the Absent / On Leave card.
        (range.end.getTime() - range.start.getTime()) / 86_400_000 < 35
          ? prisma.dailyAttendance.findMany({
              where: { date: { gte: range.start, lte: range.end }, ...employeeScope },
              select: {
                employeeId: true, date: true, status: true, lateMinutes: true, shiftMasterId: true, inTime: true, outTime: true,
                employee: {
                  select: {
                    id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true,
                    jobInfos: { where: { effectiveTo: null }, take: 1, select: { department: { select: { name: true } } } },
                  },
                },
              },
              orderBy: [{ date: 'asc' }],
            })
          : Promise.resolve([]),
      ])
    : [[], [], [], [], [], []];
  // Late-in after the shift grace and approved permission (same order as LOM): today's late count and the range rows use it.
  const lateShown = await loadLateAfterGrace(companyId, [...lateToday, ...rangeAbsentRows]);
  const lateTodayCount = lateToday.filter((r) => lateShown(r) > 0).length;
  const rangeDeptOf = new Map<number, string>();
  if (range && rangeAttendance.length) {
    const ids = [...new Set(rangeAttendance.map((r) => r.employeeId))];
    const emps = await prisma.employee.findMany({
      where: { id: { in: ids } },
      select: { id: true, jobInfos: { where: { effectiveTo: null }, take: 1, select: { department: { select: { name: true } } } } },
    });
    for (const e of emps) rangeDeptOf.set(e.id, e.jobInfos[0]?.department?.name ?? 'Unassigned');
  }

  // ---- Headcount -----------------------------------------------------------
  const byDeptMap = new Map<string, number>();
  for (const e of activeEmployees) {
    const dept = e.jobInfos[0]?.department?.name ?? 'Unassigned';
    byDeptMap.set(dept, (byDeptMap.get(dept) ?? 0) + 1);
  }
  const byDepartment = Array.from(byDeptMap.entries())
    .map(([department, count]) => ({ department, count }))
    .sort((a, b) => b.count - a.count);
  const totalHeadcount = activeEmployees.length;

  // ---- Today's attendance --------------------------------------------------
  let present = 0;
  let onLeave = 0;
  let absent = 0;
  let offToday = 0;
  let markedToday = 0;
  for (const row of todayRows) {
    const n = row._count._all;
    markedToday += n;
    if (PRESENT_STATUSES.includes(row.status)) present += n;
    else if (LEAVE_STATUSES.includes(row.status)) onLeave += n;
    else if (ABSENT_STATUSES.includes(row.status)) absent += n;
    else if (OFF_STATUSES.includes(row.status)) offToday += n;
  }
  // Weekly-offs and holidays aren't attendance opportunities (same rule as
  // the trend below), so the rate is present ÷ the rest of the marked rows.
  const countedToday = markedToday - offToday;
  // Everything outside present/leave/absent — WeeklyOff, Holiday,
  // MissingPunch and any other status — so the gauge slices sum to `marked`.
  const otherToday = Math.max(0, markedToday - present - onLeave - absent);

  // ---- Attendance % trend, bucketed into 12 weeks --------------------------
  const weekBuckets = Array.from({ length: weeksBack }, (_, i) => ({
    label: `W${i + 1}`,
    start: addDays(trendStart, i * 7),
    present: 0,
    absent: 0,
    counted: 0,
  }));
  for (const row of trendRows) {
    const offset = Math.floor(
      (startOfDay(row.date).getTime() - trendStart.getTime()) / (7 * 86400000)
    );
    const bucket = weekBuckets[offset];
    if (!bucket) continue;
    // Weekly-offs and holidays aren't attendance opportunities — excluding
    // them is what keeps the rate from sagging every weekend.
    if (row.status === 'WeeklyOff' || row.status === 'Holiday') continue;
    bucket.counted += row._count._all;
    if (PRESENT_STATUSES.includes(row.status)) bucket.present += row._count._all;
    else if (ABSENT_STATUSES.includes(row.status)) bucket.absent += row._count._all;
  }
  const attendanceTrend = weekBuckets
    .filter((b) => b.counted > 0)
    .map((b) => ({
      label: b.start.toISOString().slice(5, 10).replace('-', '/'),
      rate: Number(((b.present / b.counted) * 100).toFixed(1)),
      present: b.present,
      absent: b.absent,
      counted: b.counted,
    }));

  // Same buckets over calendar months, for the overview chart's Month toggle.
  const monthBuckets = new Map(
    months6.map((m) => [m.key, { label: m.label, present: 0, absent: 0, counted: 0 }])
  );
  for (const row of trendRows) {
    const bucket = monthBuckets.get(monthKey(row.date));
    if (!bucket) continue;
    if (row.status === 'WeeklyOff' || row.status === 'Holiday') continue;
    bucket.counted += row._count._all;
    if (PRESENT_STATUSES.includes(row.status)) bucket.present += row._count._all;
    else if (ABSENT_STATUSES.includes(row.status)) bucket.absent += row._count._all;
  }
  // A short range (≤35 days) also gets per-day buckets so the chart can show each day.
  const rangeDays = range ? Math.round((range.end.getTime() - range.start.getTime()) / 86_400_000) + 1 : 0;
  const overview = await attendanceOverview(companyId, today, 'department', org, range && rangeDays <= 35 ? range.start : undefined);

  const attendanceTrendMonthly = Array.from(monthBuckets.values())
    .filter((b) => b.counted > 0)
    .map((b) => ({
      label: b.label,
      rate: Number(((b.present / b.counted) * 100).toFixed(1)),
      present: b.present,
      absent: b.absent,
      counted: b.counted,
    }));

  // ---- Leave applications by status, last 6 months -------------------------
  const leaveByMonth = new Map(
    months6.map((m) => [m.key, { label: m.label, approved: 0, pending: 0, rejected: 0 }])
  );
  for (const row of leaveRows) {
    const bucket = leaveByMonth.get(monthKey(row.fromDate));
    if (!bucket) continue;
    if (row.status === 'approved') bucket.approved += 1;
    else if (row.status === 'rejected') bucket.rejected += 1;
    else if (PENDING_LEAVE_STATUSES.includes(row.status)) bucket.pending += 1;
    // cancelled is deliberately not charted — it isn't an approval outcome.
  }
  const leaveByStatus = Array.from(leaveByMonth.values());
  const hasLeaveData = leaveByStatus.some((m) => m.approved + m.pending + m.rejected > 0);

  // ---- Payroll: cost trend, statutory, run pipeline ------------------------
  const runIds = runs.map((r) => r.id);
  const costRows = runIds.length
    ? await prisma.payrollLine.groupBy({
        by: ['payrollRunId'],
        where: { payrollRunId: { in: runIds }, ...lineOrg },
        _sum: { grossEarnings: true, otherEarningsTotal: true, netSalary: true, otAmount: true },
      })
    : [];

  const costByRun = new Map(costRows.map((r) => [r.payrollRunId, r._sum]));

  // The newest run is often an empty DRAFT that was opened for the month
  // ahead — reading statutory and "this month's cost" off it would report
  // zero while the last calculated run holds the real figures. The pipeline
  // panel still tracks runs[0], because an empty draft IS the current state
  // of payroll; only the money panels fall back to the last run with lines.
  const settledRun =
    runs.find((r) => Number(costByRun.get(r.id)?.grossEarnings ?? 0) > 0) ?? null;

  const [settledStatutory, latestLineStatus, holdLineRows] = await Promise.all([
    settledRun
      ? prisma.payrollLine.aggregate({
          where: { payrollRunId: settledRun.id, ...lineOrg },
          _sum: {
            pfEmployee: true, pfEmployer: true, epsEmployer: true,
            esiEmployee: true, esiEmployer: true,
            professionalTax: true, tds: true,
          },
        })
      : null,
    runs.length
      ? prisma.payrollLine.groupBy({
          by: ['status'],
          where: { payrollRunId: runs[0].id, ...lineOrg },
          _count: { _all: true },
        })
      : [],
    runs.length
      ? prisma.payrollLine.findMany({
          where: { payrollRunId: runs[0].id, status: 'HOLD', ...lineOrg },
          select: { employeeId: true, grossEarnings: true, netSalary: true },
        })
      : [],
  ]);

  // An attendance hold zeroes the line's amounts, so the held line itself
  // says nothing about the money at stake. Estimate it from each held
  // employee's most recent OK line in an earlier run (its net salary);
  // employees with no such history fall back to the held line's own net.
  const heldIds = holdLineRows.map((l) => l.employeeId);
  const priorOkLines = runs.length && heldIds.length
    ? await prisma.payrollLine.findMany({
        where: {
          employeeId: { in: heldIds },
          status: { in: PAYABLE_LINE },
          netSalary: { gt: 0 },
          payrollRun: {
            companyId,
            OR: [
              { year: { lt: runs[0].year } },
              { year: runs[0].year, month: { lt: runs[0].month } },
            ],
          },
        },
        orderBy: [{ payrollRun: { year: 'desc' } }, { payrollRun: { month: 'desc' } }],
        select: { employeeId: true, netSalary: true },
      })
    : [];
  const lastOkNet = new Map<number, number>();
  for (const l of priorOkLines) {
    if (!lastOkNet.has(l.employeeId)) lastOkNet.set(l.employeeId, Number(l.netSalary));
  }
  const holdGrossActual = holdLineRows.reduce((sum, l) => sum + Number(l.grossEarnings), 0);
  const payAtRiskEstimate = holdLineRows.reduce(
    (sum, l) => sum + (lastOkNet.get(l.employeeId) ?? Number(l.netSalary)),
    0
  );

  // The card's run (latest with lines) split by the employee's current department,
  // for the Monthly Salary Cost drill-down.
  const costDeptLines = settledRun
    ? await prisma.payrollLine.findMany({
        where: { payrollRunId: settledRun.id, ...lineOrg },
        select: {
          grossEarnings: true, otherEarningsTotal: true, netSalary: true, otAmount: true,
          employee: { select: { jobInfos: { where: { effectiveTo: null }, take: 1, select: { department: { select: { name: true } } } } } },
        },
      })
    : [];
  const costByDept = new Map<string, { employees: number; gross: number; totalEarnings: number; ot: number; net: number }>();
  for (const l of costDeptLines) {
    const dept = l.employee.jobInfos[0]?.department?.name ?? 'Unassigned';
    const e = costByDept.get(dept) ?? { employees: 0, gross: 0, totalEarnings: 0, ot: 0, net: 0 };
    e.employees += 1;
    e.gross += Number(l.grossEarnings);
    e.totalEarnings += Number(l.grossEarnings) + Number(l.otherEarningsTotal);
    e.ot += Number(l.otAmount);
    e.net += Number(l.netSalary);
    costByDept.set(dept, e);
  }

  const salaryCost = runs
    .slice()
    .reverse()
    .map((r) => {
      const sums = costByRun.get(r.id);
      return {
        label: new Date(Date.UTC(r.year, r.month - 1, 1))
          .toLocaleString('en-US', { month: 'short', timeZone: 'UTC' }),
        year: r.year,
        month: r.month,
        gross: Number(sums?.grossEarnings ?? 0),
        /** gross + other earnings (OT, OT incentive, allowances, bonuses). */
        totalEarnings:
          Number(sums?.grossEarnings ?? 0) + Number(sums?.otherEarningsTotal ?? 0),
        net: Number(sums?.netSalary ?? 0),
        ot: Number(sums?.otAmount ?? 0),
      };
    });

  const s = settledStatutory?._sum;
  const runLabel = (year: number, month: number) =>
    new Date(Date.UTC(year, month - 1, 1))
      .toLocaleString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });

  const statutory = s
    ? {
        pfEmployee: Number(s.pfEmployee ?? 0),
        pfEmployer: Number(s.pfEmployer ?? 0),
        /** EPS (pension) share of employer PF — stored separately from pfEmployer. */
        epsEmployer: Number(s.epsEmployer ?? 0),
        esiEmployee: Number(s.esiEmployee ?? 0),
        esiEmployer: Number(s.esiEmployer ?? 0),
        professionalTax: Number(s.professionalTax ?? 0),
        tds: Number(s.tds ?? 0),
      }
    : null;

  const okLines = latestLineStatus.filter((r) => PAYABLE_LINE.includes(r.status)).reduce((a, r) => a + r._count._all, 0);
  const holdLines = latestLineStatus.find((r) => r.status === 'HOLD')?._count._all ?? 0;
  const latestRun = runs[0]
    ? {
        id: runs[0].id,
        year: runs[0].year,
        month: runs[0].month,
        status: runs[0].status,
        label: runLabel(runs[0].year, runs[0].month),
        totalLines: okLines + holdLines,
        clearedLines: okLines,
        holdLines,
        grossAtRisk: holdGrossActual,
        /** Net pay held, estimated from each held employee's last OK line. */
        payAtRiskEstimate,
        /** Held employees with no earlier OK line (estimate uses the held line). */
        holdLinesWithoutHistory: holdLineRows.filter((l) => !lastOkNet.has(l.employeeId)).length,
      }
    : null;

  // ---- Attrition -----------------------------------------------------------
  // Rate = exits ÷ average headcount over the window. The schema keeps no
  // headcount snapshot, so the opening balance is rebuilt from the flow:
  // opening = closing (active today) − joins in window + exits in window.
  const exitsByMonth = new Map(months12.map((m) => [m.key, 0]));
  for (const row of exitRows) {
    const key = monthKey(row.exitDate);
    if (exitsByMonth.has(key)) exitsByMonth.set(key, (exitsByMonth.get(key) ?? 0) + 1);
  }
  const attrition = months12.map((m) => ({
    label: m.label,
    exits: exitsByMonth.get(m.key) ?? 0,
  }));
  const totalExits12m = attrition.reduce((sum, m) => sum + m.exits, 0);
  const openingHeadcount = Math.max(0, totalHeadcount - joins12m + totalExits12m);
  const averageHeadcount = (openingHeadcount + totalHeadcount) / 2;
  const attritionRate =
    averageHeadcount > 0 ? Number(((totalExits12m / averageHeadcount) * 100).toFixed(1)) : 0;

  // Who joined in the range, for the HR Overview "New Joiners" card (same window as joins12m).
  const joinersRows = await prisma.employee.findMany({
    where: { companyId, deletedAt: null, ...orgWhere, jobInfos: { some: { joinDate: { gte: exitStart, lt: tomorrow } } } },
    take: 300,
    select: {
      id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true,
      jobInfos: { orderBy: { joinDate: 'asc' }, take: 1, select: { joinDate: true, department: { select: { name: true } }, designation: { select: { name: true } } } },
    },
  });

  // Active employees with no attendance row on a day the company did mark — they have not punched in.
  const noRecordRows: Array<{ date: string; employee: (typeof activeEmployees)[number] }> = [];
  if (range && rangeDays <= 35) {
    const dayOf = (d: Date) => d.toISOString().slice(0, 10);
    const hasRow = new Set(rangeAbsentRows.map((r) => `${dayOf(r.date)}|${r.employee.id}`));
    for (const day of new Set(rangeAbsentRows.map((r) => dayOf(r.date)))) {
      for (const e of activeEmployees) {
        const joined = e.jobInfos[0]?.joinDate;
        if ((joined && dayOf(joined) > day) || hasRow.has(`${day}|${e.id}`)) continue;
        noRecordRows.push({ date: day, employee: e });
      }
    }
  }

  return NextResponse.json({
    asOf: new Date().toISOString(),
    headcount: {
      total: totalHeadcount,
      byDepartment,
      /** The people behind the count (same rule as the figure), for the KPI drill-down. */
      members: activeEmployees.map((e) => ({
        employeeId: e.id,
        employeeCode: e.employeeCode,
        oldEmployeeCode: e.oldEmployeeCode,
        name: `${e.firstName} ${e.lastName ?? ''}`.trim(),
        department: e.jobInfos[0]?.department?.name ?? 'Unassigned',
        designation: e.jobInfos[0]?.designation?.name ?? '—',
        unit: e.jobInfos[0]?.unit?.name ?? '—',
      })),
    },
    attendanceToday: {
      present,
      /** Present, but arrived after shift start. A subset of `present`. */
      late: lateTodayCount,
      onLeave,
      absent,
      /** WeeklyOff + Holiday + MissingPunch + anything else. */
      other: otherToday,
      /** WeeklyOff + Holiday rows — the part of `other` left out of the rate. */
      off: offToday,
      marked: markedToday,
      /** Rate denominator: marked rows excluding WeeklyOff and Holiday. */
      counted: countedToday,
      /** Active employees with no attendance row for today. */
      unmarked: unmarkedToday,
      /** Active employees with an in-punch today (Daily Attendance's "Punched in"). */
      punchedIn: punchedInToday,
      rate: countedToday > 0 ? Number(((present / countedToday) * 100).toFixed(1)) : null,
    },
    /** Employees who joined in the range (HR Overview). */
    joinersInRange: joinersRows
      .map((e) => ({
        employeeId: e.id,
        employeeCode: e.employeeCode,
        oldEmployeeCode: e.oldEmployeeCode,
        name: `${e.firstName} ${e.lastName ?? ''}`.trim(),
        department: e.jobInfos[0]?.department?.name ?? 'Unassigned',
        designation: e.jobInfos[0]?.designation?.name ?? '—',
        joinDate: e.jobInfos[0]?.joinDate ? e.jobInfos[0].joinDate.toISOString().slice(0, 10) : '—',
      }))
      .sort((a, b) => b.joinDate.localeCompare(a.joinDate)),
    /** The requested range (null without ?from=&to=). */
    range: range ? { from: range.start.toISOString().slice(0, 10), to: range.end.toISOString().slice(0, 10) } : null,
    /** Attendance rows in the range by status, overall and per department. */
    attendanceRange: range
      ? (() => {
          const bucket = () => ({ present: 0, absent: 0, leave: 0, off: 0, other: 0, marked: 0 });
          const total = bucket();
          const byDept = new Map<string, ReturnType<typeof bucket>>();
          for (const r of rangeAttendance) {
            const n = r._count._all;
            const d = rangeDeptOf.get(r.employeeId) ?? 'Unassigned';
            const b = byDept.get(d) ?? bucket();
            const key = PRESENT_STATUSES.includes(r.status) ? 'present'
              : ABSENT_STATUSES.includes(r.status) ? 'absent'
              : LEAVE_STATUSES.includes(r.status) ? 'leave'
              : OFF_STATUSES.includes(r.status) ? 'off' : 'other';
            total[key] += n; total.marked += n;
            b[key] += n; b.marked += n;
            byDept.set(d, b);
          }
          const counted = total.marked - total.off;
          return {
            ...total,
            counted,
            rate: counted > 0 ? Number(((total.present / counted) * 100).toFixed(1)) : null,
            byDepartment: [...byDept.entries()].map(([department, b]) => ({ department, ...b })).sort((a, b) => b.marked - a.marked),
          };
        })()
      : null,
    /** Leave applications overlapping the range: by status and by type. */
    leaveRange: range
      ? (() => {
          const byType = new Map<string, { applications: number; approved: number; days: number }>();
          let approved = 0, pending = 0, rejected = 0, cancelled = 0, revoked = 0;
          for (const l of rangeLeave) {
            if (l.status === 'approved') approved++;
            else if (PENDING_LEAVE_STATUSES.includes(l.status)) pending++;
            else if (l.status === 'rejected') rejected++;
            else if (l.status === 'cancelled') cancelled++;
            else if (l.status === 'revoked') revoked++; // Admin-withdrawn approval: out of the total like a cancel
            const t = l.leaveMaster?.name ?? 'Leave';
            const e = byType.get(t) ?? { applications: 0, approved: 0, days: 0 };
            e.applications++;
            if (l.status === 'approved') { e.approved++; e.days += Number(l.numberOfDays); }
            byType.set(t, e);
          }
          return {
            total: rangeLeave.length - cancelled - revoked, approved, pending, rejected, cancelled,
            byType: [...byType.entries()].map(([leaveType, e]) => ({ leaveType, ...e })).sort((a, b) => b.applications - a.applications),
          };
        })()
      : null,
    /** In-punches across the range, per day (null without ?from=&to=). */
    punchedInRange: range
      ? (() => {
          const byDay = rangePunchDays.map((d) => ({ date: d.date.toISOString().slice(0, 10), count: d._count._all }));
          const total = byDay.reduce((s, d) => s + d.count, 0);
          const hhmm = (t: Date | null) => (t ? t.toISOString().slice(11, 16) : null);
          const rows = rangePunchRows.map((r) => ({
            date: r.date.toISOString().slice(0, 10),
            employeeId: r.employee.id,
            employeeCode: r.employee.employeeCode,
            oldEmployeeCode: r.employee.oldEmployeeCode,
            name: `${r.employee.firstName} ${r.employee.lastName ?? ''}`.trim(),
            department: r.employee.jobInfos[0]?.department?.name ?? 'Unassigned',
            inTime: hhmm(r.inTime),
            outTime: hhmm(r.outTime),
          }));
          return { total, days: byDay.length, avgPerDay: byDay.length ? Math.round(total / byDay.length) : 0, byDay, rows };
        })()
      : null,
    /** Employees not punched in on each day of the range — absent, LOP, leave, permission (null without ?from=&to=). */
    attendanceRows: range && rangeDays <= 35
      ? rangeAbsentRows.map((r) => ({
          date: r.date.toISOString().slice(0, 10),
          status: r.status,
          lateMinutes: lateShown(r),
          inTime: r.inTime ? r.inTime.toISOString().slice(11, 16) : null,
          outTime: r.outTime ? r.outTime.toISOString().slice(11, 16) : null,
          employeeId: r.employee.id,
          employeeCode: r.employee.employeeCode,
          oldEmployeeCode: r.employee.oldEmployeeCode,
          name: `${r.employee.firstName} ${r.employee.lastName ?? ''}`.trim(),
          department: r.employee.jobInfos[0]?.department?.name ?? 'Unassigned',
        }))
      : null,
    absentInRange: range && rangeDays <= 35
      ? [
          ...noRecordRows.map(({ date, employee: e }) => ({
            date,
            status: 'NoRecord',
            employeeId: e.id,
            employeeCode: e.employeeCode,
            oldEmployeeCode: e.oldEmployeeCode,
            name: `${e.firstName} ${e.lastName ?? ''}`.trim(),
            department: e.jobInfos[0]?.department?.name ?? 'Unassigned',
          })),
          ...rangeAbsentRows.filter((r) => [...ABSENT_STATUSES, ...LEAVE_STATUSES].includes(r.status)).map((r) => ({
          date: r.date.toISOString().slice(0, 10),
          status: r.status,
          employeeId: r.employee.id,
          employeeCode: r.employee.employeeCode,
          oldEmployeeCode: r.employee.oldEmployeeCode,
          name: `${r.employee.firstName} ${r.employee.lastName ?? ''}`.trim(),
          department: r.employee.jobInfos[0]?.department?.name ?? 'Unassigned',
        })),
        ]
      : null,
    /** Approved leave overlapping the range (null without ?from=&to=). */
    leaveInRange: range
      ? rangeLeaveRows.map((l) => ({
          employeeId: l.employee.id,
          employeeCode: l.employee.employeeCode,
          oldEmployeeCode: l.employee.oldEmployeeCode,
          name: `${l.employee.firstName} ${l.employee.lastName ?? ''}`.trim(),
          department: l.employee.jobInfos[0]?.department?.name ?? 'Unassigned',
          leaveType: l.leaveMaster?.name ?? 'Leave',
          from: l.fromDate.toISOString().slice(0, 10),
          to: l.toDate.toISOString().slice(0, 10),
          halfDay: l.isHalfDay,
          days: Number(l.numberOfDays),
        }))
      : null,
    /** Approved leave covering today (additive) — the On Leave Today KPI and its dialog. */
    leaveToday: leaveTodayRows.map((l) => ({
      employeeId: l.employee.id,
      employeeCode: l.employee.employeeCode,
      oldEmployeeCode: l.employee.oldEmployeeCode,
      name: `${l.employee.firstName} ${l.employee.lastName ?? ''}`.trim(),
      department: l.employee.jobInfos[0]?.department?.name ?? 'Unassigned',
      leaveType: l.leaveMaster?.name ?? 'Leave',
      from: l.fromDate.toISOString().slice(0, 10),
      to: l.toDate.toISOString().slice(0, 10),
      halfDay: l.isHalfDay,
    })),
    pendingApprovals: {
      leave: pendingLeave,
      overtime: pendingOt,
      compOff: pendingCompOff,
      total: pendingLeave + pendingOt + pendingCompOff,
    },
    attendanceTrend,
    attendanceTrendMonthly,
    attendanceOverview: overview,
    leaveByStatus: hasLeaveData ? leaveByStatus : [],
    salaryCost,
    /** The card's run split by department (null when no run has lines yet). */
    salaryCostByDept: settledRun
      ? {
          year: settledRun.year,
          month: settledRun.month,
          rows: [...costByDept.entries()]
            .map(([department, e]) => ({ department, ...e }))
            .sort((a, b) => b.totalEarnings - a.totalEarnings),
        }
      : null,
    statutory,
    settledRun: settledRun
      ? { id: settledRun.id, label: runLabel(settledRun.year, settledRun.month) }
      : null,
    payrollRun: latestRun,
    attrition: {
      months: attrition,
      totalExits12m,
      rate: attritionRate,
      joins12m,
      openingHeadcount,
      closingHeadcount: totalHeadcount,
      averageHeadcount: Number(averageHeadcount.toFixed(1)),
      /** The exits behind the count, newest first — for the KPI drill-down. */
      exits: exitRows
        .map((x) => ({
          employeeId: x.employee.id,
          employeeCode: x.employee.employeeCode,
          oldEmployeeCode: x.employee.oldEmployeeCode,
          name: `${x.employee.firstName} ${x.employee.lastName ?? ''}`.trim(),
          department: x.employee.jobInfos[0]?.department?.name ?? 'Unassigned',
          exitDate: x.exitDate.toISOString().slice(0, 10),
        }))
        .sort((a, b) => b.exitDate.localeCompare(a.exitDate)),
    },
  });
}
