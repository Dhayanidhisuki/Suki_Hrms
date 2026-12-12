/**
 * HR's recorded voice note for an announcement, one per language (2026-12-12).
 *   GET    ?lang=ta — play it back (platform.announcement.view)
 *   POST   ?lang=ta — upload / replace, multipart "file" (DRAFT only, platform.announcement.admin)
 *   DELETE ?lang=ta — remove it (DRAFT only)
 * Employees play it through /api/workforce/my-announcements/[id]/voice-note.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { audit } from '@/lib/platform/audit/service';
import { readStoredFile, saveUploadedFile } from '@/lib/file-storage';
import { isAckLanguage, parseVoiceNotes } from '@/lib/platform/announcement/acknowledgement';

const AUDIO_MIME = new Set(['audio/mpeg', 'audio/mp3', 'audio/mp4', 'audio/x-m4a', 'audio/m4a', 'audio/aac', 'audio/webm', 'audio/ogg', 'audio/wav', 'audio/x-wav']);
const MAX_BYTES = 10 * 1024 * 1024; // 10MB

type Ctx = { params: Promise<{ id: string }> };

async function load(request: NextRequest, ctx: Ctx, permission: string) {
  const permErr = await checkSpecificPermission(request, permission);
  if (permErr) return { error: permErr };
  const scope = getCompanyId(request);
  if ('error' in scope) return { error: scope.error };
  const id = Number((await ctx.params).id);
  const lang = request.nextUrl.searchParams.get('lang') ?? 'en';
  if (!isAckLanguage(lang)) return { error: NextResponse.json({ error: 'Unknown language' }, { status: 400 }) };
  const row = await prisma.announcement.findFirst({ where: { id, companyId: scope.companyId, deletedAt: null } });
  if (!row) return { error: NextResponse.json({ error: 'Not found' }, { status: 404 }) };
  return { row, lang, companyId: scope.companyId };
}

export async function GET(request: NextRequest, ctx: Ctx) {
  const r = await load(request, ctx, 'platform.announcement.view');
  if ('error' in r) return r.error;
  const note = parseVoiceNotes(r.row.voiceNotesJson)[r.lang];
  if (!note) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  try {
    const bytes = await readStoredFile(note.path);
    return new NextResponse(new Uint8Array(bytes), { headers: { 'Content-Type': note.mimeType, 'Cache-Control': 'private, no-store' } });
  } catch {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
}

async function save(request: NextRequest, r: { row: { id: number; title: string; voiceNotesJson: string | null }; companyId: number }, notes: Record<string, unknown>, before: unknown) {
  const updated = await prisma.announcement.update({
    where: { id: r.row.id },
    data: { voiceNotesJson: Object.keys(notes).length ? JSON.stringify(notes) : null },
  });
  await audit({
    companyId: r.companyId, entityType: 'Announcement', entityId: r.row.id, entityRef: updated.title, action: 'UPDATE',
    actor: { userId: Number(request.headers.get('x-user-id')) || null }, before, after: updated,
  });
  return NextResponse.json({ voiceNotes: parseVoiceNotes(updated.voiceNotesJson) });
}

export async function POST(request: NextRequest, ctx: Ctx) {
  const r = await load(request, ctx, 'platform.announcement.admin');
  if ('error' in r) return r.error;
  if (r.row.status !== 'DRAFT') return NextResponse.json({ error: 'A published announcement is frozen — voice notes can only be changed on a draft' }, { status: 409 });
  const form = await request.formData().catch(() => null);
  const file = form?.get('file');
  if (!file || !(file instanceof File)) return NextResponse.json({ error: 'No file uploaded (expected multipart field "file")' }, { status: 400 });
  if (!AUDIO_MIME.has(file.type)) return NextResponse.json({ error: 'Upload an audio file: MP3, M4A, AAC, WAV, OGG or WEBM' }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ error: 'The voice note must be 10MB or smaller' }, { status: 400 });
  const path = await saveUploadedFile(Buffer.from(await file.arrayBuffer()), `announcements/${r.row.id}/voice`, file.name);
  const notes = { ...parseVoiceNotes(r.row.voiceNotesJson), [r.lang]: { path, fileName: file.name.slice(0, 260), mimeType: file.type } };
  return save(request, r, notes, r.row);
}

export async function DELETE(request: NextRequest, ctx: Ctx) {
  const r = await load(request, ctx, 'platform.announcement.admin');
  if ('error' in r) return r.error;
  if (r.row.status !== 'DRAFT') return NextResponse.json({ error: 'A published announcement is frozen — voice notes can only be changed on a draft' }, { status: 409 });
  const notes: Record<string, unknown> = { ...parseVoiceNotes(r.row.voiceNotesJson) };
  delete notes[r.lang];
  return save(request, r, notes, r.row);
}
