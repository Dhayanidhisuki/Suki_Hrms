/**
 * Matrix-driven approval chains for recruitment requests (BRD masters §8).
 *
 * When a request is submitted (a Manpower Requisition, or an interview-result
 * override) the Recruitment Approval Matrix is evaluated for its context
 * (department, designation, employment type, salary/CTC) and one
 * RecruitmentApproval row is written per approval level. Levels run in order:
 * only the lowest level that is still Pending can be decided. A rejection at
 * any level ends the chain; optional (non-mandatory) levels left pending when
 * every mandatory level has approved are skipped.
 *
 * With no matching matrix rule a single fallback step is created that any
 * approver (other than the requester) may decide — so a request is never
 * silently auto-approved.
 */

import type { Prisma, PrismaClient, RecruitmentApproval } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import type { Actor } from './interview-rules';

type Db = PrismaClient | Prisma.TransactionClient;

export type EntityType = 'Requisition' | 'InterviewOverride' | 'Selection';

/**
 * Matrix `process` value used by each entity type. A Selection request is the
 * salary + offer approval in one chain (the OfferLetter proposal row).
 */
export const PROCESS_FOR: Record<EntityType, string> = {
  Requisition: 'Recruitment',
  InterviewOverride: 'Override',
  Selection: 'Selection',
};

export interface ChainContext {
  departmentId?: number | null;
  designationId?: number | null;
  employmentType?: string | null;
  /** Salary / CTC the matrix ranges are compared with. */
  amount?: number | null;
}

interface Step {
  matrixId: number | null;
  approvalLevel: number;
  sequence: number;
  approverType: string;
  approverId: number | null;
  mandatory: boolean;
  escalationDays: number | null;
}

/** Matrix rules that apply to the context, one per level (the most specific wins). */
export async function resolveSteps(process: string, ctx: ChainContext, db: Db = prisma): Promise<Step[]> {
  const rows = await db.recruitmentApprovalMatrix.findMany({
    where: { process, isActive: true, deletedAt: null },
    orderBy: [{ approvalLevel: 'asc' }, { sequence: 'asc' }],
  });

  const matches = rows.filter((r) => {
    if (r.departmentId != null && r.departmentId !== ctx.departmentId) return false;
    if (r.designationId != null && r.designationId !== ctx.designationId) return false;
    if (r.employmentType && r.employmentType !== ctx.employmentType) return false;
    const min = r.minSalary == null ? null : Number(r.minSalary);
    const max = r.maxSalary == null ? null : Number(r.maxSalary);
    if (min != null || max != null) {
      if (ctx.amount == null) return false; // a salary-ranged rule can't be tested without a salary
      if (min != null && ctx.amount < min) return false;
      if (max != null && ctx.amount > max) return false;
    }
    return true;
  });

  const specificity = (r: (typeof rows)[number]) =>
    (r.departmentId != null ? 1 : 0) + (r.designationId != null ? 1 : 0) + (r.employmentType ? 1 : 0) +
    (r.minSalary != null || r.maxSalary != null ? 1 : 0);

  const byLevel = new Map<number, (typeof rows)[number]>();
  for (const r of matches) {
    const cur = byLevel.get(r.approvalLevel);
    if (!cur || specificity(r) > specificity(cur)) byLevel.set(r.approvalLevel, r);
  }

  return [...byLevel.values()]
    .sort((a, b) => a.approvalLevel - b.approvalLevel)
    .map((r) => ({
      matrixId: r.id,
      approvalLevel: r.approvalLevel,
      sequence: r.sequence,
      approverType: r.approverType,
      approverId: r.approverId,
      mandatory: r.mandatory,
      escalationDays: r.escalationDays,
    }));
}

const addDays = (days: number | null) => (days ? new Date(Date.now() + days * 86_400_000) : null);

/** Writes a new round of approval steps for the entity. Returns the round number and step count. */
export async function startChain(
  db: Db,
  entityType: EntityType,
  entityId: number,
  ctx: ChainContext,
): Promise<{ round: number; steps: number; fallback: boolean }> {
  const process = PROCESS_FOR[entityType];
  let steps = await resolveSteps(process, ctx, db);
  const fallback = steps.length === 0;
  if (fallback) {
    steps = [{ matrixId: null, approvalLevel: 1, sequence: 1, approverType: 'Role', approverId: null, mandatory: true, escalationDays: null }];
  }

  const last = await db.recruitmentApproval.aggregate({ where: { entityType, entityId }, _max: { round: true } });
  const round = (last._max.round ?? 0) + 1;
  const firstLevel = Math.min(...steps.map((s) => s.approvalLevel));

  for (const s of steps) {
    await db.recruitmentApproval.create({
      data: {
        entityType,
        entityId,
        round,
        process,
        matrixId: s.matrixId,
        approvalLevel: s.approvalLevel,
        sequence: s.sequence,
        approverType: s.approverType,
        approverId: s.approverId,
        mandatory: s.mandatory,
        escalationDays: s.escalationDays,
        dueAt: s.approvalLevel === firstLevel ? addDays(s.escalationDays) : null,
      },
    });
  }
  return { round, steps: steps.length, fallback };
}

