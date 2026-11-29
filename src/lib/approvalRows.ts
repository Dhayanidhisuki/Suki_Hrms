/**
 * Approval queues (2026-11-29): what each row needs for approvers to change its
 * values in place — the changes made so far (ApprovalEdit) and the value the
 * row's box starts from. One helper per flow, used by the queue routes and the
 * admin "Pending Reporting Manager Approval" list.
 */

import { prisma } from './prisma';
import { loadApprovalEdits, type RequestEdits } from './approvalEdits';
import { compOffDaysForMinutes, parseHourSlabs } from './leave/policy';
import { leaveShortName } from './leave/leaveNames';

/** Comp-off days the Leave Policy hour slabs give for a day's worked minutes — same rule as compOffDaysEarned. */
export async function compOffDaysRule(companyId: number): Promise<(workedMinutes: number | null | undefined) => number> {
  const policy = await prisma.compOffPolicy.findUnique({ where: { companyId }, select: { hourSlabs: true } });
  if (!parseHourSlabs(policy?.hourSlabs)) return () => 1;
  return (m) => (m ? compOffDaysForMinutes(policy?.hourSlabs, m) : 1);
}

export interface OtEditFields {
  edits: RequestEdits;
  /** OT Pay minutes the box starts from: an earlier approver's proposal, else the plan's OT Pay. */
  payMinutesNow: number;
  /** Comp-off days (employees not eligible for OT on a weekly off / holiday): what the policy gives. */
  policyCreditDays: number | null;
  /** …and what the box starts from. */
  creditDaysNow: number | null;
}

/** OT days (DailyAttendance ids). */
export async function withOtEdits<
  T extends { id: number; workingMinutes?: number | null; compOffOnly?: boolean; otPayableMinutes: number; otMaxPayMinutes: number },
>(rows: T[], companyId: number): Promise<(T & OtEditFields)[]> {
  if (rows.length === 0) return [];
  const [edits, daysFor] = await Promise.all([loadApprovalEdits('OT', rows.map((r) => r.id)), compOffDaysRule(companyId)]);
  return rows.map((r) => {
    const e = edits.get(r.id) ?? {};
    const policyCreditDays = r.compOffOnly ? daysFor(r.workingMinutes) : null;
    return {
      ...r,
      edits: e,
      payMinutesNow: e.payMinutes?.latest != null ? Math.min(Number(e.payMinutes.latest), r.otMaxPayMinutes) : r.otPayableMinutes,
      policyCreditDays,
      creditDaysNow: r.compOffOnly ? (e.creditDays?.latest != null ? Number(e.creditDays.latest) : policyCreditDays) : null,
    };
  });
}

/** OT claims raised by employees (OTRequest ids). */
export async function withOtClaimEdits<T extends { id: number; requestedMinutes: number }>(rows: T[]): Promise<(T & { edits: RequestEdits; payMinutesNow: number })[]> {
  if (rows.length === 0) return [];
  const edits = await loadApprovalEdits('OT_REQUEST', rows.map((r) => r.id));
  return rows.map((r) => {
    const e = edits.get(r.id) ?? {};
    return { ...r, edits: e, payMinutesNow: e.payMinutes?.latest != null ? Math.min(Number(e.payMinutes.latest), r.requestedMinutes) : r.requestedMinutes };
  });
}

/**
 * Mis-punch requests: the changes so far, and what the device recorded that day
 * (the in / out the employee wants corrected).
 */
export async function withMispunchEdits<T extends { id: number; employeeId: number; date: Date | string }>(
  rows: T[]
): Promise<(T & { edits: RequestEdits; deviceInTime: Date | null; deviceOutTime: Date | null })[]> {
  if (rows.length === 0) return [];
  const keys = rows.map((r) => ({ employeeId: r.employeeId, date: new Date(r.date) }));
  const [edits, days] = await Promise.all([
    loadApprovalEdits('MISPUNCH', rows.map((r) => r.id)),
    prisma.dailyAttendance.findMany({
      where: { OR: keys.map((k) => ({ employeeId: k.employeeId, date: k.date })) },
      select: { employeeId: true, date: true, inTime: true, outTime: true, source: true, remarks: true },
    }),
  ]);
  const dayOf = new Map(days.map((d) => [`${d.employeeId}|${d.date.toISOString().slice(0, 10)}`, d]));
  return rows.map((r) => {
    const d = dayOf.get(`${r.employeeId}|${new Date(r.date).toISOString().slice(0, 10)}`);
    // A day already corrected by this request shows the corrected punches; the device's own are what it had before.
    const fromThis = d?.source === 'manual' && d.remarks?.startsWith(`Mispunch correction #${r.id}:`);
    return {
      ...r,
      edits: edits.get(r.id) ?? {},
      deviceInTime: fromThis ? null : (d?.inTime ?? null),
      deviceOutTime: fromThis ? null : (d?.outTime ?? null),
    };
  });
}

