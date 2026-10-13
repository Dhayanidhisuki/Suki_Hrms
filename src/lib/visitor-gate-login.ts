/**
 * Decides the gate to store on a user at create/update time.
 * A `security` login must be tied to one active gate of its own company;
 * every other role never carries one (so moving a user off Security clears it).
 */

import { prisma } from './prisma';
import { SECURITY_ROLE } from './visitor-gate';

export async function resolveLoginGate(
  companyId: number,
  roleCode: string,
  requested: number | null | undefined
): Promise<{ gateId: number | null } | { error: string }> {
  if (roleCode !== SECURITY_ROLE) return { gateId: null };
  if (!requested) return { error: 'Gate is required for a Security login — add gates at Visitor → Directory first' };
  const gate = await prisma.visitorGate.findFirst({
    where: { id: requested, companyId, deletedAt: null, isActive: true },
    select: { id: true },
  });
  return gate ? { gateId: gate.id } : { error: 'Selected gate does not exist or is inactive' };
}
