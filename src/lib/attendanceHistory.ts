/**
 * Change history for DailyAttendance.
 *
 * Both write paths — the manual Daily Attendance route and the biometric
 * import conversion — go through upsertDailyAttendanceWithHistory instead of
 * calling prisma.dailyAttendance.upsert directly, so an overwrite can never
 * silently destroy what was there: the superseded values are snapshotted
 * into DailyAttendanceHistory first.
 *
 * Nothing is recorded when a write doesn't actually change anything — a
 * biometric re-import of unchanged data (which happens routinely, since
 * imports are idempotent and get re-run) leaves no history noise behind.
 */

import type { Prisma, PrismaClient } from '@prisma/client';
import { chainStart } from './approvalChainEngine';
import { computeLomMinutes } from './attendanceCalc';
import { compOffCandidateFor } from './compOffCandidate';
import { settlePermissionUsage } from './permissionUsage';

type Db = PrismaClient | Prisma.TransactionClient;

/** The mutable fields a write may change. */
export interface DailyAttendanceValues {
  status?: string;
  inTime?: Date | null;
  outTime?: Date | null;
  workingMinutes?: number;
  lateMinutes?: number;
  earlyOutMinutes?: number;
  otMinutesCalculated?: number;
  otMinutesApproved?: number | null;
  otApprovalStatus?: string | null;
  /** Masters > Approval Chain stage (null = built-in Manager -> HR). */
  otApprovalStage?: number | null;
  otSettlementType?: string | null;
  otManagerActionByUserId?: number | null;
  otManagerActionAt?: Date | null;
  otHrActionByUserId?: number | null;
  otHrActionAt?: Date | null;
  lomApprovalStatus?: string | null;
  /** Masters > Approval Chain stage for LOM (null = built-in single HR step). */
  lomApprovalStage?: number | null;
  permissionOverrideMinutes?: number | null;
  metricsManual?: boolean;
  isWeeklyOffWorked?: boolean;
  isHolidayWorked?: boolean;
  source?: string;
  remarks?: string | null;
  shiftMasterId?: number | null;
  // Leave core (2026-09-25) — see prisma/schema.prisma DailyAttendance.
  leaveApplicationId?: number | null;
  leaveDayKind?: string | null;
  leaveConflictInTime?: Date | null;
  leaveConflictOutTime?: Date | null;
  leaveConflictSource?: string | null;
  leaveConflictDecision?: string | null;
  leaveConflictDecidedAt?: Date | null;
  leaveConflictDecidedByUserId?: number | null;
  // App-merge phase — endpoint attribution + GPS. GPS fields follow the
  // punch that won the endpoint; a write that replaces an endpoint must
  // pass the new coordinates (or null) explicitly.
  inLatitude?: number | null;
  inLongitude?: number | null;
  outLatitude?: number | null;
  outLongitude?: number | null;
  inSource?: string | null;
  outSource?: string | null;
  inSourceRef?: string | null;
  outSourceRef?: string | null;
}

/** Behaviour switches for the sync/merge writers (manual callers don't pass this). */
export interface UpsertOptions {
  /**
   * When true, the auto-queue logic never resets an already-decided OT or
   * LOM approval ('approved'/'rejected') back to pending — the merge
   * service checks this before writing, and this guard is the backstop.
   */
  preserveDecidedApprovals?: boolean;
}

function sameTime(a: Date | null | undefined, b: Date | null | undefined) {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return a.getTime() === b.getTime();
}

/**
 * True when `next` would leave every field of `current` as it already is —
 * fields the caller didn't supply are ignored, not treated as "clear it".
 */
