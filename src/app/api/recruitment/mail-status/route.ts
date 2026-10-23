/**
 * GET /api/recruitment/mail-status — is outgoing mail set up, for the
 * Recruitment pages' "email not connected" banner. Says which provider and
 * sender is in effect and how the last test went; never any credentials.
 */

import { NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { resolveMailConfig } from '@/lib/email/mailConfig';

export async function GET() {
  const config = await resolveMailConfig();
  const saved =
    config?.source === 'database'
      ? await prisma.mailSettings.findFirst({ where: { isActive: true }, orderBy: { id: 'asc' }, select: { lastTestAt: true, lastTestOk: true, lastTestError: true } })
      : null;
  return NextResponse.json({
    configured: config !== null,
    provider: config?.provider ?? null,
    source: config?.source ?? null,
    from: config?.from ?? null,
    lastTestAt: saved?.lastTestAt ?? null,
    lastTestOk: saved?.lastTestOk ?? null,
    lastTestError: saved?.lastTestError ?? null,
  });
}
