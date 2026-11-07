/**
 * Sign-in and account-security events in the audit trail (entityType "Auth").
 * These happen on public routes (no signed-in request yet) or change nothing
 * in the database, so the automatic trail cannot see them; each route calls
 * this explicitly. Never throws (audit() swallows its own failures).
 */

import type { NextRequest } from 'next/server';
import { audit } from '@/lib/platform/audit/service';
import { clientIp } from '@/lib/rateLimit';

export type AuthAuditAction =
  | 'LOGIN' | 'LOGIN_FAILED' | 'LOGIN_LOCKED' | 'LOGOUT' | 'PASSWORD_RESET' | 'UNLOCK';

export async function auditAuth(
  request: NextRequest,
  e: { action: AuthAuditAction; userId: number | null; companyId: number | null; ref?: string | null; remark?: string | null; actorUserId?: number | null },
): Promise<void> {
  const ip = clientIp(request);
  // A failed or locked attempt was made by whoever typed the password — not
  // necessarily the account's owner — so it has no actor, only the account
  // (entityId / entityRef) and the IP it came from.
  const failed = e.action === 'LOGIN_FAILED' || e.action === 'LOGIN_LOCKED';
  await audit({
    companyId: e.companyId,
    entityType: 'Auth',
    entityId: e.userId,
    entityRef: e.ref ? e.ref.slice(0, 60) : null,
    action: e.action,
    actor: { userId: failed ? null : e.actorUserId !== undefined ? e.actorUserId : e.userId, source: 'user', ipAddress: ip === 'unknown' ? null : ip.slice(0, 45) },
    remark: e.remark ?? null,
  });
}
