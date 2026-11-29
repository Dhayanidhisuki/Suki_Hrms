/**
 * Approver changes (2026-11-29) — what an approver changed on a request before
 * approving it, kept in ApprovalEdit.
 *
 * Two kinds of value:
 *   - written on the request at once (mis-punch in/out, permission from/to): the
 *     request row holds the new value, ApprovalEdit keeps what it was;
 *   - written only by the last approver (OT pay minutes, comp-off days, a leave's
 *     type per day): earlier approvers' changes are proposals — the latest one is
 *     what the next approver starts from, and what the last approver writes unless
 *     they change it again.
 *
 * Pages show "Was 2h 30m · changed by Meena R" from `loadApprovalEdits`: `original`
 * is the employee's own value (the first edit's from-value), `latest` the newest.
 */

import type { Prisma, PrismaClient } from '@prisma/client';
import { prisma } from './prisma';
import { userNames } from './manualArrearApproval';
import { isAdminRequest } from './adminApproval';

type Db = PrismaClient | Prisma.TransactionClient;

export type EditFlow = 'LEAVE' | 'PERMISSION' | 'MISPUNCH' | 'OT' | 'OT_REQUEST' | 'COMP_OFF';

export interface EditChange {
  field: string;
  from: string | null;
  to: string | null;
}

export interface EditSummary {
  /** The value before any approver changed it (the employee's / the system's). */
  original: string | null;
  /** The newest value an approver set. */
  latest: string | null;
  changedByUserId: number;
  changedByName: string | null;
  stageLabel: string | null;
  changedAt: string;
}

/** field → summary, for one request. */
export type RequestEdits = Record<string, EditSummary>;

/** Saves the changed fields (unchanged ones are skipped). Returns how many were saved. */
export async function recordApprovalEdits(
  db: Db,
  input: { companyId: number; flow: EditFlow; requestId: number; userId: number; stageLabel?: string | null; changes: EditChange[] }
): Promise<number> {
  const real = input.changes.filter((c) => (c.from ?? null) !== (c.to ?? null));
  if (real.length === 0) return 0;
  await db.approvalEdit.createMany({
    data: real.map((c) => ({
      companyId: input.companyId,
      flow: input.flow,
      requestId: input.requestId,
      field: c.field,
      fromValue: c.from,
      toValue: c.to,
      stageLabel: input.stageLabel?.slice(0, 80) ?? null,
      changedByUserId: input.userId,
    })),
  });
  return real.length;
}

/** requestId → field → summary. Requests nobody changed are absent. */
export async function loadApprovalEdits(flow: EditFlow, requestIds: number[]): Promise<Map<number, RequestEdits>> {
  const ids = [...new Set(requestIds.filter((x) => Number.isInteger(x) && x > 0))];
  const out = new Map<number, RequestEdits>();
  if (ids.length === 0) return out;
  const rows: { requestId: number; field: string; fromValue: string | null; toValue: string | null; stageLabel: string | null; changedByUserId: number; changedAt: Date }[] = [];
  // SQL Server caps parameters at ~2100 per query.
  for (let i = 0; i < ids.length; i += 1000) {
    rows.push(
      ...(await prisma.approvalEdit.findMany({
        where: { flow, requestId: { in: ids.slice(i, i + 1000) } },
        orderBy: [{ changedAt: 'asc' }, { id: 'asc' }],
        select: { requestId: true, field: true, fromValue: true, toValue: true, stageLabel: true, changedByUserId: true, changedAt: true },
      }))
    );
  }
  const names = await userNames(rows.map((r) => r.changedByUserId));
  for (const r of rows) {
    const edits = out.get(r.requestId) ?? {};
    const prev = edits[r.field];
    edits[r.field] = {
      original: prev ? prev.original : r.fromValue,
      latest: r.toValue,
      changedByUserId: r.changedByUserId,
      changedByName: names.get(r.changedByUserId) ?? null,
      stageLabel: r.stageLabel,
      changedAt: r.changedAt.toISOString(),
    };
    out.set(r.requestId, edits);
  }
  return out;
}

/** The newest proposed value of one field, or null when nobody changed it. */
export async function latestProposal(flow: EditFlow, requestId: number, field: string): Promise<string | null> {
  const row = await prisma.approvalEdit.findFirst({
    where: { flow, requestId, field },
    orderBy: [{ changedAt: 'desc' }, { id: 'desc' }],
    select: { toValue: true },
  });
  return row?.toValue ?? null;
}

/** A trail time "YYYY-MM-DD HH:mm" → "6:30 PM" (blank → "none"). */
export function trailTime12(v: string | null): string {
  if (!v) return 'none';
  const [h, m] = v.slice(11, 16).split(':').map(Number);
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
}

