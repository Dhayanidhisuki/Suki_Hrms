/**
 * POST /api/workforce/attendance/mail-schedule/preview   Body: { kind }
 *   Renders one sample of each mail the chosen run would send, from today's
 *   real attendance, for the page's preview. Nothing is sent or saved.
 *   The sample employee is the signed-in user's own record when they have
 *   one, otherwise the first employee who punched.
 *
 * Permission: workforce.attendance.view.
 */

import { NextRequest, NextResponse } from 'next/server';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { MAIL_KINDS, previewRun, type MailKind } from '@/lib/attendanceMail/send';

export async function POST(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'workforce.attendance.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const body = await request.json().catch(() => null);
  const kind = body?.kind as MailKind;
  if (!MAIL_KINDS.includes(kind)) return NextResponse.json({ error: 'Unknown mail' }, { status: 400 });

  try {
    const result = await previewRun(scope.companyId, kind, Number(request.headers.get('x-user-id')) || null);
    return NextResponse.json(result);
  } catch (err) {
    console.error('[attendance-mail] preview failed', err);
    return NextResponse.json({ error: 'Could not build the preview' }, { status: 500 });
  }
}
