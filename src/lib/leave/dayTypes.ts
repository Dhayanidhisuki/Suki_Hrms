/**
 * Leave "Split by day" (2026-11-29): an approver picks a leave type for each
 * day of a leave — e.g. 3 days applied as CL become CL 1 + LOP 2 — and decides
 * the off days inside it (weekly off / holiday: stays an off day, or counts as a
 * type, pre-filled by the company's sandwich rule).
 *
 *   - loadDayLine: the leave's days, what each would be by default, the types the
 *     approver can pick (with what is left of each), any earlier approver's
 *     proposal;
 *   - planSplit: checks a day line the page sent and groups it into one part per
 *     type;
 *   - commitSplit: at the last approval — the original leave keeps the part of its
 *     own type (or the first part), every other part becomes its own leave (linked
 *     by its reason, entryMode APPR_SPLIT), and each part is approved through the
 *     same commitLeaveApproval as any leave, with the exact days given.
 *
 * Earlier approvers' choices are proposals (ApprovalEdit, field "dayTypes"): the
 * leave stays one request until the last approver approves.
 */

import { prisma } from '@/lib/prisma';
import type { LeaveApplication } from '@prisma/client';
import { buildWeeklyOffResolver, buildHolidayLookup } from '@/lib/weeklyOff';
import { datesBetween, utcMidnight, ymd, type LeaveDayPlanEntry, type LeavePlan } from '@/lib/leave/leaveDays';
import {
  checkFrozenMonths,
  checkPlan,
  checkSufficientBalance,
  commitLeaveApproval,
  LeaveApprovalError,
  type LeaveApprovalBlock,
  type LeaveApprovalTarget,
} from '@/lib/leave/finalizeApproval';
import { applyNeighbourSandwich, loadSandwichRule, sideTypeOf, SANDWICH_TYPE_SELECT } from '@/lib/leave/sandwich';
import { fillOffDays, lopTypeId, type PlannedDay, type SandwichRule } from '@/lib/leave/sandwichRules';
import { leaveLabel, leaveShortName } from '@/lib/leave/leaveNames';
import { latestProposal } from '@/lib/approvalEdits';

export interface DayLineDay extends PlannedDay {
  /** The employee applied a half-day leave (its one day). */
  appliedHalf: boolean;
  /** Punches on the day — an off day that was worked cannot count as leave. */
  punched: boolean;
  /** Already a day of another leave. */
  otherLeaveId: number | null;
}

export interface DayLineType {
  id: number;
  short: string;
  label: string;
  isPaid: boolean;
  isCompOff: boolean;
  /** The type's own sandwich tick on the leave's start date. */
  countsSandwich: boolean;
  /** Balance left now (comp-off: its own balance); null for unpaid types. */
  left: number | null;
}

export interface DayLine {
  applicationId: number;
  appliedLeaveMasterId: number;
  days: DayLineDay[];
  /** What approving without changes counts. */
  defaults: PlannedDay[];
  /** An earlier approver's choice, when there is one. */
  proposal: PlannedDay[] | null;
  types: DayLineType[];
  rule: SandwichRule;
}

type AppLite = Pick<LeaveApplication, 'id' | 'employeeId' | 'leaveMasterId' | 'fromDate' | 'toDate' | 'isHalfDay'>;

export function parseDayTypes(raw: unknown): PlannedDay[] | null {
  const value = typeof raw === 'string' ? safeJson(raw) : raw;
  if (!Array.isArray(value)) return null;
  const out: PlannedDay[] = [];
  for (const v of value) {
    if (!v || typeof v !== 'object') return null;
    const d = v as Record<string, unknown>;
    if (typeof d.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d.date)) return null;
    if (d.kind !== 'WORK' && d.kind !== 'WEEKLY_OFF' && d.kind !== 'HOLIDAY') return null;
    if (d.leaveMasterId !== null && !(typeof d.leaveMasterId === 'number' && Number.isInteger(d.leaveMasterId))) return null;
    const half = d.half ?? null;
    if (half !== null && (d.kind !== 'WORK' || (half !== 'FIRST' && half !== 'SECOND'))) return null;
    out.push({ date: d.date, kind: d.kind, leaveMasterId: d.leaveMasterId as number | null, ...(half ? { half } : {}) });
  }
  return out;
}