function isUnchanged(
  current: {
    status: string;
    inTime: Date | null;
    outTime: Date | null;
    workingMinutes: number;
    lateMinutes: number;
    earlyOutMinutes: number;
    otMinutesCalculated: number;
    otMinutesApproved: number | null;
    otApprovalStatus: string | null;
    otApprovalStage: number | null;
    lomApprovalStatus: string | null;
    lomApprovalStage: number | null;
    permissionOverrideMinutes: number | null;
    metricsManual: boolean;
    isWeeklyOffWorked: boolean;
    isHolidayWorked: boolean;
    source: string;
    remarks: string | null;
    shiftMasterId: number | null;
    leaveApplicationId: number | null;
    leaveDayKind: string | null;
    leaveConflictInTime: Date | null;
    leaveConflictOutTime: Date | null;
    leaveConflictSource: string | null;
    leaveConflictDecision: string | null;
    leaveConflictDecidedAt: Date | null;
    leaveConflictDecidedByUserId: number | null;
    inLatitude: number | null;
    inLongitude: number | null;
    outLatitude: number | null;
    outLongitude: number | null;
    inSource: string | null;
    outSource: string | null;
    inSourceRef: string | null;
    outSourceRef: string | null;
  },
  next: DailyAttendanceValues
) {
  if (next.status !== undefined && next.status !== current.status) return false;
  if (next.inTime !== undefined && !sameTime(next.inTime, current.inTime)) return false;
  if (next.outTime !== undefined && !sameTime(next.outTime, current.outTime)) return false;
  if (next.workingMinutes !== undefined && next.workingMinutes !== current.workingMinutes) return false;
  if (next.lateMinutes !== undefined && next.lateMinutes !== current.lateMinutes) return false;
  if (next.earlyOutMinutes !== undefined && next.earlyOutMinutes !== current.earlyOutMinutes) return false;
  if (next.otMinutesCalculated !== undefined && next.otMinutesCalculated !== current.otMinutesCalculated) return false;
  if (next.otMinutesApproved !== undefined && next.otMinutesApproved !== current.otMinutesApproved) return false;
  if (next.otApprovalStatus !== undefined && next.otApprovalStatus !== current.otApprovalStatus) return false;
  if (next.otApprovalStage !== undefined && next.otApprovalStage !== current.otApprovalStage) return false;
  if (next.lomApprovalStatus !== undefined && next.lomApprovalStatus !== current.lomApprovalStatus) return false;
  if (next.lomApprovalStage !== undefined && next.lomApprovalStage !== current.lomApprovalStage) return false;
  if (next.permissionOverrideMinutes !== undefined && next.permissionOverrideMinutes !== current.permissionOverrideMinutes) return false;
  if (next.metricsManual !== undefined && next.metricsManual !== current.metricsManual) return false;
  if (next.isWeeklyOffWorked !== undefined && next.isWeeklyOffWorked !== current.isWeeklyOffWorked) return false;
  if (next.isHolidayWorked !== undefined && next.isHolidayWorked !== current.isHolidayWorked) return false;
  if (next.source !== undefined && next.source !== current.source) return false;
  if (next.remarks !== undefined && next.remarks !== current.remarks) return false;
  if (next.shiftMasterId !== undefined && next.shiftMasterId !== current.shiftMasterId) return false;
  if (next.leaveApplicationId !== undefined && next.leaveApplicationId !== current.leaveApplicationId) return false;
  if (next.leaveDayKind !== undefined && next.leaveDayKind !== current.leaveDayKind) return false;
  if (next.leaveConflictInTime !== undefined && !sameTime(next.leaveConflictInTime, current.leaveConflictInTime)) return false;
  if (next.leaveConflictOutTime !== undefined && !sameTime(next.leaveConflictOutTime, current.leaveConflictOutTime)) return false;
  if (next.leaveConflictSource !== undefined && next.leaveConflictSource !== current.leaveConflictSource) return false;
  if (next.leaveConflictDecision !== undefined && next.leaveConflictDecision !== current.leaveConflictDecision) return false;
  if (next.leaveConflictDecidedAt !== undefined && !sameTime(next.leaveConflictDecidedAt, current.leaveConflictDecidedAt)) return false;
  if (next.leaveConflictDecidedByUserId !== undefined && next.leaveConflictDecidedByUserId !== current.leaveConflictDecidedByUserId) return false;
  if (next.inLatitude !== undefined && next.inLatitude !== current.inLatitude) return false;
  if (next.inLongitude !== undefined && next.inLongitude !== current.inLongitude) return false;
  if (next.outLatitude !== undefined && next.outLatitude !== current.outLatitude) return false;
  if (next.outLongitude !== undefined && next.outLongitude !== current.outLongitude) return false;
  if (next.inSource !== undefined && next.inSource !== current.inSource) return false;
  if (next.outSource !== undefined && next.outSource !== current.outSource) return false;
  if (next.inSourceRef !== undefined && next.inSourceRef !== current.inSourceRef) return false;
  if (next.outSourceRef !== undefined && next.outSourceRef !== current.outSourceRef) return false;
  return true;
}

