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
  const counts = await Promise.all(
    memberships.map((m) =>
      prisma.chatMessage.count({ where: { groupId: m.groupId, deletedAt: null, NOT: { senderUserId: actor.userId }, ...(m.lastReadAt ? { createdAt: { gt: m.lastReadAt } } : {}) } }),
    ),
  );
  return NextResponse.json({ total: counts.reduce((a, b) => a + b, 0) });
}