/** Permission requests. */
export async function withPermissionEdits<T extends { id: number }>(rows: T[]): Promise<(T & { edits: RequestEdits })[]> {
  if (rows.length === 0) return [];
  const edits = await loadApprovalEdits('PERMISSION', rows.map((r) => r.id));
  return rows.map((r) => ({ ...r, edits: edits.get(r.id) ?? {} }));
}

/**
 * Leave applications: the changes so far (field "dayTypes" holds an earlier
 * approver's day-by-day proposal as JSON) and that proposal in words —
 * "CL 1 day + LOP 2 days" — for the row.
 */
export async function withLeaveEdits<T extends { id: number; isHalfDay?: boolean }>(
  rows: T[]
): Promise<(T & { edits: RequestEdits; proposalSummary: string | null })[]> {
  if (rows.length === 0) return [];
  const edits = await loadApprovalEdits('LEAVE', rows.map((r) => r.id));
  const proposals = new Map<number, { leaveMasterId: number | null; kind: string }[]>();
  const typeIds = new Set<number>();
  for (const r of rows) {
    const raw = edits.get(r.id)?.dayTypes?.latest;
    if (!raw) continue;
    try {
      const days = JSON.parse(raw) as { leaveMasterId: number | null; kind: string }[];
      if (!Array.isArray(days)) continue;
      proposals.set(r.id, days);
      for (const d of days) if (d.leaveMasterId != null) typeIds.add(d.leaveMasterId);
    } catch {
      // a malformed proposal is shown as none
    }
  }
  const masters = typeIds.size
    ? await prisma.leaveMaster.findMany({ where: { id: { in: [...typeIds] } }, select: { id: true, code: true, name: true } })
    : [];
  const shortOf = new Map(masters.map((m) => [m.id, leaveShortName(m)]));
  return rows.map((r) => {
    const days = proposals.get(r.id);
    let proposalSummary: string | null = null;
    if (days) {
      const counts = new Map<number, number>();
      for (const d of days) {
        if (d.leaveMasterId == null) continue;
        counts.set(d.leaveMasterId, (counts.get(d.leaveMasterId) ?? 0) + (d.kind === 'WORK' && r.isHalfDay ? 0.5 : 1));
      }
      proposalSummary = [...counts].map(([id, n]) => `${shortOf.get(id) ?? 'Leave'} ${n} day${n === 1 ? '' : 's'}`).join(' + ') || null;
    }
    return { ...r, edits: edits.get(r.id) ?? {}, proposalSummary };
  });
}

/** Comp-off requests: the worked day (in, out, hours), what the policy gives, and the changes so far. */
export async function withCompOffEdits<T extends { id: number; employeeId: number; workedDate: Date | string }>(
  rows: T[],
  companyId: number
): Promise<(T & { edits: RequestEdits; workedInTime: Date | null; workedOutTime: Date | null; workedMinutes: number | null; policyCreditDays: number; creditDaysNow: number })[]> {
  if (rows.length === 0) return [];
  const [edits, daysFor, days] = await Promise.all([
    loadApprovalEdits('COMP_OFF', rows.map((r) => r.id)),
    compOffDaysRule(companyId),
    prisma.dailyAttendance.findMany({
      where: { OR: rows.map((r) => ({ employeeId: r.employeeId, date: new Date(r.workedDate) })) },
      select: { employeeId: true, date: true, inTime: true, outTime: true, workingMinutes: true },
    }),
  ]);
  const dayOf = new Map(days.map((d) => [`${d.employeeId}|${d.date.toISOString().slice(0, 10)}`, d]));
  return rows.map((r) => {
    const d = dayOf.get(`${r.employeeId}|${new Date(r.workedDate).toISOString().slice(0, 10)}`);
    const e = edits.get(r.id) ?? {};
    const policyCreditDays = daysFor(d?.workingMinutes);
    return {
      ...r,
      edits: e,
      workedInTime: d?.inTime ?? null,
      workedOutTime: d?.outTime ?? null,
      workedMinutes: d?.workingMinutes ?? null,
      policyCreditDays,
      creditDaysNow: e.creditDays?.latest != null ? Number(e.creditDays.latest) : policyCreditDays,
    };
  });
}