export interface UpsertResult {
  /** 'created' — no prior row; 'updated' — prior values snapshotted to history; 'unchanged' — nothing written. */
  outcome: 'created' | 'updated' | 'unchanged';
}

/** Statuses only a person (approval / manual entry) ever writes — never the device. */
const HUMAN_DECIDED_STATUSES = new Set(['Leave', 'OnDuty']);

/**
 * Should an ingestion write (device sync / file import) leave this row alone?
 *
 * A row with source 'manual' was written by a person: the Daily Attendance
 * screen, a mispunch correction, or a leave / on-duty / WFH approval. The
 * device re-reporting the same day is not new information about that
 * decision, so a 'biometric' write must not undo it. Until 2026-09-25 the
 * 8-hourly sync (2-day look-back) did exactly that — see
 * docs/TIME_OFFICE_FLOW_AUDIT_2026-09-25.md A1.
 *
 * A human-uploaded MANUAL file (incoming 'manual') is itself a human act and
 * may overwrite a manual row, but never an approved Leave / OnDuty day.
 */
export function isProtectedFromDeviceOverwrite(
  existing: { source: string; status: string; leaveApplicationId?: number | null },
  incomingSource: 'biometric' | 'manual'
): boolean {
  if (HUMAN_DECIDED_STATUSES.has(existing.status)) return true;
  // A day written by a leave approval (full, half, or sandwiched LOP) is a
  // decision, whatever its status string says. Callers that want to MERGE
  // punches into a half-day leave, or record a conflict on a full-day one,
  // check leaveDayKind themselves before asking this.
  if (existing.leaveApplicationId != null) return true;
  return incomingSource === 'biometric' && existing.source === 'manual';
}

/**
 * A punch arrived on an approved leave day. Store it on the row for HR to
 * decide (/approvals/workforce/leave-conflicts) — never applied silently.
 * Returns true when a NEW conflict was recorded (caller notifies HR), false
 * when the same punch pair was already stored, decided or not, so an
 * 8-hourly re-sync never re-flags or re-notifies the same evidence. A
 * genuinely different pair replaces the stored one and clears the decision.
 */
export async function recordLeaveConflict(
  db: Db,
  row: { id: number; leaveConflictInTime: Date | null; leaveConflictOutTime: Date | null },
  incoming: { inTime: Date | null; outTime: Date | null; source: 'biometric' | 'manual' }
): Promise<boolean> {
  if (!incoming.inTime && !incoming.outTime) return false;
  if (sameTime(row.leaveConflictInTime, incoming.inTime) && sameTime(row.leaveConflictOutTime, incoming.outTime)) return false;
  await db.dailyAttendance.update({
    where: { id: row.id },
    data: {
      leaveConflictInTime: incoming.inTime,
      leaveConflictOutTime: incoming.outTime,
      leaveConflictSource: incoming.source,
      leaveConflictDecision: null,
      leaveConflictDecidedAt: null,
      leaveConflictDecidedByUserId: null,
    },
  });
  return true;
}

/**
 * Upserts one DailyAttendance row, snapshotting the previous values into
 * DailyAttendanceHistory whenever an existing row is actually changed.
 *
 * `changedBySource` records what caused the change ('manual' | 'biometric'),
 * which is not necessarily the same as the row's own `source` field.
 */
/** Current JobInfo.overtimeAllowed for one employee — the per-employee OT eligibility flag (BRD: "OT applicable... as per employee basis"). */
async function resolveOtEligibility(db: Db, employeeId: number): Promise<boolean> {
  const jobInfo = await db.jobInfo.findFirst({ where: { employeeId, effectiveTo: null }, select: { overtimeAllowed: true } });
  return jobInfo?.overtimeAllowed ?? false;
}