function safeJson(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

const sameLine = (a: PlannedDay[], b: PlannedDay[]) =>
  a.length === b.length && a.every((d, i) => d.date === b[i].date && d.leaveMasterId === b[i].leaveMasterId && (d.half ?? null) === (b[i].half ?? null));

export async function loadDayLine(app: AppLite, companyId: number): Promise<DayLine> {
  const from = utcMidnight(app.fromDate);
  const to = app.isHalfDay ? from : utcMidnight(app.toDate);
  const all = datesBetween(from, to);
  const year = from.getUTCFullYear();
  const [weeklyOff, holidays, rows, masters, rule, balances, compOff, proposalRaw] = await Promise.all([
    buildWeeklyOffResolver(companyId, [app.employeeId]),
    buildHolidayLookup(companyId, from, to),
    prisma.dailyAttendance.findMany({
      where: { employeeId: app.employeeId, date: { gte: from, lte: to } },
      select: { date: true, inTime: true, outTime: true, leaveApplicationId: true },
    }),
    prisma.leaveMaster.findMany({
      where: { OR: [{ isActive: true, deletedAt: null }, { id: app.leaveMasterId }] },
      select: { ...SANDWICH_TYPE_SELECT, code: true, name: true },
      orderBy: { name: 'asc' },
    }),
    loadSandwichRule(companyId),
    prisma.leaveBalance.findMany({ where: { employeeId: app.employeeId, year }, select: { leaveMasterId: true, closingBalance: true } }),
    prisma.compOffBalance.findUnique({ where: { employeeId: app.employeeId }, select: { balance: true } }),
    latestProposal('LEAVE', app.id, 'dayTypes'),
  ]);
  const rowByDate = new Map(rows.map((r) => [ymd(r.date), r]));
  const closing = new Map(balances.map((b) => [b.leaveMasterId, Number(b.closingBalance)]));

  const types: DayLineType[] = masters.map((m) => {
    const isCompOff = m.code === 'COMPOFF';
    return {
      id: m.id,
      short: leaveShortName(m),
      label: leaveLabel(m),
      isPaid: m.isPaid,
      isCompOff,
      countsSandwich: sideTypeOf(m, from).countsSandwich,
      left: !m.isPaid ? null : isCompOff ? Number(compOff?.balance ?? 0) : (closing.get(m.id) ?? 0),
    };
  });
  const typeOf = (id: number) => {
    const t = types.find((x) => x.id === id);
    return t ? { leaveMasterId: t.id, isPaid: t.isPaid, countsSandwich: t.countsSandwich } : undefined;
  };

  const days: DayLineDay[] = all.map((date) => {
    const key = ymd(date);
    const row = rowByDate.get(key);
    const kind = weeklyOff.isWeeklyOff(app.employeeId, date) ? 'WEEKLY_OFF' : holidays.has(key) ? 'HOLIDAY' : 'WORK';
    return {
      date: key,
      kind,
      leaveMasterId: kind === 'WORK' ? app.leaveMasterId : null,
      appliedHalf: app.isHalfDay,
      punched: Boolean(row?.inTime || row?.outTime),
      otherLeaveId: row?.leaveApplicationId != null && row.leaveApplicationId !== app.id ? row.leaveApplicationId : null,
    };
  });
  const defaults = fillOffDays(days, typeOf, rule, lopTypeId(types)).map(({ date, kind, leaveMasterId }) => ({ date, kind, leaveMasterId }));
  const proposal = proposalRaw ? parseDayTypes(proposalRaw) : null;
  return { applicationId: app.id, appliedLeaveMasterId: app.leaveMasterId, days, defaults, proposal, types, rule };
}

export interface SplitPart {
  leaveMasterId: number;
  dates: LeaveDayPlanEntry[];
}

/** A part that is exactly one half day is saved as a half-day leave. */
const partIsHalfDay = (dates: LeaveDayPlanEntry[], appIsHalfDay: boolean) =>
  appIsHalfDay || (dates.length === 1 && dates[0].kind === 'HALF');

export type SplitPlanResult =
  | { ok: true; line: DayLine; parts: SplitPart[]; changed: boolean; wanted: PlannedDay[] }
  | { ok: false; error: string };

/** Checks the page's day line against the leave; one part per leave type. */
export async function planSplit(app: AppLite, companyId: number, wanted: PlannedDay[]): Promise<SplitPlanResult> {
  const line = await loadDayLine(app, companyId);
  if (wanted.length !== line.days.length) return { ok: false, error: 'The days do not match this leave any more — reload the page and try again.' };
  const byDate = new Map(wanted.map((w) => [w.date, w]));
  const known = new Set(line.types.map((t) => t.id));
  const fmt = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });

  const normalised: PlannedDay[] = [];
  for (const d of line.days) {
    const w = byDate.get(d.date);
    if (!w) return { ok: false, error: 'The days do not match this leave any more — reload the page and try again.' };
    if (d.kind === 'WORK') {
      if (w.leaveMasterId == null || !known.has(w.leaveMasterId)) return { ok: false, error: `Pick a leave type for ${fmt(d.date)}.` };
      // The approver may halve a full day (any type — it is the approver's call).
      if (w.half && app.isHalfDay) return { ok: false, error: `${fmt(d.date)} is already a half-day leave.` };
    } else if (w.leaveMasterId != null) {
      if (!known.has(w.leaveMasterId)) return { ok: false, error: `Unknown leave type for ${fmt(d.date)}.` };
      if (d.punched) return { ok: false, error: `${fmt(d.date)} was worked — it cannot count as leave.` };
      if (d.otherLeaveId) return { ok: false, error: `${fmt(d.date)} already belongs to leave #${d.otherLeaveId}.` };
    }
    const half = d.kind === 'WORK' && w.half ? w.half : null;
    normalised.push({ date: d.date, kind: d.kind, leaveMasterId: w.leaveMasterId ?? null, ...(half ? { half } : {}) });
  }

  const groups = new Map<number, SplitPart>();
  for (const d of normalised) {
    if (d.leaveMasterId == null) continue;
    const part = groups.get(d.leaveMasterId) ?? { leaveMasterId: d.leaveMasterId, dates: [] };
    const date = new Date(`${d.date}T00:00:00Z`);
    if (d.kind !== 'WORK') part.dates.push({ date, kind: 'SANDWICH' });
    else if (d.half) part.dates.push({ date, kind: 'HALF', half: d.half });
    else part.dates.push({ date, kind: app.isHalfDay ? 'HALF' : 'LEAVE' });
    groups.set(d.leaveMasterId, part);
  }
  const parts = [...groups.values()];
  for (const p of parts) {
    // ALWAYS_LOP: an off day between two paid days is LOP on its own.
    const lopOffDaysOnly = line.rule.mixedTypes === 'ALWAYS_LOP' && p.leaveMasterId === lopTypeId(line.types);
    if (!lopOffDaysOnly && !p.dates.some((d) => d.kind !== 'SANDWICH')) {
      const t = line.types.find((x) => x.id === p.leaveMasterId);
      return { ok: false, error: `Off days can count only as a type that is also on a working day — ${t?.short ?? 'that type'} is on none.` };
    }
  }
  if (parts.length === 0) return { ok: false, error: 'Pick a leave type for the working days.' };
  return { ok: true, line, parts, changed: !sameLine(normalised, line.defaults), wanted: normalised };
}

