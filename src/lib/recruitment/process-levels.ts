/**
 * Levels inside an Interview Process are numbered (Level 1 … N) rather than
 * picked from a Levels master. Behind the scenes each number maps to a shared
 * Level record with the code LEVEL_<n> — created the first time a process
 * needs it and reused afterwards — so scheduling, panels, criteria and scoring
 * (which all hang off Level records) keep working unchanged.
 */

import type { Prisma, PrismaClient } from '@prisma/client';

type Db = PrismaClient | Prisma.TransactionClient;

/** The Level record for "Level n" (creating or reviving it if needed). */
export async function ensureNumberedLevel(db: Db, levelNo: number, interviewTypeId: number): Promise<number> {
  const code = `LEVEL_${levelNo}`;
  const existing = await db.interviewLevel.findUnique({ where: { levelCode: code } });
  if (existing) {
    if (existing.deletedAt !== null || !existing.isActive) {
      await db.interviewLevel.update({ where: { id: existing.id }, data: { deletedAt: null, isActive: true } });
    }
    return existing.id;
  }
  const created = await db.interviewLevel.create({
    data: {
      levelCode: code,
      levelName: `Level ${levelNo}`,
      sequenceNo: levelNo,
      interviewTypeId,
      mandatory: true,
      autoProgressNext: true,
    },
  });
  return created.id;
}

export interface IncomingProcessLevel {
  interviewLevelId?: number;
  levelNo?: number;
  interviewTypeId: number;
}

/** interviewLevelId for a row: the one it already has, else the numbered Level it names. */
export async function resolveLevelId(db: Db, row: IncomingProcessLevel): Promise<number> {
  if (row.interviewLevelId) return row.interviewLevelId;
  if (!row.levelNo) throw new Error('Each level needs a level number.');
  return ensureNumberedLevel(db, row.levelNo, row.interviewTypeId);
}
