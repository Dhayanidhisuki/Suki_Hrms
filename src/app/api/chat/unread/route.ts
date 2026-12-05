/** GET /api/chat/unread — total unread messages across this login's chats (sidebar badge). */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getChatActor } from '@/lib/chat';

export async function GET(request: NextRequest) {
  const r = await getChatActor(request);
  if ('error' in r) return r.error;
  const { actor } = r;
  const memberships = await prisma.chatGroupMember.findMany({
    where: { userId: actor.userId, group: { companyId: actor.companyId, isArchived: false } },
    select: { groupId: true, lastReadAt: true },
  });
  if (memberships.length === 0) return NextResponse.json({ total: 0 });
  // One count across every chat (each with its own "read up to" time), not one query per chat.
  const total = await prisma.chatMessage.count({
    where: {
      deletedAt: null,
      NOT: { senderUserId: actor.userId },
      OR: memberships.map((m) => ({ groupId: m.groupId, ...(m.lastReadAt ? { createdAt: { gt: m.lastReadAt } } : {}) })),
    },
  });
  return NextResponse.json({ total });
}