/**
 * What the last approval of a leave does with day types: the ones sent now, else
 * an earlier approver's proposal. 'plain' = approve as applied (nothing chosen,
 * or the choice equals what approving would count anyway).
 */
export async function finalDayTypes(
  app: AppLite,
  companyId: number,
  sent: PlannedDay[] | null
): Promise<{ kind: 'plain' } | { kind: 'error'; message: string } | { kind: 'split'; plan: Extract<SplitPlanResult, { ok: true }> }> {
  const wanted = sent ?? parseDayTypes(await latestProposal('LEAVE', app.id, 'dayTypes'));
  if (!wanted) return { kind: 'plain' };
  const plan = await planSplit(app, companyId, wanted);
  if (!plan.ok) return { kind: 'error', message: plan.error };
  return plan.changed ? { kind: 'split', plan } : { kind: 'plain' };
}

/** "CL 1 day + LOP 2 days" */
export function describeParts(parts: SplitPart[], types: DayLineType[]): string {
  return parts
    .map((p) => {
      const n = p.dates.reduce((s, d) => s + (d.kind === 'HALF' ? 0.5 : 1), 0);
      return `${types.find((t) => t.id === p.leaveMasterId)?.short ?? 'Leave'} ${n} day${n === 1 ? '' : 's'}`;
    })
    .join(' + ');
}

