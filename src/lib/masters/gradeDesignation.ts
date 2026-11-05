import { prisma } from '@/lib/prisma';

/**
 * Whether a grade may be assigned to a designation. A banded grade (one or
 * more GradeDesignationMapping rows, migration 20261105100000) matches only
 * a mapped designation; a legacy single-designation grade falls back to
 * `designationId`; a grade with neither is unconstrained.
 */
export async function gradeMatchesDesignation(gradeId: number, designationId: number): Promise<boolean> {
  const mappings = await prisma.gradeDesignationMapping.findMany({ where: { gradeId }, select: { designationId: true } });
  if (mappings.length > 0) return mappings.some((m) => m.designationId === designationId);

  const grade = await prisma.grade.findFirst({ where: { id: gradeId, deletedAt: null }, select: { designationId: true } });
  if (!grade?.designationId) return true;
  return grade.designationId === designationId;
}
