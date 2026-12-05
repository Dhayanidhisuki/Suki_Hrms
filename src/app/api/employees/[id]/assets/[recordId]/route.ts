/**
 * PUT    /api/employees/[id]/assets/[recordId]   — update (incl. setting
 *                                                    Actual Return Date).
 *        A register unit (assetItemId) keeps its link; taking it back moves it
 *        to the employee's branch, and re-opening is refused while the unit is
 *        with someone else.
 * DELETE /api/employees/[id]/assets/[recordId]   — remove a mistaken entry
 *                                                    (its photos too)
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkEmployeePermission } from '@/lib/rbac-employee';
import { assetAllocationSchema } from '@/lib/validations/employee';
import { logActivity } from '@/lib/activity-log';
import { deleteStoredFile } from '@/lib/file-storage';
import { moveItemToEmployeeBranch } from '@/lib/assetRegister.server';

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; recordId: string }> }
) {
  const permErr = await checkEmployeePermission(request);
  if (permErr) return permErr;
  const { id, recordId } = await params;
  const employeeId = parseInt(id);
  const performedByUserId = Number(request.headers.get('x-user-id')) || null;

  const existing = await prisma.employeeAssetAllocation.findFirst({ where: { id: parseInt(recordId), employeeId } });
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  const parsed = assetAllocationSchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  // The link to a register unit is never changed here.
  const { assetItemId: _link, ...data } = parsed.data;
  void _link;
  const returning = !existing.returnedDate && !!data.returnedDate;
  const reopening = !!existing.returnedDate && !data.returnedDate;
  if (existing.assetItemId && reopening) {
    const busy = await prisma.employeeAssetAllocation.findFirst({
      where: { assetItemId: existing.assetItemId, returnedDate: null, NOT: { id: existing.id } },
      select: { id: true },
    });
    if (busy) return NextResponse.json({ error: 'This asset is now with someone else — allocate another one instead.' }, { status: 409 });
  }

  if (data.serialNumber && !data.returnedDate) {
    const clash = await prisma.employeeAssetAllocation.findFirst({
      where: { serialNumber: data.serialNumber, returnedDate: null, NOT: { id: existing.id } },
    });
    if (clash) {
      return NextResponse.json(
        { error: `Serial number "${data.serialNumber}" is already on an active allocation` },
        { status: 409 }
      );
    }
  }

  const record = await prisma.$transaction(async (tx) => {
    const updated = await tx.employeeAssetAllocation.update({ where: { id: existing.id }, data });
    if (existing.assetItemId && returning) await moveItemToEmployeeBranch(tx, existing.assetItemId, employeeId);
    await logActivity(tx, {
      employeeId,
      activityType: data.returnedDate ? 'asset_returned' : 'asset_updated',
      module: 'assets',
      performedByUserId,
      oldValue: { serialNumber: existing.serialNumber },
      newValue: { serialNumber: data.serialNumber, returnedDate: data.returnedDate },
      relatedRecordId: existing.id,
    });
    return updated;
  });

  return NextResponse.json(record);
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; recordId: string }> }
) {
  const permErr = await checkEmployeePermission(request);
  if (permErr) return permErr;
  const { id, recordId } = await params;
  const employeeId = parseInt(id);
  const performedByUserId = Number(request.headers.get('x-user-id')) || null;

  const existing = await prisma.employeeAssetAllocation.findFirst({ where: { id: parseInt(recordId), employeeId } });
  if (!existing) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  // Its photo rows go with it (ON DELETE CASCADE); their files are removed below.
  const photos = await prisma.employeeAssetPhoto.findMany({ where: { allocationId: existing.id }, select: { storageKey: true } });

  await prisma.$transaction(async (tx) => {
    await tx.employeeAssetAllocation.delete({ where: { id: existing.id } });
    await logActivity(tx, {
      employeeId,
      activityType: 'asset_deleted',
      module: 'assets',
      performedByUserId,
      oldValue: { serialNumber: existing.serialNumber },
      relatedRecordId: existing.id,
    });
  });
  await Promise.all(photos.map((p) => deleteStoredFile(p.storageKey)));

  return NextResponse.json({ message: 'Deleted' });
}
