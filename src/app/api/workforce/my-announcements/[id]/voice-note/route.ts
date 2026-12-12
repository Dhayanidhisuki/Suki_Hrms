/**
 * GET /api/workforce/my-announcements/[id]/voice-note?lang=ta — plays HR's
 * recorded voice note for an announcement the signed-in employee can see.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { resolveOwnEmployeeId } from '@/lib/reportingManager';
import { readStoredFile } from '@/lib/file-storage';
import { inAudience, isAckLanguage, parseVoiceNotes } from '@/lib/platform/announcement/acknowledgement';

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const id = Number((await params).id);
  const lang = request.nextUrl.searchParams.get('lang') ?? 'en';
  const a = await prisma.announcement.findFirst({
    where: { id, companyId: scope.companyId, status: 'PUBLISHED', deletedAt: null },
    select: { voiceNotesJson: true, audienceScopeType: true, audienceScopeValues: true },
  });
  const notFound = NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (!a || !isAckLanguage(lang)) return notFound;
  // A login with no employee record (HR / admin) sees company-wide items only, as on the list.
  const ownEmployeeId = await resolveOwnEmployeeId(userId);
  if (ownEmployeeId ? !(await inAudience(scope.companyId, ownEmployeeId, a)) : !!a.audienceScopeType) return notFound;
  const note = parseVoiceNotes(a.voiceNotesJson)[lang];
  if (!note) return notFound;
  try {
    const bytes = await readStoredFile(note.path);
    return new NextResponse(new Uint8Array(bytes), {
      headers: { 'Content-Type': note.mimeType, 'Content-Length': String(bytes.length), 'Cache-Control': 'private, max-age=3600' },
    });
  } catch {
    return notFound;
  }
}
