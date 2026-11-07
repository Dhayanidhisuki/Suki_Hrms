/**
 * Field tracking — the signed-in employee's own side.
 *
 * GET  /api/ess/location  → { enabled, consented, onDuty, intervalSeconds }
 *      Whether this browser should be sending positions right now.
 * POST /api/ess/location  { agree: boolean }
 *      Record (or withdraw) the employee's consent to on-duty location
 *      sharing. Without consent nothing is recorded.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { resolveOwnEmployeeId } from '@/lib/reportingManager';
import { trackingState } from '@/lib/locationTracking';

async function ownEmployee(request: NextRequest) {
  const userId = Number(request.headers.get('x-user-id'));
  const scope = getCompanyId(request);
  if ('error' in scope) return { error: scope.error };
  const employeeId = userId ? await resolveOwnEmployeeId(userId) : null;
  if (!employeeId) return { error: NextResponse.json({ error: 'No linked employee record' }, { status: 403 }) };
  return { employeeId, companyId: scope.companyId };
}

export async function GET(request: NextRequest) {
  const own = await ownEmployee(request);
  if ('error' in own) return own.error;
  return NextResponse.json(await trackingState(own.employeeId));
}

export async function POST(request: NextRequest) {
  const own = await ownEmployee(request);
  if ('error' in own) return own.error;
  const body = await request.json().catch(() => null);
  if (typeof body?.agree !== 'boolean') return NextResponse.json({ error: 'agree (true/false) is required' }, { status: 400 });
  await prisma.employee.update({
    where: { id: own.employeeId },
    data: { locationConsentAt: body.agree ? new Date() : null },
  });
  return NextResponse.json(await trackingState(own.employeeId));
}
