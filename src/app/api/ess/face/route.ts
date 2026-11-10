/**
 * Face photos for the punch photo check — the signed-in employee's own side.
 *
 * GET  /api/ess/face  → FaceState (src/lib/faceEnrollment.ts)
 * POST /api/ess/face  { photos: [{ pose, photo }] }  — five photos (front,
 *      left, right, up, down) as JPEG/PNG data URLs. Needs consent first.
 *      Allowed for a first set, or while HR has allowed an update (409
 *      otherwise). The set is in use at once; HR checks it afterwards.
 *      422 with per-pose problems when a photo must be retaken.
 */

import { NextRequest, NextResponse, after } from 'next/server';
import { prisma } from '@/lib/prisma';
import { ownEmployee } from '@/lib/essSelf';
import { faceState, recheckRecentPunches, submitEnrollment } from '@/lib/faceEnrollment';

export async function GET(request: NextRequest) {
  const own = await ownEmployee(request);
  if ('error' in own) return own.error;
  return NextResponse.json(await faceState(own.employeeId));
}

export async function POST(request: NextRequest) {
  const own = await ownEmployee(request);
  if ('error' in own) return own.error;
  const emp = await prisma.employee.findUnique({ where: { id: own.employeeId }, select: { faceConsentAt: true } });
  if (!emp?.faceConsentAt) return NextResponse.json({ error: 'Agree to the use of your face photos first.' }, { status: 409 });

  const body = await request.json().catch(() => null);
  if (!Array.isArray(body?.photos)) return NextResponse.json({ error: 'photos is required' }, { status: 400 });

  const result = await submitEnrollment({ companyId: own.companyId, employeeId: own.employeeId, origin: 'self', userId: own.userId, photos: body.photos });
  if (!result.ok) return NextResponse.json({ error: result.error, problems: result.problems ?? null }, { status: result.status });
  after(() => recheckRecentPunches(own.employeeId).catch(() => {}));
  return NextResponse.json({ ok: true, state: await faceState(own.employeeId) });
}
