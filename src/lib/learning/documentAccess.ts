/**
 * Which training documents a login may open.
 *
 * HR side: every document of the company (the document's role limit still
 * applies). An ESS-only login: documents addressed to the employee, plus the
 * materials and policies of their own trainings and the policies that are not
 * tied to anything. Attendance sheets, invoices and POs stay with HR.
 */

import type { NextRequest } from 'next/server';
import { prisma } from '@/lib/prisma';
import { callerEmployeeId, isLearningHrSide } from '@/lib/learning/shared';
import type { PlatformActor } from '@/lib/platform/contracts';

export interface ScopedDocument {
  docType: string;
  employeeId: number | null;
  trainingScheduleId: number | null;
  trainingProgramId: number | null;
}

/** The types an employee may read when the document is not addressed to them. */
const SHARED_TYPES = ['MATERIAL', 'POLICY'];

export function mayReadDocument(
  doc: ScopedDocument,
  own: { employeeId: number; scheduleIds: Set<number>; programIds: Set<number> },
): boolean {
  if (doc.employeeId != null) return doc.employeeId === own.employeeId;
  if (!SHARED_TYPES.includes(doc.docType)) return false;
  if (doc.trainingScheduleId != null) return own.scheduleIds.has(doc.trainingScheduleId);
  if (doc.trainingProgramId != null) return own.programIds.has(doc.trainingProgramId);
  return doc.docType === 'POLICY';
}

/**
 * A filter for the caller. `ownOnly` narrows an HR-side login to its own
 * documents too (the My Trainings screen).
 */
export async function documentFilterFor(
  request: NextRequest,
  companyId: number,
  actor: PlatformActor,
  ownOnly = false,
): Promise<(doc: ScopedDocument) => boolean> {
  if (!ownOnly && (await isLearningHrSide(request))) return () => true;
  const employeeId = await callerEmployeeId(companyId, actor);
  if (!employeeId) return () => false;

  const [nominations, history] = await Promise.all([
    prisma.trainingNomination.findMany({
      where: { companyId, employeeId, deletedAt: null, status: { notIn: ['REJECTED', 'CANCELLED'] } },
      select: { trainingScheduleId: true },
    }),
    prisma.trainingHistory.findMany({
      where: { companyId, employeeId, deletedAt: null },
      select: { trainingScheduleId: true, trainingProgramId: true },
    }),
  ]);
  const scheduleIds = new Set<number>(nominations.map((n) => n.trainingScheduleId));
  for (const h of history) if (h.trainingScheduleId != null) scheduleIds.add(h.trainingScheduleId);
  const schedules = scheduleIds.size
    ? await prisma.trainingSchedule.findMany({ where: { companyId, id: { in: [...scheduleIds] } }, select: { trainingProgramId: true } })
    : [];
  const programIds = new Set<number>(schedules.map((s) => s.trainingProgramId));
  for (const h of history) if (h.trainingProgramId != null) programIds.add(h.trainingProgramId);

  return (doc) => mayReadDocument(doc, { employeeId, scheduleIds, programIds });
}
