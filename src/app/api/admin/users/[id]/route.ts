/**
 * GET    /api/admin/users/[id]   — get single user
 * PUT    /api/admin/users/[id]   — update user (email/roleId/isActive always;
 *                                  password re-hashed only when a non-empty
 *                                  password is present in the body)
 * DELETE /api/admin/users/[id]   — soft-delete user
 */

import { NextRequest, NextResponse } from 'next/server';
import bcrypt from 'bcryptjs';
import { prisma } from '@/lib/prisma';
import { checkAdminPermission } from '@/lib/rbac-admin';
import { getCompanyId } from '@/lib/companyScope';
import { firstIssueMessage, isEmailFormat, userUpdateSchema } from '@/lib/validations/user';
import { resolveLoginGate } from '@/lib/visitor-gate-login';
import { seatLimitMessage, seatOverflow, seatsNeeded, seatSummary } from '@/lib/loginSeats';
import { invalidateSessionCache } from '@/lib/session';

/**
 * True if `userId` is currently the only active company-admin IN THIS
 * COMPANY — used to block the last admin of a company from being
 * deactivated, deleted, or moved off the role, which would leave nobody
 * able to reach that company's Admin UI at all.
 */
async function isLastActiveCompanyAdmin(
  companyId: number,
  userId: number,
  currentRoleId: number
): Promise<boolean> {
  const companyAdminRole = await prisma.role.findUnique({
    where: { companyId_code: { companyId, code: 'company-admin' } },
  });
  if (!companyAdminRole || currentRoleId !== companyAdminRole.id) return false;
  const otherActiveAdmins = await prisma.user.count({
    where: { roleId: companyAdminRole.id, isActive: true, deletedAt: null, NOT: { id: userId } },
  });
  return otherActiveAdmins === 0;
}

const userSelect = {
  id: true,
  email: true,
  roleId: true,
  gateId: true,
  loginChannel: true,
  isActive: true,
  deletedAt: true,
  createdAt: true,
  updatedAt: true,
  role: { select: { id: true, code: true, name: true } },
} as const;

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const permErr = await checkAdminPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { id } = await params;
  const record = await prisma.user.findFirst({
    where: { id: parseInt(id), companyId: scope.companyId, deletedAt: null },
    select: userSelect,
  });

  if (!record) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  return NextResponse.json(record);
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const permErr = await checkAdminPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { id } = await params;
  const targetId = parseInt(id);
  const body = await request.json();
  const parsed = userUpdateSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      { error: firstIssueMessage(parsed.error), details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  // Self-lockout guard: don't let a user deactivate their own account —
  // there'd be no other way back into the Admin UI to undo it.
  const selfId = Number(request.headers.get('x-user-id'));
  if (targetId === selfId && parsed.data.isActive === false) {
    return NextResponse.json(
      { error: 'You cannot deactivate your own account.' },
      { status: 400 }
    );
  }

  const targetUser = await prisma.user.findFirst({
    where: { id: targetId, companyId: scope.companyId, deletedAt: null },
  });
  if (!targetUser) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  // An Emp-ID login (email "NHB954") may be saved unchanged; a new value
  // must be a real email address.
  if (parsed.data.email !== targetUser.email && !isEmailFormat(parsed.data.email)) {
    return NextResponse.json({ error: 'Enter a valid email address.' }, { status: 400 });
  }

  // Last-admin guard: block deactivating, or moving off company-admin, the
  // only remaining active company-admin — otherwise nobody can undo it.
  const losingCompanyAdmin = parsed.data.isActive === false || parsed.data.roleId !== targetUser.roleId;
  if (losingCompanyAdmin && (await isLastActiveCompanyAdmin(scope.companyId, targetId, targetUser.roleId!))) {
    return NextResponse.json(
      { error: 'This is the last active company-admin. Promote another user to company-admin before changing this one.' },
      { status: 400 }
    );
  }

  const existing = await prisma.user.findFirst({
    where: { email: parsed.data.email, NOT: { id: targetId } },
  });
  if (existing && existing.deletedAt === null) {
    return NextResponse.json({ error: 'Email already exists' }, { status: 409 });
  }

  const role = await prisma.role.findFirst({
    where: { id: parsed.data.roleId, companyId: scope.companyId, isActive: true, deletedAt: null },
  });
  if (!role) {
    return NextResponse.json({ error: 'Invalid role — it may be inactive or deleted' }, { status: 400 });
  }

  const gate = await resolveLoginGate(scope.companyId, role.code, parsed.data.gateId);
  if ('error' in gate) return NextResponse.json({ error: gate.error }, { status: 400 });

  // Login limits: only seats this edit newly takes (turning web/app access on,
  // reactivating) are checked — a plain edit never trips a lowered limit.
  const beforeRole = targetUser.roleId
    ? await prisma.role.findUnique({ where: { id: targetUser.roleId }, select: { code: true } })
    : null;
  const needed = seatsNeeded(
    { isActive: targetUser.isActive, channel: targetUser.loginChannel, isCompanyAdmin: beforeRole?.code === 'company-admin' },
    { isActive: parsed.data.isActive, channel: parsed.data.loginChannel ?? targetUser.loginChannel, isCompanyAdmin: role.code === 'company-admin' },
  );
  if (needed.length) {
    const over = seatOverflow(await seatSummary(scope.companyId, targetId), needed);
    if (over) {
      return NextResponse.json({ error: seatLimitMessage(over), code: 'LOGIN_LIMIT', seat: over }, { status: 409 });
    }
  }

  const data: {
    email: string;
    roleId: number;
    isActive: boolean;
    gateId: number | null;
    passwordHash?: string;
    loginChannel?: string;
  } = {
    email: parsed.data.email,
    roleId: parsed.data.roleId,
    isActive: parsed.data.isActive,
    gateId: gate.gateId,
    // Left out by an older client = unchanged.
    ...(parsed.data.loginChannel ? { loginChannel: parsed.data.loginChannel } : {}),
  };

  if (parsed.data.password) {
    data.passwordHash = await bcrypt.hash(parsed.data.password, 12);
  }

  const record = await prisma.user.update({
    where: { id: targetId },
    data,
    select: userSelect,
  });
  // Role / active / password changes apply on the user's next request, not after the session cache expires.
  invalidateSessionCache(targetId);

  return NextResponse.json(record);
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const permErr = await checkAdminPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { id } = await params;
  const targetId = parseInt(id);

  const selfId = Number(request.headers.get('x-user-id'));
  if (targetId === selfId) {
    return NextResponse.json(
      { error: 'You cannot delete your own account.' },
      { status: 400 }
    );
  }

  const targetUser = await prisma.user.findFirst({
    where: { id: targetId, companyId: scope.companyId, deletedAt: null },
  });
  if (!targetUser) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
  if (await isLastActiveCompanyAdmin(scope.companyId, targetId, targetUser.roleId!)) {
    return NextResponse.json(
      { error: 'Cannot delete the last active company-admin. Promote another user to company-admin first.' },
      { status: 400 }
    );
  }

  // Soft-delete the login and release its employee, so the employee can be
  // linked to a new login (Employee.userId is unique).
  await prisma.$transaction([
    prisma.user.update({
      where: { id: targetId },
      data: { deletedAt: new Date(), isActive: false },
    }),
    prisma.employee.updateMany({ where: { userId: targetId }, data: { userId: null } }),
  ]);
  invalidateSessionCache(targetId);

  return NextResponse.json({ message: 'Soft-deleted' }, { status: 200 });
}
