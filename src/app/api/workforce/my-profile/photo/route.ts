/**
 * GET    /api/workforce/my-profile/photo — serves the caller's own photo bytes.
 * POST   /api/workforce/my-profile/photo — self-service profile-photo upload.
 *        Mirrors /api/employees/[id]/photo but resolves the employee from the
 *        session instead of an id + RBAC edit permission — the ESS user can
 *        only ever touch their own photo. Bytes are stored on the Employee
 *        row (profilePhoto + profilePhotoMime); profilePhotoPath holds the
 *        shared serving URL (/api/employees/<id>/photo?t=…).
 * DELETE /api/workforce/my-profile/photo — clears bytes + path.
 *
 * Images only (jpg/jpeg/png/webp), 5 MB cap — same rules as the HR-side route.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { resolveOwnEmployeeId } from '@/lib/reportingManager';
import { deleteStoredFile } from '@/lib/file-storage';
import { logActivity } from '@/lib/activity-log';
import { safeErrorMessage } from '@/lib/safeError';

const MAX_BYTES = 5 * 1024 * 1024; // 5 MB
const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.webp']);
const EXT_MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

async function requireOwnEmployee(request: NextRequest) {
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) {
    return { error: NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 }) } as const;
  }
  const id = await resolveOwnEmployeeId(userId);
  if (!id) {
    return { error: NextResponse.json({ error: 'This login has no linked employee record' }, { status: 403 }) } as const;
  }
  return { id, userId } as const;
}

export async function GET(request: NextRequest) {
  const own = await requireOwnEmployee(request);
  if ('error' in own) return own.error;

  const employee = await prisma.employee.findFirst({
    where: { id: own.id, deletedAt: null },
    select: { profilePhoto: true, profilePhotoMime: true },
  });
  if (!employee?.profilePhoto) {
    return NextResponse.json({ error: 'No photo' }, { status: 404 });
  }
  return new NextResponse(new Uint8Array(employee.profilePhoto), {
    status: 200,
    headers: {
      'Content-Type': employee.profilePhotoMime ?? 'application/octet-stream',
      'Cache-Control': 'private, max-age=300',
    },
  });
}

export async function POST(request: NextRequest) {
  const own = await requireOwnEmployee(request);
  if ('error' in own) return own.error;

  const employee = await prisma.employee.findFirst({
    where: { id: own.id, deletedAt: null },
    select: { id: true, profilePhotoPath: true },
  });
  if (!employee) return NextResponse.json({ error: 'Employee not found' }, { status: 404 });

  const form = await request.formData().catch(() => null);
  const file = form?.get('file');
  if (!file || !(file instanceof File)) {
    return NextResponse.json({ error: 'No file uploaded (expected multipart field "file")' }, { status: 400 });
  }
  if (file.size === 0) {
    return NextResponse.json({ error: 'Uploaded file is empty' }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json({ error: 'File too large — maximum 5 MB' }, { status: 400 });
  }
  const ext = `.${file.name.split('.').pop()?.toLowerCase() ?? ''}`;
  if (!IMAGE_EXTENSIONS.has(ext)) {
    return NextResponse.json({ error: 'Only JPG, PNG or WEBP images are allowed' }, { status: 400 });
  }

  try {
    const bytes = Buffer.from(await file.arrayBuffer());
    const profilePhotoPath = `/api/employees/${own.id}/photo?t=${Date.now()}`;

    await prisma.$transaction(async (tx) => {
      await tx.employee.update({
        where: { id: own.id },
        data: {
          profilePhoto: bytes,
          profilePhotoMime: EXT_MIME[ext] ?? 'application/octet-stream',
          profilePhotoPath,
        },
      });
      await logActivity(tx, {
        employeeId: own.id,
        activityType: 'profile_photo_updated',
        module: 'ess.profile',
        performedByUserId: own.userId,
        oldValue: { profilePhotoPath: employee.profilePhotoPath },
        newValue: { profilePhotoPath },
        remarks: 'Changed own profile photo via Self Service',
      });
    });

    return NextResponse.json({ profilePhotoPath });
  } catch (err) {
    return NextResponse.json({ error: safeErrorMessage(err, 'Upload failed') }, { status: 400 });
  }
}

export async function DELETE(request: NextRequest) {
  const own = await requireOwnEmployee(request);
  if ('error' in own) return own.error;

  const employee = await prisma.employee.findFirst({
    where: { id: own.id, deletedAt: null },
    select: { profilePhotoPath: true },
  });
  if (!employee) return NextResponse.json({ error: 'Employee not found' }, { status: 404 });

  // Hard delete: DB bytes are nulled AND any legacy filesystem copy
  // (pre-DB-storage uploads under /api/uploads/) is removed from disk.
  if (employee.profilePhotoPath?.startsWith('/api/uploads/')) {
    await deleteStoredFile(employee.profilePhotoPath.slice('/api/uploads/'.length));
  }

  await prisma.$transaction(async (tx) => {
    await tx.employee.update({
      where: { id: own.id },
      data: { profilePhoto: null, profilePhotoMime: null, profilePhotoPath: null },
    });
    await logActivity(tx, {
      employeeId: own.id,
      activityType: 'profile_photo_removed',
      module: 'ess.profile',
      performedByUserId: own.userId,
      oldValue: { profilePhotoPath: employee.profilePhotoPath },
      newValue: { profilePhotoPath: null },
      remarks: 'Removed own profile photo via Self Service',
    });
  });

  return NextResponse.json({ profilePhotoPath: null });
}
