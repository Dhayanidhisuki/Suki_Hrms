/**
 * POST /api/ess/face/consent  { agree: boolean }
 * The employee agrees to keep face photos for the punch photo check, or
 * withdraws: every face photo of theirs is then deleted, and punches are
 * compared with the profile photo again.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ownEmployee } from '@/lib/essSelf';
import { faceState, removeFaceData } from '@/lib/faceEnrollment';

export async function POST(request: NextRequest) {
  const own = await ownEmployee(request);
  if ('error' in own) return own.error;
  const body = await request.json().catch(() => null);
  if (typeof body?.agree !== 'boolean') return NextResponse.json({ error: 'agree (true/false) is required' }, { status: 400 });

  if (!body.agree) await removeFaceData(own.employeeId, own.userId, 'Consent withdrawn by the employee');
  await prisma.employee.update({ where: { id: own.employeeId }, data: { faceConsentAt: body.agree ? new Date() : null } });
  return NextResponse.json(await faceState(own.employeeId));
}
