/** GET /api/chat/me — what the signed-in login may do in Chat. */

import { NextRequest, NextResponse } from 'next/server';
import { canCreateGroups, canModerate, getChatActor } from '@/lib/chat';

export async function GET(request: NextRequest) {
  const r = await getChatActor(request);
  if ('error' in r) return r.error;
  const { actor } = r;
  return NextResponse.json({
    userId: actor.userId,
    employeeId: actor.employeeId,
    canCreateGroups: canCreateGroups(actor),
    canModerate: canModerate(actor),
  });
}
