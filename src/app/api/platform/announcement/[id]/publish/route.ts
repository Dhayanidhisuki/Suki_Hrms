/**
 * POST /api/platform/announcement/[id]/publish — DRAFT → PUBLISHED
 *
 * Publishing does two things: it makes the item visible on /ess/announcements,
 * and it raises ANNOUNCEMENT_PUBLISHED so every active employee gets the bell
 * notification the MoM asks for. The actual work is shared with the scheduled-
 * announcement background job — see publishAnnouncement().
 */

import { NextRequest, NextResponse } from 'next/server';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { publishAnnouncement } from '@/lib/platform/announcement/publish';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const permErr = await checkSpecificPermission(request, 'platform.announcement.admin');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const id = Number((await params).id);
  const userId = Number(request.headers.get('x-user-id')) || null;

  const result = await publishAnnouncement(id, scope.companyId, userId);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });

  return NextResponse.json({ ...result.announcement, notified: result.notified });
}
