/**
 * Employment type on a selection or offer comes from the shared Employee Types
 * master, so converting the candidate to an employee finds an exact match
 * instead of falling back to a guess.
 */

import { prisma } from '@/lib/prisma';

/** Returns the problem, or null when `name` is an active Employee Type. */
export async function employeeTypeProblem(name: string): Promise<string | null> {
  const found = await prisma.employeeType.findFirst({ where: { name, isActive: true, deletedAt: null }, select: { id: true } });
  return found ? null : `"${name}" is not an active Employee Type. Choose one from Masters > Employee Types.`;
}
