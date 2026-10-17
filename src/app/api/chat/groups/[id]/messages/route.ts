/**
 * GET  /api/chat/groups/[id]/messages?after=<id>|before=<id>&limit=50
 *      Newest page by default; `after` returns only newer messages (the
 *      page polls with it); `before` pages back in history. Fetching the
 *      latest marks the group read for the caller (HR logins opening a
 *      group they are not a row-member of get a member row then).
 * POST /api/chat/groups/[id]/messages — JSON { body } or multipart
 *      (fields: body?, file) for an image / PDF up to 5 MB.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { saveUploadedFile } from '@/lib/file-storage';
import { ATTACHMENT_TYPES, MAX_ATTACHMENT_BYTES, describeUsers, getChatActor, loadAccessibleGroup, notifyNewMessage } from '@/lib/chat';

const PAGE = 50;

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const r = await getChatActor(request);
  if ('error' in r) return r.error;
  const { actor } = r;
  const { id } = await params;
  const hit = await loadAccessibleGroup(actor, parseInt(id));
  if (!hit) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const { group } = hit;

  const sp = new URL(request.url).searchParams;
  const after = Number(sp.get('after')) || 0;
  const before = Number(sp.get('before')) || 0;
  const limit = Math.min(Math.max(Number(sp.get('limit')) || PAGE, 1), 200);

  const rows = await prisma.chatMessage.findMany({
    where: { groupId: group.id, ...(after ? { id: { gt: after } } : {}), ...(before ? { id: { lt: before } } : {}) },
    orderBy: { id: after ? 'asc' : 'desc' },
    take: limit,
  });
  const messages = after ? rows : rows.reverse();

  // Reading the latest page marks the group read; HR opening a group they were
  // never added to becomes a member row (so unread / "seen by" work for them).
  if (!before) {
    await prisma.chatGroupMember.upsert({
      where: { groupId_userId: { groupId: group.id, userId: actor.userId } },
      update: { lastReadAt: new Date() },
      create: { groupId: group.id, userId: actor.userId, role: 'MEMBER', addedByUserId: actor.userId, lastReadAt: new Date() },
    });
  }

  const people = await describeUsers(actor.companyId, messages.map((m) => m.senderUserId));
  const reads = await prisma.chatGroupMember.findMany({ where: { groupId: group.id, NOT: { userId: actor.userId } }, select: { userId: true, lastReadAt: true } });

  return NextResponse.json({
    messages: messages.map((m) => ({
      id: m.id,
      senderUserId: m.senderUserId,
      senderName: people.get(m.senderUserId)?.name ?? `User ${m.senderUserId}`,
      mine: m.senderUserId === actor.userId,
      body: m.deletedAt ? null : m.body,
      attachment: m.deletedAt || !m.attachmentPath ? null : { url: `/api/uploads/${m.attachmentPath}`, name: m.attachmentName, type: m.attachmentType, size: m.attachmentSize },
      editedAt: m.editedAt,
      deleted: !!m.deletedAt,
      createdAt: m.createdAt,
    })),
    reads,
    hasMore: !after && rows.length === limit,
  });
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const r = await getChatActor(request);
  if ('error' in r) return r.error;
  const { actor } = r;
  const { id } = await params;
  const hit = await loadAccessibleGroup(actor, parseInt(id));
  if (!hit) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const { group } = hit;
  if (group.isArchived) return NextResponse.json({ error: 'This group is archived' }, { status: 400 });

  let body: string | null = null;
  let attachment: { path: string; name: string; type: string; size: number } | null = null;

  if ((request.headers.get('content-type') ?? '').includes('multipart/form-data')) {
    const form = await request.formData();
    body = String(form.get('body') ?? '').trim() || null;
    const file = form.get('file');
    if (file instanceof File && file.size > 0) {
      const ext = ATTACHMENT_TYPES[file.type];
      if (!ext) return NextResponse.json({ error: 'Only images (JPG, PNG, WebP) and PDF files can be attached' }, { status: 400 });
      if (file.size > MAX_ATTACHMENT_BYTES) return NextResponse.json({ error: 'Attachments are limited to 5 MB' }, { status: 400 });
      const buffer = Buffer.from(await file.arrayBuffer());
      const path = await saveUploadedFile(buffer, `chat/${group.id}`, file.name.toLowerCase().endsWith(ext) ? file.name : `${file.name}${ext}`);
      attachment = { path, name: file.name.slice(0, 255), type: file.type, size: file.size };
    }
  } else {
    const json = await request.json().catch(() => ({}));
    body = String(json?.body ?? '').trim() || null;
  }
  if (!body && !attachment) return NextResponse.json({ error: 'Type a message or attach a file' }, { status: 400 });
  if (body && body.length > 4000) return NextResponse.json({ error: 'Messages are limited to 4000 characters' }, { status: 400 });

  const now = new Date();
  const message = await prisma.chatMessage.create({
    data: {
      groupId: group.id,
      senderUserId: actor.userId,
      body,
      attachmentPath: attachment?.path ?? null,
      attachmentName: attachment?.name ?? null,
      attachmentType: attachment?.type ?? null,
      attachmentSize: attachment?.size ?? null,
      createdAt: now,
    },
  });
  // Bell for members who were caught up — decided against the previous lastMessageAt.
  void notifyNewMessage(group, actor.userId, body ?? `📎 ${attachment?.name ?? 'Attachment'}`);
  await prisma.$transaction([
    prisma.chatGroup.update({ where: { id: group.id }, data: { lastMessageAt: now } }),
    prisma.chatGroupMember.upsert({
      where: { groupId_userId: { groupId: group.id, userId: actor.userId } },
      update: { lastReadAt: now },
      create: { groupId: group.id, userId: actor.userId, role: 'MEMBER', addedByUserId: actor.userId, lastReadAt: now },
    }),
  ]);
  return NextResponse.json({ id: message.id, createdAt: message.createdAt }, { status: 201 });
}
