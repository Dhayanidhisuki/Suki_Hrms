/**
 * GET  /api/employees/[id]/assets   — list asset allocations
 * POST /api/employees/[id]/assets   — allocate an asset
 *
 * A serial number, when provided, must not already be on another active
 * (unreturned) allocation — prevents the same physical unit being handed to
 * two employees at once.
 *
 * `assetItemId` (ESS Asset Desk → "From stock"): the register unit handed
 * over. It must be the employee's company's, In Stock and with nobody; the
 * allocation takes its asset type and serial, and the unit moves to the
 * employee's branch (src/lib/assetRegister.ts).
 *
 * Without `assetItemId` (allocating by asset type), an open allocation takes
 * an idle unit of that type from the company's stock — the one with the typed
 * serial, else one at the employee's branch first. No idle unit → refused:
 * stock is set by Total Quantity in Masters > Asset Masters (2026-12-04).
 * A record entered already returned (history) takes no stock.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkEmployeePermission } from '@/lib/rbac-employee';
import { assetAllocationSchema } from '@/lib/validations/employee';
import { logActivity } from '@/lib/activity-log';
import { employeeUnitId, moveItemToEmployeeBranch, stockUnitsOf } from '@/lib/assetRegister.server';
import { STATE_LABEL, isItemStatus, pickIdleUnit } from '@/lib/assetRegister';

class StockTakenError extends Error {}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const permErr = await checkEmployeePermission(request);
  if (permErr) return permErr;
  const { id } = await params;
  const data = await prisma.employeeAssetAllocation.findMany({
    where: { employeeId: parseInt(id) },
    include: { assetMaster: { select: { name: true } }, _count: { select: { photos: true } } },
    orderBy: { allocatedDate: 'desc' },
  });
  return NextResponse.json({
    data: data.map(({ _count, ...row }) => ({ ...row, assetTypeName: row.assetMaster.name, photoCount: _count.photos })),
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

  const employee = await prisma.employee.findFirst({ where: { id: employeeId, deletedAt: null }, select: { id: true, companyId: true } });
  if (!employee) return NextResponse.json({ error: 'Employee not found' }, { status: 404 });

  const parsed = assetAllocationSchema.safeParse(await request.json());
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }

  const { assetItemId: pickedItemId, ...data } = parsed.data;
  let assetItemId = pickedItemId;
  let autoPicked = false;
  if (!assetItemId && !data.returnedDate) {
    const units = await stockUnitsOf(employee.companyId, data.assetMasterId);
    const serial = data.serialNumber?.trim().toLowerCase();
    const bySerial = serial ? units.find((u) => u.serialNumber?.trim().toLowerCase() === serial) : undefined;
    const unit = bySerial ?? pickIdleUnit(units, await employeeUnitId(prisma, employeeId));
    if (!unit) {
      const type = await prisma.assetMaster.findFirst({ where: { id: data.assetMasterId }, select: { name: true } });
      return NextResponse.json(
        { error: `No idle ${type?.name ?? 'asset of this type'} left — add stock in Asset Masters (Total Quantity) first.` },
        { status: 409 }
      );
    }
    assetItemId = unit.id;
    autoPicked = !bySerial;
  }
  if (assetItemId) {
    const item = await prisma.assetItem.findFirst({ where: { id: assetItemId, companyId: employee.companyId } });
    if (!item) return NextResponse.json({ error: 'That stock asset was not found' }, { status: 404 });
    if (item.status !== 'IN_STOCK') {
      const label = isItemStatus(item.status) ? STATE_LABEL[item.status] : item.status;
      return NextResponse.json({ error: `${item.assetTag} is ${label} — only In Stock assets can be given out` }, { status: 409 });
    }
    const busy = await prisma.employeeAssetAllocation.findFirst({ where: { assetItemId: item.id, returnedDate: null }, select: { id: true } });
    if (busy) return NextResponse.json({ error: `${item.assetTag} is already with someone` }, { status: 409 });
    data.assetMasterId = item.assetMasterId;
    // A unit picked by type keeps a serial typed on the form; one picked by the user brings its own.
    data.serialNumber = autoPicked ? data.serialNumber || item.serialNumber : (item.serialNumber ?? data.serialNumber);
  }

  if (data.serialNumber) {
    const clash = await prisma.employeeAssetAllocation.findFirst({
      where: { serialNumber: data.serialNumber, returnedDate: null },
    });
    if (clash) {
      return NextResponse.json(
        { error: `Serial number "${data.serialNumber}" is already on an active allocation` },
        { status: 409 }
      );
    }
  }

  let record;
  try {
    record = await prisma.$transaction(async (tx) => {
      const created = await tx.employeeAssetAllocation.create({ data: { employeeId, ...data, assetItemId: assetItemId ?? null } });
      if (assetItemId) {
        // Two people allocating the last idle unit at once: only one may keep it.
        const holders = await tx.employeeAssetAllocation.count({ where: { assetItemId, returnedDate: null } });
        if (holders > 1) throw new StockTakenError();
        await moveItemToEmployeeBranch(tx, assetItemId, employeeId);
      }
      await logActivity(tx, {
        employeeId,
        activityType: 'asset_allocated',
        module: 'assets',
        performedByUserId,
        newValue: { assetMasterId: data.assetMasterId, serialNumber: data.serialNumber, ...(assetItemId ? { assetItemId } : {}) },
        relatedRecordId: created.id,
      });
      return created;
    });
  } catch (err) {
    if (err instanceof StockTakenError) {
      return NextResponse.json({ error: 'That unit was just given to someone else — save again.' }, { status: 409 });
    }
    throw err;
  }

  return NextResponse.json(record, { status: 201 });
}
