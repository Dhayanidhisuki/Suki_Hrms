/**
 * POST /api/admin/users/[id]/unlock — clear the 15-minute lock a login gets
 * after 5 wrong passwords (security audit 2026-11-07, M2). Company admins
 * only, own company only.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkAdminPermission } from '@/lib/rbac-admin';
import { getCompanyId } from '@/lib/companyScope';
import { unlockLogin } from '@/lib/rateLimit';
import { auditAuth } from '@/lib/audit/authAudit';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkAdminPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { id } = await params;

  const user = await prisma.user.findFirst({
    where: { id: Number(id), companyId: scope.companyId, deletedAt: null },
    select: { id: true, email: true },
  });
  if (!user) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  unlockLogin(user.email);
  console.warn(`[admin] login unlocked for user ${user.id} by user ${request.headers.get('x-user-id')}`);
  await auditAuth(request, { action: 'UNLOCK', userId: user.id, companyId: scope.companyId, ref: user.email, actorUserId: Number(request.headers.get('x-user-id')) || null, remark: 'Sign-in lock cleared by an administrator' });
  return NextResponse.json({ unlocked: true });
}