/**
 * LOM minutes that decide whether a day goes to the LOM approval queue: the
 * shared computeLomMinutes rule (shift grace, late covered by staying back
 * after the shift end, daily cap). Approved permission is left out on purpose
 * — permission can still be cancelled, and an approver's default already nets
 * it — so a permission-covered day still queues and approves at 0.
 */
async function lomToQueue(
  db: Db,
  companyId: number | null,
  shiftMasterId: number | null,
  lateMinutes: number,
  earlyOutMinutes: number,
  workedMinutes: number
): Promise<number> {
  const [shift, lomConfig] = await Promise.all([
    shiftMasterId != null
      ? db.shiftMaster.findUnique({ where: { id: shiftMasterId }, select: { startTime: true, endTime: true, graceMinutes: true } })
      : Promise.resolve(null),
    companyId != null
      ? db.lomConfig.findUnique({ where: { companyId }, select: { graceMinutesExempt: true, dailyLomCap: true } })
      : Promise.resolve(null),
  ]);
  return computeLomMinutes(lateMinutes, earlyOutMinutes, shift, lomConfig, 0, workedMinutes);
}

export async function upsertDailyAttendanceWithHistory(
  db: Db,
  employeeId: number,
  date: Date,
  values: DailyAttendanceValues,
  actor: { userId: number | null; changedBySource: string },
  opts: UpsertOptions = {}
): Promise<UpsertResult> {
  try {
    return await upsertDailyAttendanceOnce(db, employeeId, date, values, actor, opts);
  } catch (err) {
    // Two writers (device sync, a second Finalize click) can both see "no row" and both insert:
    // the loser hits the unique (employee, date) key. Run again — the row now exists, so it updates.
    // Not inside a transaction: a failed statement there has already aborted it.
    const isDuplicate = (err as { code?: string } | null)?.code === 'P2002';
    if (!isDuplicate || !('$transaction' in db)) throw err;
    return upsertDailyAttendanceOnce(db, employeeId, date, values, actor, opts);
  }
}

