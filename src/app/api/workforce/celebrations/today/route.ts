/**
 * GET /api/workforce/celebrations/today — today's (IST) birthdays in the
 * signed-in user's company, for the birthday popup every user sees on login
 * (src/components/ess/BirthdayPopup.tsx).
 *
 * Self-service like /api/workforce/celebrations: any signed-in user of the
 * company, no permission grant. Returns names, designation / department and
 * whether a photo is on file; the photo itself comes from ./photo, which
 * serves only today's birthday people.
 */

import { NextRequest, NextResponse } from 'next/server';
import { getCompanyId } from '@/lib/companyScope';
import { birthdaysOn, istTodayIso } from '@/lib/birthdays';
import { resolveOwnEmployeeId } from '@/lib/reportingManager';

export async function GET(request: NextRequest) {
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const date = istTodayIso();
  const [people, ownId] = await Promise.all([birthdaysOn(scope.companyId, date), resolveOwnEmployeeId(userId).catch(() => null)]);
  return NextResponse.json({
    date,
    people: people.map((p) => ({
      id: p.id,
      name: p.name,
      firstName: p.firstName,
      designation: p.designation,
      department: p.department,
      hasPhoto: p.hasPhoto,
      isMe: p.id === ownId,
    })),
  });
}
