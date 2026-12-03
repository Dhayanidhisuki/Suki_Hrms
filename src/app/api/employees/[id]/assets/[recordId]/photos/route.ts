/**
 * GET  /api/employees/[id]/assets/[recordId]/photos — photos of one allocated asset
 * POST /api/employees/[id]/assets/[recordId]/photos — add photos (multipart:
 *      one or more `file` fields + optional `note`, e.g. "Crack on screen")
 *
 * Photos are optional. Images only (jpg/jpeg/png/webp), 10 MB each, at most
 * 20 per asset (src/lib/assetPhotos.ts). Files are saved under
 * uploads/employees/<id>/assets/<recordId>/ and served by /api/uploads.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkEmployeePermission } from '@/lib/rbac-employee';
import { saveUploadedFile, deleteStoredFile } from '@/lib/file-storage';
import { logActivity } from '@/lib/activity-log';
import { safeErrorMessage } from '@/lib/safeError';
import {
  ASSET_PHOTO_EXTENSIONS,
  ASSET_PHOTO_MAX_BYTES,
  ASSET_PHOTO_MAX_PER_ASSET,
  ASSET_PHOTO_NOTE_MAX,
  assetPhotoFolder,
  toAssetPhotoDto,
} from '@/lib/assetPhotos';

type Params = { params: Promise<{ id: string; recordId: string }> };

/** The allocation, only when it belongs to this employee (company-scoped through the employee). */
async function findAllocation(id: string, recordId: string) {
  const employeeId = Number(id);
  const allocationId = Number(recordId);
  if (!Number.isInteger(employeeId) || !Number.isInteger(allocationId)) return null;
  return prisma.employeeAssetAllocation.findFirst({
    where: { id: allocationId, employeeId },
    select: { id: true, employeeId: true },
  });
}

export async function GET(request: NextRequest, { params }: Params) {
  const permErr = await checkEmployeePermission(request);
  if (permErr) return permErr;
  const { id, recordId } = await params;

  const allocation = await findAllocation(id, recordId);
  if (!allocation) return NextResponse.json({ error: 'Asset not found' }, { status: 404 });

  const photos = await prisma.employeeAssetPhoto.findMany({
    where: { allocationId: allocation.id },
    orderBy: { createdAt: 'asc' },
  });
  return NextResponse.json({ data: photos.map(toAssetPhotoDto) });
}

export async function POST(request: NextRequest, { params }: Params) {
  const permErr = await checkEmployeePermission(request);
  if (permErr) return permErr;
  const { id, recordId } = await params;
  const performedByUserId = Number(request.headers.get('x-user-id')) || null;

  const allocation = await findAllocation(id, recordId);
  if (!allocation) return NextResponse.json({ error: 'Asset not found' }, { status: 404 });

  const form = await request.formData().catch(() => null);
  const files = (form?.getAll('file') ?? []).filter((f): f is File => f instanceof File && f.size > 0);
  if (files.length === 0) {
    return NextResponse.json({ error: 'Choose at least one photo' }, { status: 400 });
  }

  const rawNote = form?.get('note');
  const note = typeof rawNote === 'string' && rawNote.trim() ? rawNote.trim() : null;
  if (note && note.length > ASSET_PHOTO_NOTE_MAX) {
    return NextResponse.json({ error: `Note is too long (max ${ASSET_PHOTO_NOTE_MAX} characters)` }, { status: 400 });
  }

  for (const f of files) {
    const ext = `.${f.name.split('.').pop()?.toLowerCase() ?? ''}`;
    if (!(ASSET_PHOTO_EXTENSIONS as readonly string[]).includes(ext)) {
      return NextResponse.json({ error: `"${f.name}" is not a photo — only JPG, PNG or WEBP` }, { status: 400 });
    }
    if (f.size > ASSET_PHOTO_MAX_BYTES) {
      return NextResponse.json({ error: `"${f.name}" is too large — maximum 10 MB per photo` }, { status: 400 });
    }
  }

  const existing = await prisma.employeeAssetPhoto.count({ where: { allocationId: allocation.id } });
  if (existing + files.length > ASSET_PHOTO_MAX_PER_ASSET) {
    return NextResponse.json(
      { error: `An asset can have at most ${ASSET_PHOTO_MAX_PER_ASSET} photos — ${existing} already added` },
      { status: 400 }
    );
  }

  const saved: string[] = [];
  try {
    const folder = assetPhotoFolder(allocation.employeeId, allocation.id);
    for (const f of files) {
      saved.push(await saveUploadedFile(Buffer.from(await f.arrayBuffer()), folder, f.name));
    }
    await prisma.$transaction(async (tx) => {
      await tx.employeeAssetPhoto.createMany({
        data: files.map((f, i) => ({
          allocationId: allocation.id,
          storageKey: saved[i],
          originalFileName: f.name.slice(0, 260),
          fileSizeBytes: f.size,
          note,
          uploadedByUserId: performedByUserId,
        })),
      });
      await logActivity(tx, {
        employeeId: allocation.employeeId,
        activityType: 'asset_photo_added',
        module: 'assets',
        performedByUserId,
        newValue: { photos: files.length, note },
        relatedRecordId: allocation.id,
      });
    });
  } catch (err) {
    // Nothing half-saved: remove any file already written for this upload.
    await Promise.all(saved.map((key) => deleteStoredFile(key)));
    return NextResponse.json({ error: safeErrorMessage(err, 'Upload failed') }, { status: 400 });
  }

  return NextResponse.json({ added: files.length }, { status: 201 });
}