async function upsertDailyAttendanceOnce(
  db: Db,
  employeeId: number,
  date: Date,
  values: DailyAttendanceValues,
  actor: { userId: number | null; changedBySource: string },
  opts: UpsertOptions = {}
): Promise<UpsertResult> {
  const existing = await db.dailyAttendance.findUnique({
    where: { employeeId_date: { employeeId, date } },
  });

  // An OT/LOM decision a human already made ('approved'/'rejected') is never
  // reopened by an automatic sync write. The merge service skips such days
  // before it gets here; this is the backstop for any automatic writer that
  // reaches this helper directly. Pending queues are unaffected — a changed
  // punch re-pends them exactly as before.
  // An OT approval an Admin revoked is final (2026-12-02): no writer re-queues it.
  const otDecided =
    existing?.otApprovalStatus === 'revoked' ||
    Boolean(opts.preserveDecidedApprovals && existing && ['approved', 'rejected'].includes(existing.otApprovalStatus ?? ''));
  // An LOM approval an Admin revoked is final (2026-12-02): no writer re-queues it.
  const lomDecided =
    existing?.lomApprovalStatus === 'revoked' ||
    Boolean(opts.preserveDecidedApprovals && existing && ['approved', 'rejected'].includes(existing.lomApprovalStatus ?? ''));

  // Auto-queue OT for approval the moment a write gives a day real OT
  // minutes — the OT Approval workflow (src/app/api/workforce/attendance/ot)
  // reads otApprovalStatus='pending_manager' as its queue, so every writer
  // that ever sets otMinutesCalculated (biometric sync, manual entry,
  // mispunch approval) needs to land there without each one re-implementing
  // this. The OT approval route itself passes otApprovalStatus explicitly
  // (its own decision) — that's the only case this must NOT override, hence
  // the `=== undefined` guard. Employees without JobInfo.overtimeAllowed
  // never queue at all: their calculated OT is informational only.
  //
  // Re-queue ONLY when the calculated minutes actually change. The device
  // sync re-writes the same day every 8 hours; until 2026-09-25 each pass
  // reset an approved day back to pending_manager and nulled the approved
  // minutes (audit A2). Same minutes = same evidence = same decision.
  let resolvedValues = values;
  if (values.otApprovalStatus === undefined && values.otMinutesCalculated !== undefined && !otDecided) {
    const otMinutesChanged = !existing || existing.otMinutesCalculated !== values.otMinutesCalculated;
    if (otMinutesChanged) {
      const otEligible = values.otMinutesCalculated > 0 && (await resolveOtEligibility(db, employeeId));
      // Masters > Approval Chain: with OT approvers set, the day starts at Approver 1.
      let chain: { stage: number; status: string } | null = null;
      if (otEligible) {
        const companyId = (await db.employee.findUnique({ where: { id: employeeId }, select: { companyId: true } }))?.companyId;
        if (companyId) chain = await chainStart(companyId, 'OT', employeeId, db);
      }
      resolvedValues = {
        ...values,
        otApprovalStatus: otEligible ? chain?.status ?? 'pending_manager' : null,
        otApprovalStage: otEligible ? chain?.stage ?? null : null,
        otMinutesApproved: null,
      };
    }
  }

  // Comp-off candidates: an employee who is NOT OT-eligible never accrues OT
  // minutes, so weekly-off / holiday work would never reach the OT approval
  // queue and could never be settled as comp-off. Queue such a day (0 OT
  // minutes — HR can only settle it as comp-off) when it meets the Comp-Off
  // Policy. Skipped when the writer is itself an OT decision, and for a day a
  // human already decided. Cheap pre-check first: this runs on every sync write.
  const existingPending = (existing?.otApprovalStatus ?? '').startsWith('pending');
  const existingDecided = ['approved', 'rejected', 'revoked'].includes(existing?.otApprovalStatus ?? '');
  if (
    values.otApprovalStatus === undefined &&
    !existingDecided &&
    (values.workingMinutes !== undefined || values.isWeeklyOffWorked !== undefined || values.isHolidayWorked !== undefined)
  ) {
    const day = {
      status: values.status ?? existing?.status ?? 'Absent',
      workingMinutes: values.workingMinutes ?? existing?.workingMinutes ?? 0,
      isWeeklyOffWorked: values.isWeeklyOffWorked ?? existing?.isWeeklyOffWorked ?? false,
      isHolidayWorked: values.isHolidayWorked ?? existing?.isHolidayWorked ?? false,
    };
    if (day.isWeeklyOffWorked || day.isHolidayWorked || existingPending) {
      const { otEligible, candidate } = await compOffCandidateFor(db, employeeId, day, date);
      if (candidate) {
        if (existingPending) {
          // Already queued — keep its stage so a re-sync never restarts a manager's approval.
          resolvedValues = { ...resolvedValues, otApprovalStatus: existing!.otApprovalStatus, otApprovalStage: existing!.otApprovalStage };
        } else {
          const companyId = (await db.employee.findUnique({ where: { id: employeeId }, select: { companyId: true } }))?.companyId;
          const chain = companyId ? await chainStart(companyId, 'OT', employeeId, db) : null;
          resolvedValues = {
            ...resolvedValues,
            otApprovalStatus: chain?.status ?? 'pending_manager',
            otApprovalStage: chain?.stage ?? null,
            otMinutesApproved: null,
          };
        }
      } else if (!otEligible && existingPending) {
        // No longer qualifies (punches edited, shorter day, policy changed) — take it off the queue.
        resolvedValues = { ...resolvedValues, otApprovalStatus: null, otApprovalStage: null, otMinutesApproved: null };
      }
    }
  }

  // Auto-queue LOM for approval when late/early-out minutes are written.
  // The LOM Approval workflow reads lomApprovalStatus='pending' as its
  // queue. Only queue when the writer doesn't explicitly set
  // lomApprovalStatus (the LOM approval route sets it explicitly) AND the
  // patch actually carries late/early-out minutes that DIFFER from what is
  // stored. Writers that touch other fields only (OT approve, leave cancel)
  // must leave the key absent so HR's existing approved/rejected decision
  // in the DB persists — previously they got 0 + 0 = 0 → status reset to
  // null, and payroll's fallback then deducted rejected minutes.
  //
  // A day is queued only when it has LOM to deduct by the shared rule
  // (lomToQueue: grace, late covered by staying back after the shift end,
  // daily cap) — not on raw late + early-out, which queued days the mail and
  // payroll already count as 0. Because staying back changes that answer, a
  // change to worked minutes or shift (the out-punch arriving) re-checks an
  // undecided day too; it never touches an approved/rejected one.
  const carriesLomMinutes = 'lateMinutes' in values || 'earlyOutMinutes' in values;
  const carriesWorkedTime = 'workingMinutes' in values || 'shiftMasterId' in values;
  const existingLomDecided = ['approved', 'rejected', 'revoked'].includes(existing?.lomApprovalStatus ?? '');
  if (
    resolvedValues.lomApprovalStatus === undefined &&
    !lomDecided &&
    (carriesLomMinutes || (carriesWorkedTime && existing && !existingLomDecided))
  ) {
    const nextLate = resolvedValues.lateMinutes ?? existing?.lateMinutes ?? 0;
    const nextEarly = resolvedValues.earlyOutMinutes ?? existing?.earlyOutMinutes ?? 0;
    const nextWorked = resolvedValues.workingMinutes ?? existing?.workingMinutes ?? 0;
    const nextShiftId = 'shiftMasterId' in resolvedValues ? resolvedValues.shiftMasterId ?? null : existing?.shiftMasterId ?? null;
    const lomChanged = !existing || existing.lateMinutes !== nextLate || existing.earlyOutMinutes !== nextEarly;
    const workedChanged = !!existing && !existingLomDecided && (existing.workingMinutes !== nextWorked || existing.shiftMasterId !== nextShiftId);
    if (lomChanged || workedChanged) {
      const companyId =
        nextLate + nextEarly > 0
          ? (await db.employee.findUnique({ where: { id: employeeId }, select: { companyId: true } }))?.companyId ?? null
          : null;
      const lomPending = nextLate + nextEarly > 0 && (await lomToQueue(db, companyId, nextShiftId, nextLate, nextEarly, nextWorked)) > 0;
      if (lomPending && !lomChanged && existing?.lomApprovalStatus === 'pending') {
        // Still owed and already queued — keep its stage so a re-sync never restarts an approver's turn.
      } else {
        // Masters > Approval Chain: with LOM approvers set, the day starts at Approver 1.
        let lomChain: { stage: number } | null = null;
        if (lomPending && companyId) lomChain = await chainStart(companyId, 'LOM', employeeId, db);
        resolvedValues = { ...resolvedValues, lomApprovalStatus: lomPending ? 'pending' : null, lomApprovalStage: lomPending ? lomChain?.stage ?? null : null };
      }
    }
  }

  if (!existing) {
    await db.dailyAttendance.create({
      data: {
        employeeId,
        date,
        status: resolvedValues.status ?? 'Absent',
        inTime: resolvedValues.inTime ?? null,
        outTime: resolvedValues.outTime ?? null,
        workingMinutes: resolvedValues.workingMinutes ?? 0,
        lateMinutes: resolvedValues.lateMinutes ?? 0,
        earlyOutMinutes: resolvedValues.earlyOutMinutes ?? 0,
        otMinutesCalculated: resolvedValues.otMinutesCalculated ?? 0,
        otMinutesApproved: resolvedValues.otMinutesApproved ?? null,
        otApprovalStatus: resolvedValues.otApprovalStatus ?? null,
        otApprovalStage: resolvedValues.otApprovalStage ?? null,
        lomApprovalStatus: resolvedValues.lomApprovalStatus ?? null,
        lomApprovalStage: resolvedValues.lomApprovalStage ?? null,
        permissionOverrideMinutes: resolvedValues.permissionOverrideMinutes ?? null,
        metricsManual: resolvedValues.metricsManual ?? false,
        isWeeklyOffWorked: resolvedValues.isWeeklyOffWorked ?? false,
        isHolidayWorked: resolvedValues.isHolidayWorked ?? false,
        source: resolvedValues.source ?? 'manual',
        remarks: resolvedValues.remarks ?? null,
        shiftMasterId: resolvedValues.shiftMasterId ?? null,
        leaveApplicationId: resolvedValues.leaveApplicationId ?? null,
        leaveDayKind: resolvedValues.leaveDayKind ?? null,
        leaveConflictInTime: resolvedValues.leaveConflictInTime ?? null,
        leaveConflictOutTime: resolvedValues.leaveConflictOutTime ?? null,
        leaveConflictSource: resolvedValues.leaveConflictSource ?? null,
        leaveConflictDecision: resolvedValues.leaveConflictDecision ?? null,
        leaveConflictDecidedAt: resolvedValues.leaveConflictDecidedAt ?? null,
        leaveConflictDecidedByUserId: resolvedValues.leaveConflictDecidedByUserId ?? null,
        inLatitude: resolvedValues.inLatitude ?? null,
        inLongitude: resolvedValues.inLongitude ?? null,
        outLatitude: resolvedValues.outLatitude ?? null,
        outLongitude: resolvedValues.outLongitude ?? null,
        inSource: resolvedValues.inSource ?? null,
        outSource: resolvedValues.outSource ?? null,
        inSourceRef: resolvedValues.inSourceRef ?? null,
        outSourceRef: resolvedValues.outSourceRef ?? null,
        createdByUserId: actor.userId,
      },
    });
    // The day's approved permission gives back what the punches show wasn't needed.
    await settlePermissionUsage(db, employeeId, date);
    return { outcome: 'created' };
  }

  const dataUnchanged = isUnchanged(existing, resolvedValues);
  if (dataUnchanged) return { outcome: 'unchanged' };

  // Snapshot first, then overwrite — so the prior values survive even if the
  // update below is what someone later needs to undo.
  await db.dailyAttendanceHistory.create({
    data: {
      employeeId,
      date,
      status: existing.status,
      inTime: existing.inTime,
      outTime: existing.outTime,
      workingMinutes: existing.workingMinutes,
      lateMinutes: existing.lateMinutes,
      earlyOutMinutes: existing.earlyOutMinutes,
      otMinutesCalculated: existing.otMinutesCalculated,
      otMinutesApproved: existing.otMinutesApproved,
      otApprovalStatus: existing.otApprovalStatus,
      isWeeklyOffWorked: existing.isWeeklyOffWorked,
      isHolidayWorked: existing.isHolidayWorked,
      source: existing.source,
      remarks: existing.remarks,
      leaveApplicationId: existing.leaveApplicationId,
      inLatitude: existing.inLatitude,
      inLongitude: existing.inLongitude,
      outLatitude: existing.outLatitude,
      outLongitude: existing.outLongitude,
      inSource: existing.inSource,
      outSource: existing.outSource,
      inSourceRef: existing.inSourceRef,
      outSourceRef: existing.outSourceRef,
      changedByUserId: actor.userId,
      changedBySource: actor.changedBySource,
    },
  });

  await db.dailyAttendance.update({
    where: { employeeId_date: { employeeId, date } },
    data: {
      ...resolvedValues,
      updatedByUserId: actor.userId,
    },
  });

  // A changed punch re-settles the day's approved permission.
  await settlePermissionUsage(db, employeeId, date);
  return { outcome: 'updated' };
}

/**
 * Re-run the comp-off queue check for a day whose punches did not change but
 * whose qualifying hours did — e.g. a permission approved after the day was
 * written (approved permission counts toward the comp-off minimum). Re-writes
 * the day's own weekly-off / holiday flags, which makes the upsert above
 * re-evaluate and queue (or un-queue) it; nothing else on the row changes.
 * A day already approved or rejected is left alone.
 */
export async function recheckCompOffQueue(db: Db, employeeId: number, date: Date, actor: { userId: number | null; changedBySource: string }): Promise<UpsertResult> {
  const row = await db.dailyAttendance.findUnique({
    where: { employeeId_date: { employeeId, date } },
    select: { isWeeklyOffWorked: true, isHolidayWorked: true },
  });
  if (!row || (!row.isWeeklyOffWorked && !row.isHolidayWorked)) return { outcome: 'unchanged' };
  return upsertDailyAttendanceWithHistory(db, employeeId, date, { isWeeklyOffWorked: row.isWeeklyOffWorked, isHolidayWorked: row.isHolidayWorked }, actor);
}