function partPlan(part: SplitPart, rows: Map<string, { inTime: Date | null; outTime: Date | null; status: string; leaveApplicationId: number | null }>, ownId: number): LeavePlan {
  const dates = [...part.dates].sort((a, b) => a.date.getTime() - b.date.getTime());
  const first = dates[0].date;
  const last = dates[dates.length - 1].date;
  const punchedDates: Date[] = [];
  const workedFullDayDates: Date[] = [];
  const linkedDates: LeavePlan['linkedDates'] = [];
  for (const d of dates) {
    const r = rows.get(ymd(d.date));
    if (!r) continue;
    // A halved day may have the worked half's punches; only a full Present day blocks it.
    if (d.kind === 'HALF' ? r.status === 'Present' : !!(r.inTime || r.outTime)) punchedDates.push(d.date);
    if (r.status === 'Present') workedFullDayDates.push(d.date);
    if (r.leaveApplicationId != null && r.leaveApplicationId !== ownId) linkedDates.push({ date: d.date, leaveApplicationId: r.leaveApplicationId });
  }
  return {
    dates,
    count: dates.reduce((s, d) => s + (d.kind === 'HALF' ? 0.5 : 1), 0),
    calendarDays: Math.round((last.getTime() - first.getTime()) / 86_400_000) + 1,
    nonWorkingCounted: dates.filter((d) => d.kind === 'SANDWICH').length,
    skippedDates: [],
    punchedDates,
    workedFullDayDates,
    linkedDates,
  };
}

export type SplitCommitResult =
  | { ok: true; applicationIds: number[]; summary: string }
  | { ok: false; block: LeaveApprovalBlock };

/**
 * The last approval of a leave with its days split by type. Every guard runs for
 * every part before anything is written; then the parts are created and each is
 * approved with its exact days.
 */
