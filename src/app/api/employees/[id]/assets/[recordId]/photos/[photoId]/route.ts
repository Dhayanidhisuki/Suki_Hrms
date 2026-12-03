/**
 * DELETE /api/employees/[id]/assets/[recordId]/photos/[photoId] — remove one
 * asset photo (the row and its file).
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkEmployeePermission } from '@/lib/rbac-employee';
import { deleteStoredFile } from '@/lib/file-storage';
import { logActivity } from '@/lib/activity-log';

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; recordId: string; photoId: string }> }
) {
  const permErr = await checkEmployeePermission(request);
  if (permErr) return permErr;
  const { id, recordId, photoId } = await params;
  const employeeId = Number(id);
  const allocationId = Number(recordId);
  const performedByUserId = Number(request.headers.get('x-user-id')) || null;
  if (![employeeId, allocationId, Number(photoId)].every(Number.isInteger)) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  const photo = await prisma.employeeAssetPhoto.findFirst({
    where: { id: Number(photoId), allocationId, allocation: { employeeId } },
  });
  if (!photo) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  await prisma.$transaction(async (tx) => {
    await tx.employeeAssetPhoto.delete({ where: { id: photo.id } });
    await logActivity(tx, {
      employeeId,
      activityType: 'asset_photo_deleted',
      module: 'assets',
      performedByUserId,
      oldValue: { fileName: photo.originalFileName, note: photo.note },
      relatedRecordId: allocationId,
    });
  });
  await deleteStoredFile(photo.storageKey);

  return NextResponse.json({ message: 'Deleted' });
}
