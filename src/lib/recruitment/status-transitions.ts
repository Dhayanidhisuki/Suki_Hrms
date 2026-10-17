/**
 * Candidate stage transitions shared by the recruitment API routes.
 *
 * Every route that moves a candidate (call logged, interview scheduled or
 * evaluated, documents verified, selection proposed, offer generated/sent/
 * accepted, appointment, joining, conversion) goes through
 * `setCandidateStatus()` so the write, the activity-log entry and the
 * "status row must exist" guarantee live in one place.
 */

import type { Prisma, PrismaClient, RecruitmentStatus } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { findStatusDef } from './status-defs';

type Db = PrismaClient | Prisma.TransactionClient;

/**
 * Look up a status by code; if the master is missing it but the module
 * defines it, create the row. Returns null only for a code nobody defined.
 */
export async function ensureRecruitmentStatus(code: string, db: Db = prisma): Promise<RecruitmentStatus | null> {
  const existing = await db.recruitmentStatus.findUnique({ where: { statusCode: code } });
  if (existing) return existing;
  const def = findStatusDef(code);
  if (!def) return null;
  return db.recruitmentStatus.create({
    data: {
      statusCode: def.statusCode,
      statusName: def.statusName,
      stageCategory: def.stageCategory,
      sequence: def.sequence,
      isTerminal: def.isTerminal,
      color: def.color,
      description: def.description ?? null,
    },
  });
}

export interface StatusChangeOptions {
  /** Activity-log action text, e.g. "Interview passed — Level 1". */
  action: string;
  remarks?: string | null;
  performedById?: number | null;
  /** Skip the write (but still log) when the candidate is already there. */
  skipIfSame?: boolean;
}

/**
 * Move a candidate to `code`, logging from → to. Returns the new status row,
 * or null when the code is unknown (nothing written).
 */
export async function setCandidateStatus(
  candidateId: number,
  code: string,
  opts: StatusChangeOptions,
  db: Db = prisma,
): Promise<RecruitmentStatus | null> {
  const target = await ensureRecruitmentStatus(code, db);
  if (!target) return null;

  const candidate = await db.candidate.findUnique({
    where: { id: candidateId },
    select: { currentStatusId: true, currentStatus: { select: { statusCode: true } } },
  });
  const fromStatus = candidate?.currentStatus?.statusCode ?? null;

  if (!(opts.skipIfSame && candidate?.currentStatusId === target.id)) {
    await db.candidate.update({ where: { id: candidateId }, data: { currentStatusId: target.id } });
  }
  await db.candidateActivityLog.create({
    data: {
      candidateId,
      action: opts.action,
      fromStatus,
      toStatus: target.statusCode,
      remarks: opts.remarks ?? null,
      performedById: opts.performedById ?? null,
    },
  });
  return target;
}

/** Interview level code for "awaiting level N" — capped at the three seeded levels. */
export function interviewLevelCode(level: number): string {
  const n = Math.min(Math.max(level, 1), 3);
  return `INTERVIEW_LEVEL_${n}`;
}