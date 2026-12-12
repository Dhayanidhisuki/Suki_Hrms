/**
 * POST /api/workforce/my-announcements/[id]/acknowledge — the signed-in
 * employee agrees to an announcement that asks for acknowledgement.
 *
 * Body (all optional): { language: 'en'|'ta'|'hi', listenedInFull, listenSource:
 * 'TTS'|'VOICE_NOTE', openedAt (ISO), channel: 'DESKTOP'|'MOBILE' }.
 * The agreement line, content fingerprint, time, IP and browser are taken on
 * the server — never from the client. Idempotent: a second call returns the
 * first record unchanged (200, created: false).
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { resolveOwnEmployeeId } from '@/lib/reportingManager';
import { channelOf, cleanAckBody, clientIp, inAudience, recordAcknowledgement } from '@/lib/platform/announcement/acknowledgement';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const ownEmployeeId = await resolveOwnEmployeeId(userId);
  if (!ownEmployeeId) return NextResponse.json({ error: 'This login has no linked employee record' }, { status: 403 });

  const id = Number((await params).id);
  const a = await prisma.announcement.findFirst({
    where: { id, companyId: scope.companyId, status: 'PUBLISHED', deletedAt: null },
    select: {
      id: true, title: true, body: true, ackMode: true, ackText: true, translationsJson: true, voiceNotesJson: true,
      attachmentPath: true, audienceScopeType: true, audienceScopeValues: true,
    },
  });
  if (!a || !(await inAudience(scope.companyId, ownEmployeeId, a))) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (a.ackMode === 'NONE') return NextResponse.json({ error: 'This announcement does not ask for acknowledgement' }, { status: 409 });

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const userAgent = request.headers.get('user-agent');
  const { record, created } = await recordAcknowledgement(scope.companyId, ownEmployeeId, a, {
    ...cleanAckBody(body),
    channel: channelOf(body.channel, userAgent),
    userAgent,
    ipAddress: clientIp(request),
    userId,
  });
  return NextResponse.json({
    created,
    acknowledgement: {
      id: record.id, acknowledgedAt: record.acknowledgedAt, language: record.language,
      listenedInFull: record.listenedInFull, channel: record.channel,
    },
  });
}
