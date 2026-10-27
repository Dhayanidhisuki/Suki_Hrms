/**
 * GET   /api/chat/groups/[id] — group details with members (HR / Admin
 *       logins are listed as implicit members of every GROUP).
 * PATCH /api/chat/groups/[id] { name?, description?, isArchived? } — group
 *       admin or HR / Admin.
 * DELETE /api/chat/groups/[id] — company Admin / superadmin only, GROUP kind
 *       only. Removes the group, its members and messages for good (and any
 *       attachment files); archiving is the reversible option.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { canAdminGroup, canModerate, describeUsers, getChatActor, loadAccessibleGroup, type ChatActor } from '@/lib/chat';
import { deleteStoredFile } from '@/lib/file-storage';

const canDeleteGroup = (actor: ChatActor, kind: string) => kind === 'GROUP' && (actor.isSuperAdmin || actor.hasAdminAccess);

const patchSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  description: z.string().trim().max(500).optional().nullable(),
  isArchived: z.boolean().optional(),
});

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const r = await getChatActor(request);
  if ('error' in r) return r.error;
  const { actor } = r;
  const { id } = await params;
  const hit = await loadAccessibleGroup(actor, parseInt(id));
  if (!hit) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const { group, member } = hit;

  const members = await prisma.chatGroupMember.findMany({ where: { groupId: group.id }, select: { userId: true, role: true, lastReadAt: true, createdAt: true } });
  const people = await describeUsers(actor.companyId, [...members.map((m) => m.userId), group.createdByUserId]);
  const creator = people.get(group.createdByUserId);
  const other = group.kind === 'DIRECT' ? members.find((m) => m.userId !== actor.userId) : undefined;

  return NextResponse.json({
    id: group.id,
    kind: group.kind,
    name: group.kind === 'DIRECT' ? (other ? people.get(other.userId)?.name ?? 'Direct message' : 'Direct message') : group.name,
    description: group.description,
    isArchived: group.isArchived,
    createdAt: group.createdAt,
    createdBy: creator ? { userId: creator.userId, name: creator.name } : null,
    canAdmin: canAdminGroup(actor, group, member),
    canDelete: canDeleteGroup(actor, group.kind),
    isMember: !!member,
    myUserId: actor.userId,
    hrSeesAll: group.kind === 'GROUP',
    members: members
      .map((m) => {
        const p = people.get(m.userId);
        return { userId: m.userId, role: m.role, lastReadAt: m.lastReadAt, name: p?.name ?? `User ${m.userId}`, code: p?.code ?? null, department: p?.department ?? null, isHr: p?.isHr ?? false, removable: m.userId !== group.createdByUserId && !(p?.isHr && group.kind === 'GROUP') };
      })
      .sort((a, b) => (a.role === 'ADMIN' ? -1 : b.role === 'ADMIN' ? 1 : a.name.localeCompare(b.name))),
  });
}

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const r = await getChatActor(request);
  if ('error' in r) return r.error;
  const { actor } = r;
  const { id } = await params;
  const hit = await loadAccessibleGroup(actor, parseInt(id));
  if (!hit) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (!canAdminGroup(actor, hit.group, hit.member) && !canModerate(actor)) return NextResponse.json({ error: 'Only the group admin or HR can change this group' }, { status: 403 });
  const parsed = patchSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  const updated = await prisma.chatGroup.update({
    where: { id: hit.group.id },
    data: { ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}), ...(parsed.data.description !== undefined ? { description: parsed.data.description || null } : {}), ...(parsed.data.isArchived !== undefined ? { isArchived: parsed.data.isArchived } : {}) },
    select: { id: true, name: true, description: true, isArchived: true },
  });
  return NextResponse.json(updated);
}

export async function DELETE(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const r = await getChatActor(request);
  if ('error' in r) return r.error;
  const { actor } = r;
  const { id } = await params;
  const hit = await loadAccessibleGroup(actor, parseInt(id));
  if (!hit) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (!canDeleteGroup(actor, hit.group.kind)) return NextResponse.json({ error: 'Only an Admin can delete a group' }, { status: 403 });

  const groupId = hit.group.id;
  const files = await prisma.chatMessage.findMany({ where: { groupId, attachmentPath: { not: null } }, select: { attachmentPath: true } });
  // Relations are NoAction, so children go first.
  await prisma.$transaction([
    prisma.chatMessage.deleteMany({ where: { groupId } }),
    prisma.chatGroupMember.deleteMany({ where: { groupId } }),
    prisma.chatGroup.delete({ where: { id: groupId } }),
  ]);
  // Best effort — a missing file must not undo a delete that already happened.
  await Promise.all(files.map((f) => deleteStoredFile(f.attachmentPath!).catch(() => undefined)));
  return NextResponse.json({ ok: true });
}
