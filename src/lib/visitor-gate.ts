/**
 * Gate scoping for the visitor module.
 *
 * Each company runs several gates; a Security login is created for ONE gate
 * (User.gateId) and may only see and scan passes issued for that gate
 * (VisitorGatePass.gateId). The Security Lead role, admins and HR are not
 * gate-bound and see every gate.
 *
 * "Gate login" = role code `security`. Anything else is unrestricted.
 */

import type { NextRequest } from 'next/server';
import { prisma } from './prisma';

export type GateScope =
  | { kind: 'all' }
  | { kind: 'gate'; gateId: number; gateName: string }
  /** A `security` login whose admin never assigned a gate — sees nothing. */
  | { kind: 'unassigned' };

export const SECURITY_ROLE = 'security';
export const SECURITY_LEAD_ROLE = 'security-lead';

export async function getGateScope(request: NextRequest, companyId: number): Promise<GateScope> {
  if (request.headers.get('x-role-code') !== SECURITY_ROLE) return { kind: 'all' };

  const userId = Number(request.headers.get('x-user-id'));
  const user = userId ? await prisma.user.findUnique({ where: { id: userId }, select: { gateId: true } }) : null;
  if (!user?.gateId) return { kind: 'unassigned' };

  const gate = await prisma.visitorGate.findFirst({
    where: { id: user.gateId, companyId, deletedAt: null, isActive: true },
    select: { id: true, name: true },
  });
  return gate ? { kind: 'gate', gateId: gate.id, gateName: gate.name } : { kind: 'unassigned' };
}

/**
 * Prisma `where` fragment for VisitorGatePass. A gate login is pinned to its
 * own gate; an all-gates viewer may narrow with `requestedGateId` (the
 * dashboard's gate filter) or leave it open.
 */
export function gateWhere(scope: GateScope, requestedGateId?: number | null): { gateId?: number } {
  if (scope.kind === 'gate') return { gateId: scope.gateId };
  if (scope.kind === 'unassigned') return { gateId: -1 };
  return requestedGateId ? { gateId: requestedGateId } : {};
}

export async function gateNameMap(companyId: number): Promise<Map<number, string>> {
  const rows = await prisma.visitorGate.findMany({
    where: { companyId, deletedAt: null },
    select: { id: true, name: true },
  });
  return new Map(rows.map((g) => [g.id, g.name]));
}

/** Why a gate login may not act on this pass, or null when it may. */
export function gateMismatch(scope: GateScope, pass: { gateId: number | null }, names: Map<number, string>): string | null {
  if (scope.kind === 'all') return null;
  if (scope.kind === 'unassigned') return 'No gate is assigned to this login — ask the admin to set one';
  if (pass.gateId == null) return 'This pass has no gate assigned — ask HR to set one';
  if (pass.gateId !== scope.gateId) {
    return `This pass is for ${names.get(pass.gateId) ?? 'another gate'} — it cannot be used at ${scope.gateName}`;
  }
  return null;
}

/** The gate when it is a live gate of this company, else null. */
export async function findActiveGate(companyId: number, gateId: number | null | undefined) {
  if (!gateId) return null;
  return prisma.visitorGate.findFirst({
    where: { id: gateId, companyId, deletedAt: null, isActive: true },
    select: { id: true, name: true },
  });
}