/** The latest round's steps for an entity, in level order. */
export async function latestChain(entityType: EntityType, entityId: number, db: Db = prisma): Promise<RecruitmentApproval[]> {
  const last = await db.recruitmentApproval.aggregate({ where: { entityType, entityId }, _max: { round: true } });
  if (!last._max.round) return [];
  return db.recruitmentApproval.findMany({
    where: { entityType, entityId, round: last._max.round },
    orderBy: [{ approvalLevel: 'asc' }, { sequence: 'asc' }],
  });
}

/** The step that is waiting for a decision right now (lowest Pending level), if any. */
export function activeStep(chain: RecruitmentApproval[]): RecruitmentApproval | null {
  return chain.find((s) => s.status === 'Pending') ?? null;
}

export class ApprovalError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

/** Can this user decide the step? (Requesters never approve their own request.) */
export function canDecide(step: RecruitmentApproval, actor: Actor, requesterUserId: number | null): boolean {
  if (actor.isSuperAdmin || actor.isRecruitmentAdmin) return true;
  if (requesterUserId && actor.userId === requesterUserId) return false;
  if (step.approverType === 'Employee' && step.approverId) return actor.employeeId === step.approverId;
  // Role / Position rules (and the no-rule fallback) have no per-person identifier in the matrix.
  return true;
}

export type ChainState = 'InProgress' | 'Approved' | 'Rejected';

/**
 * Records a decision on the active step and reports where the chain stands.
 * Throws ApprovalError when the step is not the active one or the actor may not decide it.
 */
export async function decideStep(
  db: Db,
  approvalId: number,
  decision: 'Approved' | 'Rejected',
  actor: Actor,
  remarks: string | null,
  requesterUserId: number | null,
): Promise<{ entityType: string; entityId: number; state: ChainState; step: RecruitmentApproval }> {
  const step = await db.recruitmentApproval.findUnique({ where: { id: approvalId } });
  if (!step) throw new ApprovalError('Approval step not found', 404);

  const chain = await latestChain(step.entityType as EntityType, step.entityId, db);
  if (step.round !== chain[0]?.round) throw new ApprovalError('This approval round is no longer current.', 409);
  const active = activeStep(chain);
  if (!active || active.id !== step.id) throw new ApprovalError('This step is not awaiting a decision (an earlier level must be decided first).', 409);
  if (!canDecide(step, actor, requesterUserId)) {
    throw new ApprovalError(
      requesterUserId && actor.userId === requesterUserId ? 'You cannot approve your own request.' : 'You are not the approver for this step.',
      403,
    );
  }
  if (decision === 'Rejected' && !remarks?.trim()) throw new ApprovalError('A reason is required when rejecting.');

  const decided = await db.recruitmentApproval.update({
    where: { id: step.id },
    data: { status: decision, decidedByUserId: actor.userId, decidedAt: new Date(), remarks: remarks?.trim() || null },
  });

  if (decision === 'Rejected') {
    await db.recruitmentApproval.updateMany({
      where: { entityType: step.entityType, entityId: step.entityId, round: step.round, status: 'Pending' },
      data: { status: 'Skipped' },
    });
    return { entityType: step.entityType, entityId: step.entityId, state: 'Rejected', step: decided };
  }

  // An Admin's approval settles every level at once.
  if (actor.isRecruitmentAdmin) {
    await db.recruitmentApproval.updateMany({
      where: { entityType: step.entityType, entityId: step.entityId, round: step.round, status: 'Pending' },
      data: { status: 'Approved', decidedByUserId: actor.userId, decidedAt: new Date(), remarks: 'Approved by Admin' },
    });
    return { entityType: step.entityType, entityId: step.entityId, state: 'Approved', step: decided };
  }

  const remaining = (await latestChain(step.entityType as EntityType, step.entityId, db)).filter((s) => s.status === 'Pending');
  if (remaining.some((s) => s.mandatory)) {
    // Open the next level's SLA clock.
    const next = remaining[0];
    if (next.escalationDays) {
      await db.recruitmentApproval.update({ where: { id: next.id }, data: { dueAt: addDays(next.escalationDays) } });
    }
    return { entityType: step.entityType, entityId: step.entityId, state: 'InProgress', step: decided };
  }
  if (remaining.length) {
    await db.recruitmentApproval.updateMany({
      where: { id: { in: remaining.map((s) => s.id) } },
      data: { status: 'Skipped' },
    });
  }
  return { entityType: step.entityType, entityId: step.entityId, state: 'Approved', step: decided };
}
