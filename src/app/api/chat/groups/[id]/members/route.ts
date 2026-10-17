/**
 * POST   /api/chat/groups/[id]/members { userIds[] } — add members (group
 *        admin or HR / Admin); anyone with a login in the company.
 * DELETE /api/chat/groups/[id]/members { userId } — remove a member (admin
 *        or HR / Admin), or leave the group yourself. The creator and HR
 *        logins cannot be removed from a group.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { canAdminGroup, describeUsers, getChatActor, loadAccessibleGroup } from '@/lib/chat';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const r = await getChatActor(request);
  if ('error' in r) return r.error;
  const { actor } = r;
  const { id } = await params;
  const hit = await loadAccessibleGroup(actor, parseInt(id));
  if (!hit) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (!canAdminGroup(actor, hit.group, hit.member)) return NextResponse.json({ error: 'Only the group admin or HR can add members' }, { status: 403 });

  const body = await request.json().catch(() => ({}));
  const ids: number[] = Array.isArray(body?.userIds) ? body.userIds.map(Number).filter((n: number) => n > 0) : [];
  if (!ids.length) return NextResponse.json({ error: 'Choose at least one person' }, { status: 400 });
  const valid = await prisma.user.findMany({ where: { id: { in: ids }, companyId: actor.companyId, deletedAt: null, isActive: true }, select: { id: true } });
  const existing = new Set((await prisma.chatGroupMember.findMany({ where: { groupId: hit.group.id }, select: { userId: true } })).map((m) => m.userId));
  const fresh = valid.map((u) => u.id).filter((uid) => !existing.has(uid));
  if (fresh.length) {
    await prisma.chatGroupMember.createMany({ data: fresh.map((userId) => ({ groupId: hit.group.id, userId, role: 'MEMBER', addedByUserId: actor.userId })) });
  }
  return NextResponse.json({ added: fresh.length });
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const r = await getChatActor(request);
  if ('error' in r) return r.error;
  const { actor } = r;
  const { id } = await params;
  const hit = await loadAccessibleGroup(actor, parseInt(id));
  if (!hit) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const body = await request.json().catch(() => ({}));
  const target = Number(body?.userId) || actor.userId;
  const leaving = target === actor.userId;
  if (!leaving && !canAdminGroup(actor, hit.group, hit.member)) return NextResponse.json({ error: 'Only the group admin or HR can remove members' }, { status: 403 });
  if (hit.group.kind === 'DIRECT') return NextResponse.json({ error: 'A direct chat has no members to remove' }, { status: 400 });
  if (target === hit.group.createdByUserId) return NextResponse.json({ error: 'The person who created the group stays in it' }, { status: 400 });
  const who = (await describeUsers(actor.companyId, [target])).get(target);
  if (who?.isHr) return NextResponse.json({ error: 'HR is part of every group and cannot be removed' }, { status: 400 });
  await prisma.chatGroupMember.deleteMany({ where: { groupId: hit.group.id, userId: target } });
  return NextResponse.json({ removed: target });
}
