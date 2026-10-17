/**
 * POST /api/chat/direct { userId } — open (or return) the one-to-one chat
 * between the caller and another login of the same company. Any login with
 * Chat can start one; nobody else — HR included — can see it.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getChatActor } from '@/lib/chat';

export async function POST(request: NextRequest) {
  const r = await getChatActor(request);
  if ('error' in r) return r.error;
  const { actor } = r;
  const body = await request.json().catch(() => ({}));
  const other = Number(body?.userId);
  if (!other || other === actor.userId) return NextResponse.json({ error: 'Choose someone to message' }, { status: 400 });

  const target = await prisma.user.findFirst({ where: { id: other, companyId: actor.companyId, deletedAt: null, isActive: true }, select: { id: true } });
  if (!target) return NextResponse.json({ error: 'That person is not available for chat' }, { status: 404 });

  const [lo, hi] = actor.userId < other ? [actor.userId, other] : [other, actor.userId];
  const directKey = `${actor.companyId}:${lo}:${hi}`;
  const existing = await prisma.chatGroup.findUnique({ where: { directKey }, select: { id: true } });
  if (existing) return NextResponse.json(existing);

  const group = await prisma.chatGroup.create({
    data: {
      companyId: actor.companyId,
      kind: 'DIRECT',
      directKey,
      createdByUserId: actor.userId,
      members: { create: [{ userId: actor.userId, role: 'MEMBER', lastReadAt: new Date() }, { userId: other, role: 'MEMBER' }] },
    },
    select: { id: true },
  });
  return NextResponse.json(group, { status: 201 });
}