export async function commitSplit(
  app: LeaveApplication,
  companyId: number,
  plan: Extract<SplitPlanResult, { ok: true }>,
  userId: number | null
): Promise<SplitCommitResult> {
  const masters = await prisma.leaveMaster.findMany({
    where: { id: { in: plan.parts.map((p) => p.leaveMasterId) } },
    select: { id: true, code: true, isPaid: true, countSandwichedNonWorking: true },
  });
  const masterOf = new Map(masters.map((m) => [m.id, m]));
  const from = utcMidnight(app.fromDate);
  const to = utcMidnight(app.toDate);
  const rows = await prisma.dailyAttendance.findMany({
    where: { employeeId: app.employeeId, date: { gte: from, lte: to } },
    select: { date: true, inTime: true, outTime: true, status: true, leaveApplicationId: true },
  });
  const rowByDate = new Map(rows.map((r) => [ymd(r.date), r]));

  const keepIdx = Math.max(0, plan.parts.findIndex((p) => p.leaveMasterId === app.leaveMasterId));
  const prepared: { target: LeaveApprovalTarget; plan: LeavePlan }[] = [];
  for (let i = 0; i < plan.parts.length; i++) {
    const part = plan.parts[i];
    const m = masterOf.get(part.leaveMasterId);
    if (!m) return { ok: false, block: { reason: 'NO_WORKING_DAYS', message: 'A chosen leave type no longer exists.' } };
    const p = partPlan(part, rowByDate, app.id);
    const target: LeaveApprovalTarget = {
      id: i === keepIdx ? app.id : 0,
      companyId,
      employeeId: app.employeeId,
      leaveMasterId: m.id,
      fromDate: p.dates[0].date,
      toDate: p.dates[p.dates.length - 1].date,
      numberOfDays: p.count,
      isHalfDay: partIsHalfDay(p.dates, app.isHalfDay),
      leaveCode: m.code,
      isPaid: m.isPaid,
      countSandwichedNonWorking: m.countSandwichedNonWorking,
    };
    const block = (await checkFrozenMonths(target)) ?? checkPlan(target, p) ?? (await checkSufficientBalance({ ...target, numberOfDays: p.count }));
    if (block) {
      return { ok: false, block: { ...block, message: plan.parts.length > 1 ? `${plan.line.types.find((t) => t.id === m.id)?.short ?? m.code}: ${block.message}` : block.message } };
    }
    prepared.push({ target, plan: p });
  }

  // Reshape: the original keeps one part, the rest become their own leaves. All
  // are put at the HR step so the shared commit flips them (whatever step the
  // flow's last approver is).
  const createdIds = await prisma.$transaction(async (tx) => {
    const keep = prepared[keepIdx];
    const moved = await tx.leaveApplication.updateMany({
      where: { id: app.id, status: { in: ['pending_manager', 'pending_hr'] } },
      data: {
        leaveMasterId: keep.target.leaveMasterId,
        fromDate: keep.target.fromDate,
        toDate: keep.target.toDate,
        numberOfDays: keep.plan.count,
        isHalfDay: keep.target.isHalfDay,
        status: 'pending_hr',
      },
    });
    if (moved.count === 0) throw new LeaveApprovalError({ reason: 'ALREADY_ACTIONED', message: 'This application has already been actioned.' });
    const ids: number[] = [];
    for (let i = 0; i < prepared.length; i++) {
      if (i === keepIdx) continue;
      const { target, plan: p } = prepared[i];
      const created = await tx.leaveApplication.create({
        data: {
          employeeId: app.employeeId,
          leaveMasterId: target.leaveMasterId,
          companyId,
          fromDate: target.fromDate,
          toDate: target.toDate,
          numberOfDays: p.count,
          isHalfDay: target.isHalfDay,
          reason: `Split from leave #${app.id}${app.reason ? ` — ${app.reason}` : ''}`.slice(0, 500),
          status: 'pending_hr',
          approvalStage: app.approvalStage,
          managerActionByUserId: app.managerActionByUserId,
          managerActionAt: app.managerActionAt,
          appliedAt: app.appliedAt,
          entryMode: 'APPR_SPLIT',
          createdByUserId: userId,
        },
      });
      target.id = created.id;
      ids.push(created.id);
    }
    return ids;
  });

  for (const { target, plan: p } of prepared) {
    await commitLeaveApproval(target, p, userId, { neighbourSandwich: false });
  }
  const applicationIds = [app.id, ...createdIds];
  await applyNeighbourSandwich(applicationIds, companyId, userId);
  return { ok: true, applicationIds, summary: describeParts(plan.parts, plan.line.types) };
}
