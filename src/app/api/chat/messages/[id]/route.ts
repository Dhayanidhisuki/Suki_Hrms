/**
 * PATCH  /api/chat/messages/[id] { body } — edit your own message within 5 minutes.
 * DELETE /api/chat/messages/[id] — delete your own message (any time), or any
 *        message as HR / Admin / group admin. Soft delete: shows "Message deleted".
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { canAdminGroup, getChatActor, loadAccessibleGroup } from '@/lib/chat';

const EDIT_WINDOW_MS = 5 * 60 * 1000;

async function load(request: NextRequest, idStr: string) {
  const r = await getChatActor(request);
  if ('error' in r) return { error: r.error };
  const message = await prisma.chatMessage.findUnique({ where: { id: parseInt(idStr) } });
  if (!message) return { error: NextResponse.json({ error: 'Not found' }, { status: 404 }) };
  const hit = await loadAccessibleGroup(r.actor, message.groupId);
  if (!hit) return { error: NextResponse.json({ error: 'Not found' }, { status: 404 }) };
  return { actor: r.actor, message, ...hit };
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const l = await load(request, id);
  if ('error' in l) return l.error;
  if (l.message.senderUserId !== l.actor.userId) return NextResponse.json({ error: 'You can only edit your own messages' }, { status: 403 });
  if (l.message.deletedAt) return NextResponse.json({ error: 'This message was deleted' }, { status: 400 });
  if (Date.now() - l.message.createdAt.getTime() > EDIT_WINDOW_MS) return NextResponse.json({ error: 'Messages can be edited for 5 minutes after sending' }, { status: 400 });
  const json = await request.json().catch(() => ({}));
  const body = String(json?.body ?? '').trim();
  if (!body) return NextResponse.json({ error: 'Message cannot be empty' }, { status: 400 });
  if (body.length > 4000) return NextResponse.json({ error: 'Messages are limited to 4000 characters' }, { status: 400 });
  const updated = await prisma.chatMessage.update({ where: { id: l.message.id }, data: { body, editedAt: new Date() }, select: { id: true, body: true, editedAt: true } });
  return NextResponse.json(updated);
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const l = await load(request, id);
  if ('error' in l) return l.error;
  const own = l.message.senderUserId === l.actor.userId;
  if (!own && !canAdminGroup(l.actor, l.group, l.member)) return NextResponse.json({ error: 'You can only delete your own messages' }, { status: 403 });
  await prisma.chatMessage.update({ where: { id: l.message.id }, data: { deletedAt: new Date() } });
  return NextResponse.json({ deleted: l.message.id });
}
