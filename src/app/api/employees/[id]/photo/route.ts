/**
 * GET    /api/employees/[id]/photo — serves the stored profile photo bytes
 *        (Employee.profilePhoto). Anyone with employee.view may read; the
 *        employee themselves may always read their own photo (so ESS
 *        surfaces render the avatar even without that permission).
 * POST   /api/employees/[id]/photo — multipart upload (`file` field). The
 *        image bytes are stored on the Employee row itself (profilePhoto +
 *        profilePhotoMime) so the photo survives deploys/filesystem loss;
 *        profilePhotoPath holds this route's serving URL for consumers.
 * DELETE /api/employees/[id]/photo — clears bytes + path.
 *
 * Images only (jpg/jpeg/png/webp), 5 MB cap.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkEmployeePermission } from '@/lib/rbac-employee';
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

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const employeeId = parseInt(id);

  const permErr = await checkEmployeePermission(request);
  if (permErr) {
    // No employee.view — still allow the owner to fetch their own photo.
    const userId = Number(request.headers.get('x-user-id'));
    const ownId = userId ? await resolveOwnEmployeeId(userId) : null;
    if (ownId !== employeeId) return permErr;
  }

  const employee = await prisma.employee.findFirst({
    where: { id: employeeId, deletedAt: null },
    select: { profilePhoto: true, profilePhotoMime: true },
  });
  if (!employee?.profilePhoto) {
    return NextResponse.json({ error: 'No photo' }, { status: 404 });
  }

  return new NextResponse(new Uint8Array(employee.profilePhoto), {
    status: 200,
    headers: {
      'Content-Type': employee.profilePhotoMime ?? 'application/octet-stream',
      // Short private cache — the ?t= param on profilePhotoPath busts it on upload.
      'Cache-Control': 'private, max-age=300',
    },
  });
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const permErr = await checkEmployeePermission(request);
  if (permErr) return permErr;

  const { id } = await params;
  const employeeId = parseInt(id);
  const performedByUserId = Number(request.headers.get('x-user-id')) || null;

  const employee = await prisma.employee.findFirst({ where: { id: employeeId, deletedAt: null }, select: { id: true, profilePhotoPath: true } });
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
    const profilePhotoPath = `/api/employees/${employeeId}/photo?t=${Date.now()}`;

    await prisma.$transaction(async (tx) => {
      await tx.employee.update({
        where: { id: employeeId },
        data: {
          profilePhoto: bytes,
          profilePhotoMime: EXT_MIME[ext] ?? 'application/octet-stream',
          profilePhotoPath,
        },
      });
      await logActivity(tx, {
        employeeId,
        activityType: 'profile_photo_updated',
        module: 'basic',
        performedByUserId,
        oldValue: { profilePhotoPath: employee.profilePhotoPath },
        newValue: { profilePhotoPath },
      });
    });

    return NextResponse.json({ profilePhotoPath });
  } catch (err) {
    return NextResponse.json({ error: safeErrorMessage(err, 'Upload failed') }, { status: 400 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const permErr = await checkEmployeePermission(request);
  if (permErr) return permErr;

  const { id } = await params;
  const employeeId = parseInt(id);
  const performedByUserId = Number(request.headers.get('x-user-id')) || null;

  const employee = await prisma.employee.findFirst({ where: { id: employeeId, deletedAt: null }, select: { profilePhotoPath: true } });
  if (!employee) return NextResponse.json({ error: 'Employee not found' }, { status: 404 });

  // Hard delete: DB bytes are nulled AND any legacy filesystem copy
  // (pre-DB-storage uploads under /api/uploads/) is removed from disk.
  if (employee.profilePhotoPath?.startsWith('/api/uploads/')) {
    await deleteStoredFile(employee.profilePhotoPath.slice('/api/uploads/'.length));
  }

  await prisma.$transaction(async (tx) => {
    await tx.employee.update({
      where: { id: employeeId },
      data: { profilePhoto: null, profilePhotoMime: null, profilePhotoPath: null },
    });
    await logActivity(tx, {
      employeeId,
      activityType: 'profile_photo_removed',
      module: 'basic',
      performedByUserId,
      oldValue: { profilePhotoPath: employee.profilePhotoPath },
      newValue: { profilePhotoPath: null },
    });
  });

  return NextResponse.json({ profilePhotoPath: null });
}
