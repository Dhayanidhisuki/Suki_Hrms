/**
 * ESS > Chat — who may see and do what.
 *
 * - Members are logins (User ids): only a login can read or post, and HR /
 *   Admin users need not have an employee record.
 * - Every HR / Admin login (and superadmin) is implicitly in every GROUP of
 *   their company — they see it, can post, and cannot be removed. Direct
 *   messages (kind DIRECT) stay between their two members.
 * - Groups are created by reporting managers (anyone with direct reports),
 *   HR and Admin; the creator may add any employee with a login.
 * - Unread for a member = messages newer than their lastReadAt.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { hasAnyPermission, hasAnyPermissionInModule } from '@/lib/rbac';
import { resolveOwnEmployeeId } from '@/lib/reportingManager';
import { createInAppRow } from '@/lib/platform/notification/inapp';
import { empId } from '@/lib/employeeId';

export interface ChatActor {
  userId: number;
  companyId: number;
  isSuperAdmin: boolean;
  /** Holds any HR-side permission (not an ESS-only login). */
  hasHrAccess: boolean;
  hasAdminAccess: boolean;
  employeeId: number | null;
  /** Has at least one direct report. */
  isManager: boolean;
}

export type ActorResult = { actor: ChatActor } | { error: NextResponse };

/** The signed-in login as the chat sees it, from the proxy's headers. */
export async function getChatActor(request: NextRequest): Promise<ActorResult> {
  const userId = Number(request.headers.get('x-user-id'));
  const companyId = Number(request.headers.get('x-company-id'));
  if (!userId) return { error: NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 }) };
  if (!companyId) return { error: NextResponse.json({ error: 'Chat needs a company login' }, { status: 403 }) };
  const isSuperAdmin = request.headers.get('x-is-superadmin') === 'true';
  const roleId = Number(request.headers.get('x-role-id')) || null;

  const [hasHrAccess, hasAdminAccess, employeeId] = await Promise.all([
    // Moderating every group chat is an HR power: the role must hold employee-module permissions,
    // not just any one permission (security audit 2026-11-07, L12).
    isSuperAdmin || !roleId ? Promise.resolve(false) : hasAnyPermissionInModule(roleId, 'employee'),
    isSuperAdmin || !roleId ? Promise.resolve(false) : hasAnyPermissionInModule(roleId, 'admin'),
    resolveOwnEmployeeId(userId),
  ]);
  const isManager = employeeId
    ? (await prisma.employee.count({ where: { reportingManagerId: employeeId, deletedAt: null, isActive: true } })) > 0
    : false;

  return { actor: { userId, companyId, isSuperAdmin, hasHrAccess, hasAdminAccess, employeeId, isManager } };
}

/** HR / Admin / superadmin: in every group, can manage any group. */
export const canModerate = (a: ChatActor) => a.isSuperAdmin || a.hasHrAccess || a.hasAdminAccess;
/** Reporting managers + HR + Admin create groups. */
export const canCreateGroups = (a: ChatActor) => canModerate(a) || a.isManager;

export type GroupCore = { id: number; companyId: number; kind: string; isArchived: boolean };

/** Load a group and the actor's membership row, or null when not visible to them. */
export async function loadAccessibleGroup(actor: ChatActor, groupId: number) {
  const group = await prisma.chatGroup.findFirst({ where: { id: groupId, companyId: actor.companyId } });
  if (!group) return null;
  const member = await prisma.chatGroupMember.findUnique({ where: { groupId_userId: { groupId, userId: actor.userId } } });
  if (!member && !(group.kind === 'GROUP' && canModerate(actor))) return null;
  return { group, member };
}

/** May this actor rename / archive / manage members of the group? */
export function canAdminGroup(actor: ChatActor, group: GroupCore, member: { role: string } | null) {
  if (group.kind !== 'GROUP') return false;
  return canModerate(actor) || member?.role === 'ADMIN';
}

export interface ChatPerson {
  userId: number;
  employeeId: number | null;
  name: string;
  code: string | null;
  department: string | null;
  isHr: boolean;
}

/**
 * Display details for a set of logins: the linked employee's name / code /
 * department when there is one, else the login email. `isHr` marks logins
 * whose role holds HR-side permissions (shown as "HR" in member lists).
 */
export async function describeUsers(companyId: number, userIds: number[]): Promise<Map<number, ChatPerson>> {
  const ids = [...new Set(userIds)].filter(Boolean);
  const out = new Map<number, ChatPerson>();
  if (!ids.length) return out;
  const users = await prisma.user.findMany({
    where: { id: { in: ids } },
    select: {
      id: true,
      email: true,
      roleId: true,
      employee: {
        select: {
          id: true, companyId: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true,
          jobInfos: { where: { effectiveTo: null }, take: 1, select: { department: { select: { name: true } } } },
        },
      },
    },
  });
  const roleIds = [...new Set(users.map((u) => u.roleId).filter((r): r is number => !!r))];
  const hrByRole = new Map<number, boolean>();
  await Promise.all(roleIds.map(async (r) => hrByRole.set(r, await hasAnyPermission(r))));
  for (const u of users) {
    const e = u.employee && u.employee.companyId === companyId ? u.employee : null;
    out.set(u.id, {
      userId: u.id,
      employeeId: e?.id ?? null,
      name: e ? `${e.firstName} ${e.lastName}`.trim() : (u.email ?? `User ${u.id}`).split('@')[0],
      code: e ? (empId(e)) : null,
      department: e?.jobInfos[0]?.department?.name ?? null,
      isHr: u.roleId ? hrByRole.get(u.roleId) ?? false : false,
    });
  }
  return out;
}

/** Logins (other than HR virtual members) who should be told about a new message. */
export async function notifyNewMessage(group: { id: number; companyId: number; kind: string; name: string | null; lastMessageAt: Date | null }, senderUserId: number, preview: string) {
  const members = await prisma.chatGroupMember.findMany({ where: { groupId: group.id, NOT: { userId: senderUserId } }, select: { userId: true, lastReadAt: true } });
  const sender = (await describeUsers(group.companyId, [senderUserId])).get(senderUserId);
  const title = group.kind === 'DIRECT' ? `${sender?.name ?? 'Someone'} sent you a message` : `${sender?.name ?? 'Someone'} in ${group.name ?? 'a group'}`;
  // Only members who were caught up get a bell — one notification per burst, not per message.
  const caughtUp = members.filter((m) => !group.lastMessageAt || (m.lastReadAt && m.lastReadAt >= group.lastMessageAt));
  await Promise.all(
    caughtUp.map((m) =>
      createInAppRow({
        companyId: group.companyId,
        recipientUserId: m.userId,
        eventCode: 'CHAT_MESSAGE',
        title,
        body: preview.slice(0, 200),
        linkPath: `/ess/chat?g=${group.id}`,
      }).catch(() => 0),
    ),
  );
}

export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
export const ATTACHMENT_TYPES: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'application/pdf': '.pdf',
};
