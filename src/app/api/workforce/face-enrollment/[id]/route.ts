/**
 * Workforce › Face Enrollment — one set of face photos (workforce.face.manage).
 *
 * GET  /api/workforce/face-enrollment/[id]
 *      The set's photos and scores, next to what HR compares them with: the
 *      profile photo and the employee's last few punch selfies.
 * POST /api/workforce/face-enrollment/[id]  { action: 'confirm' | 'reject', note? }
 *      confirm — the photos show the right person (leaves "To check").
 *      reject  — wrong person or poor photos: deleted; the employee takes
 *                them again and sees the note. A reason is required.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { confirmEnrollment, rejectEnrollment } from '@/lib/faceEnrollment';
import { ENROLL_POSES } from '@/lib/faceScoring';
import { empId } from '@/lib/employeeId';

const poseOrder = (p: string) => { const i = (ENROLL_POSES as readonly string[]).indexOf(p); return i < 0 ? 99 : i; };

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkSpecificPermission(request, 'workforce.face.manage');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const id = Number((await params).id);

  const enr = await prisma.faceEnrollment.findFirst({
    where: { id, companyId: scope.companyId },
    select: {
      id: true, employeeId: true, status: true, origin: true, consistency: true, galleryScore: true,
      submittedAt: true, reviewedAt: true, reviewNote: true, hrCheckedAt: true,
      samples: { where: { pose: { not: 'auto' } }, select: { pose: true, photo: true } },
    },
  });
  if (!enr) return NextResponse.json({ error: 'Face photos not found' }, { status: 404 });

  const [emp, punches] = await Promise.all([
    prisma.employee.findUnique({
      where: { id: enr.employeeId },
      select: { id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true, faceConsentAt: true, profilePhoto: true, profilePhotoMime: true },
    }),
    prisma.attendanceSourceDay.findMany({
      where: { employeeId: enr.employeeId, source: 'hrms', inPhoto: { not: null } },
      orderBy: { date: 'desc' },
      take: 3,
      select: { date: true, inPhoto: true, inPhotoCheck: true, inPhotoScore: true },
    }),
  ]);

  return NextResponse.json({
    id: enr.id,
    status: enr.status,
    origin: enr.origin,
    consistency: enr.consistency,
    galleryScore: enr.galleryScore,
    submittedAt: enr.submittedAt.toISOString(),
    hrChecked: !!enr.hrCheckedAt,
    reviewNote: enr.reviewNote,
    samples: [...enr.samples].sort((a, b) => poseOrder(a.pose) - poseOrder(b.pose)),
    employee: emp ? {
      id: emp.id,
      code: empId(emp),
      name: `${emp.firstName} ${emp.lastName ?? ''}`.trim(),
      consented: !!emp.faceConsentAt,
      profilePhoto: emp.profilePhoto ? `data:${emp.profilePhotoMime ?? 'image/jpeg'};base64,${Buffer.from(emp.profilePhoto).toString('base64')}` : null,
    } : null,
    recentPunches: punches.map((p) => ({ date: p.date.toISOString().slice(0, 10), photo: p.inPhoto, check: p.inPhotoCheck, score: p.inPhotoScore })),
  });
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const permErr = await checkSpecificPermission(request, 'workforce.face.manage');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const id = Number((await params).id);
  const body = await request.json().catch(() => null);
  const action = body?.action;
  const userId = Number(request.headers.get('x-user-id')) || null;
  if (action === 'confirm') {
    const r = await confirmEnrollment({ id, companyId: scope.companyId, userId });
    return r.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: r.error }, { status: r.status });
  }
  if (action === 'reject') {
    const note = typeof body?.note === 'string' ? body.note.trim().slice(0, 500) : '';
    if (!note) return NextResponse.json({ error: 'Say why, so the employee knows what to fix.' }, { status: 400 });
    const r = await rejectEnrollment({ id, companyId: scope.companyId, userId, note });
    return r.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: r.error }, { status: r.status });
  }
  return NextResponse.json({ error: "action must be 'confirm' or 'reject'" }, { status: 400 });
}