/**
 * "approved with Out 6:30 PM (you asked 7:12 PM)" for the employee's message, or
 * null when no approver changed anything. `fields` maps a field to its label and
 * how its values read.
 */
export async function changeSentence(
  flow: EditFlow,
  requestId: number,
  fields: Record<string, { label: string; format: (v: string | null) => string }>
): Promise<string | null> {
  const e = (await loadApprovalEdits(flow, [requestId])).get(requestId);
  if (!e) return null;
  const parts = Object.entries(fields).flatMap(([field, { label, format }]) => {
    const s = e[field];
    if (!s || s.original === s.latest) return [];
    return [`${label} ${format(s.latest)} (you asked ${format(s.original)})`];
  });
  return parts.length ? `approved with ${parts.join(', ')}` : null;
}

/** Who is acting, for the trail: "Admin for reporting manager" when an admin acts at the manager's step. */
export function stageLabelFor(request: Request, status: string | null | undefined, chainStage?: number | null): string {
  if (chainStage != null) return isAdminRequest(request) ? `Step ${chainStage} (admin)` : `Step ${chainStage}`;
  if (status === 'pending_manager') return isAdminRequest(request) ? 'Admin for reporting manager' : 'Reporting Manager';
  if (status === 'pending_hr') return 'HR';
  return 'Approver';
}

// ── Values ───────────────────────────────────────────────────────────────────

/** "HH:mm" (24 h) → minutes after midnight, or null when malformed. */
export function parseClock(hhmm: unknown): number | null {
  if (typeof hhmm !== 'string') return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  if (h > 23 || mi > 59) return null;
  return h * 60 + mi;
}

/** The wall-clock instant `minutes` after midnight of `date` (UTC fields = wall clock), `addDays` later. */
export function wallClockOn(date: Date, minutes: number, addDays = 0): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() + addDays, Math.floor(minutes / 60), minutes % 60));
}

/** A stored wall-clock instant as "YYYY-MM-DD HH:mm" — the trail's format for times. */
export function clockValue(d: Date | null | undefined): string | null {
  return d ? `${d.toISOString().slice(0, 10)} ${d.toISOString().slice(11, 16)}` : null;
}

/**
 * New in / out punches from an approver's "HH:mm" (undefined = keep, null = clear).
 * An out at or before the in lands on the next day only for a night shift (the
 * old out was already on a later date, or the in is after noon); otherwise it is
 * refused.
 */
export function editedPunchPair(
  date: Date,
  current: { inTime: Date | null; outTime: Date | null },
  sent: { inTime?: unknown; outTime?: unknown }
): { ok: true; inTime: Date | null; outTime: Date | null } | { ok: false; error: string } {
  const pick = (value: unknown, now: Date | null, label: string): Date | null | { error: string } => {
    if (value === undefined) return now;
    if (value === null || value === '') return null;
    const m = parseClock(value);
    if (m == null) return { error: `${label} must be a time like 09:30` };
    return wallClockOn(date, m);
  };
  const inTime = pick(sent.inTime, current.inTime, 'In');
  if (inTime && 'error' in inTime) return { ok: false, error: inTime.error };
  let outTime = pick(sent.outTime, current.outTime, 'Out');
  if (outTime && 'error' in outTime) return { ok: false, error: outTime.error };
  if (!inTime && !outTime) return { ok: false, error: 'Keep at least an in or an out time.' };
  if (inTime && outTime && sent.outTime !== undefined && outTime.getTime() <= inTime.getTime()) {
    const wasNextDay = current.outTime != null && current.outTime.toISOString().slice(0, 10) > date.toISOString().slice(0, 10);
    if (wasNextDay || inTime.getUTCHours() >= 12) outTime = new Date(outTime.getTime() + 86_400_000);
    else return { ok: false, error: 'Out time must be after the in time.' };
  }
  if (inTime && outTime && outTime.getTime() <= inTime.getTime()) return { ok: false, error: 'Out time must be after the in time.' };
  if (inTime && outTime && outTime.getTime() - inTime.getTime() > 24 * 3_600_000) return { ok: false, error: 'In and out cannot be more than 24 hours apart.' };
  return { ok: true, inTime: inTime as Date | null, outTime: outTime as Date | null };
}

/** Comp-off days an approver may credit. */
export const CREDIT_DAY_CHOICES = [0.5, 1, 1.5, 2] as const;
export const isCreditDays = (v: unknown): v is number => typeof v === 'number' && (CREDIT_DAY_CHOICES as readonly number[]).includes(v);
