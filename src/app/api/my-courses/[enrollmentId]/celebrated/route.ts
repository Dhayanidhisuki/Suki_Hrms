/**
 * POST /api/my-courses/[enrollmentId]/celebrated — the learner has seen the
 * course completion celebration (Online Learning BRD FR-27), so it does not
 * play again.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { learningAuth, callerEmployeeId } from '@/lib/learning/shared';

type Ctx = { params: Promise<{ enrollmentId: string }> };

export async function POST(request: NextRequest, { params }: Ctx) {
  const auth = learningAuth(request);
  if ('error' in auth) return auth.error;
  const me = await callerEmployeeId(auth.companyId, auth.actor);
  if (!me) return NextResponse.json({ error: 'This login has no linked employee record' }, { status: 403 });
  const id = Number((await params).enrollmentId);
  await prisma.courseEnrollment.updateMany({
    where: { id, companyId: auth.companyId, employeeId: me, status: 'COMPLETED', celebratedAt: null },
    data: { celebratedAt: new Date() },
  });
  return NextResponse.json({ ok: true });
}
