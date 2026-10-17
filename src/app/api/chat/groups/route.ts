/**
 * GET  /api/chat/groups — the groups and direct chats this login can see,
 *      newest activity first, with unread counts and a last-message preview.
 * POST /api/chat/groups { name, description?, memberUserIds[] } — create a
 *      group (reporting managers, HR, Admin). The creator is its admin.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { canCreateGroups, canModerate, describeUsers, getChatActor } from '@/lib/chat';

const createSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(500).optional().nullable(),
  memberUserIds: z.array(z.number().int().positive()).max(500).default([]),
});

export async function GET(request: NextRequest) {
  const r = await getChatActor(request);
  if ('error' in r) return r.error;
  const { actor } = r;
  const includeArchived = new URL(request.url).searchParams.get('archived') === '1';

  const groups = await prisma.chatGroup.findMany({
    where: {
      companyId: actor.companyId,
      ...(includeArchived ? {} : { isArchived: false }),
      OR: [
        { members: { some: { userId: actor.userId } } },
        ...(canModerate(actor) ? [{ kind: 'GROUP' }] : []),
      ],
    },
    include: {
      members: { select: { userId: true, role: true, lastReadAt: true } },
      messages: { where: { deletedAt: null }, orderBy: { id: 'desc' }, take: 1, select: { id: true, body: true, attachmentName: true, senderUserId: true, createdAt: true } },
    },
    orderBy: [{ lastMessageAt: 'desc' }, { createdAt: 'desc' }],
  });

  // Unread per group: messages after my lastReadAt (HR virtual members: everything is unread until opened once → treat as 0 until they join by reading).
  const mine = new Map(groups.map((g) => [g.id, g.members.find((m) => m.userId === actor.userId) ?? null]));
  const unreadRows = await Promise.all(
    groups.map(async (g) => {
      const me = mine.get(g.id);
      if (!me) return 0;
      return prisma.chatMessage.count({ where: { groupId: g.id, deletedAt: null, NOT: { senderUserId: actor.userId }, ...(me.lastReadAt ? { createdAt: { gt: me.lastReadAt } } : {}) } });
    }),
  );

  // Names for direct chats (the other person) and last-message senders.
  const nameIds = new Set<number>();
  for (const g of groups) {
    if (g.kind === 'DIRECT') g.members.forEach((m) => nameIds.add(m.userId));
    if (g.messages[0]) nameIds.add(g.messages[0].senderUserId);
  }
  const people = await describeUsers(actor.companyId, [...nameIds]);

  const data = groups.map((g, i) => {
    const other = g.kind === 'DIRECT' ? g.members.find((m) => m.userId !== actor.userId) : undefined;
    const last = g.messages[0];
    return {
      id: g.id,
      kind: g.kind,
      name: g.kind === 'DIRECT' ? (other ? people.get(other.userId)?.name ?? 'Direct message' : 'Direct message') : g.name,
      description: g.description,
      isArchived: g.isArchived,
      memberCount: g.members.length,
      isMember: !!mine.get(g.id),
      myRole: mine.get(g.id)?.role ?? (canModerate(actor) ? 'HR' : null),
      unread: unreadRows[i],
      lastMessageAt: g.lastMessageAt,
      lastMessage: last
        ? { sender: people.get(last.senderUserId)?.name ?? '', text: last.body ?? (last.attachmentName ? `📎 ${last.attachmentName}` : ''), mine: last.senderUserId === actor.userId, at: last.createdAt }
        : null,
    };
  });
  return NextResponse.json({ data });
}

export async function POST(request: NextRequest) {
  const r = await getChatActor(request);
  if ('error' in r) return r.error;
  const { actor } = r;
  if (!canCreateGroups(actor)) return NextResponse.json({ error: 'Only reporting managers, HR and Admin can create groups' }, { status: 403 });

  const parsed = createSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });

  // Members must be logins of this company (employees with a login, or HR logins).
  const wanted = [...new Set(parsed.data.memberUserIds)].filter((id) => id !== actor.userId);
  const valid = wanted.length
    ? await prisma.user.findMany({ where: { id: { in: wanted }, companyId: actor.companyId, deletedAt: null, isActive: true }, select: { id: true } })
    : [];
  const memberIds = valid.map((u) => u.id);

  const group = await prisma.chatGroup.create({
    data: {
      companyId: actor.companyId,
      kind: 'GROUP',
      name: parsed.data.name,
      description: parsed.data.description || null,
      createdByUserId: actor.userId,
      members: {
        create: [
          { userId: actor.userId, role: 'ADMIN', addedByUserId: actor.userId, lastReadAt: new Date() },
          ...memberIds.map((userId) => ({ userId, role: 'MEMBER', addedByUserId: actor.userId })),
        ],
      },
    },
    select: { id: true, name: true },
  });
  return NextResponse.json(group, { status: 201 });
}
