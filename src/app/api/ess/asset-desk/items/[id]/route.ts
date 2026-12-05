/**
 * PUT    /api/ess/asset-desk/items/[id] — edit a register unit (tag, type,
 *        serial, specs, branch, status, purchase details). While it is with an
 *        employee its status stays as is (take it back first to mark it Under
 *        Repair or Retired) and the open allocation gets the same type, serial
 *        and specs.
 * DELETE /api/ess/asset-desk/items/[id] — only a unit never given out; one with
 *        history is marked Retired instead, so the history stays.
 * Asset managers only, own company only.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkAssetDeskPermission } from '@/lib/assetDesk.server';
import { assetItemBodySchema, isoDay } from '@/lib/assetRegister.server';
import { STATE_LABEL } from '@/lib/assetRegister';

type Ctx = { params: Promise<{ id: string }> };

async function scope(request: NextRequest, { params }: Ctx) {
  const companyId = Number(request.headers.get('x-company-id'));
  if (!Number.isInteger(companyId) || companyId <= 0) return { error: NextResponse.json({ error: 'No company on this login' }, { status: 400 }) };
  const id = Number((await params).id);
  const item = Number.isInteger(id) && id > 0 ? await prisma.assetItem.findFirst({ where: { id, companyId } }) : null;
  if (!item) return { error: NextResponse.json({ error: 'Asset not found' }, { status: 404 }) };
  return { companyId, item };
}

export async function PUT(request: NextRequest, ctx: Ctx) {
  const permErr = await checkAssetDeskPermission(request);
  if (permErr) return permErr;
  const s = await scope(request, ctx);
  if ('error' in s) return s.error;
  const { companyId, item } = s;

  const parsed = assetItemBodySchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  const b = parsed.data;
  const assetTag = b.assetTag ?? item.assetTag;

  const [master, unit, tagClash, open] = await Promise.all([
    prisma.assetMaster.findFirst({ where: { id: b.assetMasterId, deletedAt: null }, select: { id: true, isActive: true, name: true } }),
    b.unitId ? prisma.unit.findFirst({ where: { id: b.unitId, companyId, deletedAt: null }, select: { id: true } }) : null,
    prisma.assetItem.findFirst({ where: { companyId, assetTag, NOT: { id: item.id } }, select: { id: true } }),
    prisma.employeeAssetAllocation.findFirst({
      where: { assetItemId: item.id, returnedDate: null },
      select: { id: true, employee: { select: { firstName: true, lastName: true } } },
    }),
  ]);
  if (!master || (!master.isActive && master.id !== item.assetMasterId)) return NextResponse.json({ error: 'Pick an active Asset Type' }, { status: 400 });
  if (b.unitId && !unit) return NextResponse.json({ error: 'That branch is not a branch of this company' }, { status: 400 });
  if (tagClash) return NextResponse.json({ error: `Asset Tag "${assetTag}" is already in the register` }, { status: 409 });

  const holder = open ? [open.employee.firstName, open.employee.lastName].filter(Boolean).join(' ') : null;
  if (open && b.status !== item.status && b.status !== 'IN_STOCK') {
    return NextResponse.json(
      { error: `It is with ${holder}. Take it back first (Allocations → Edit → Actual Return Date), then mark it ${STATE_LABEL[b.status]}.` },
      { status: 409 },
    );
  }

  if (b.serialNumber) {
    const [itemClash, allocClash] = await Promise.all([
      prisma.assetItem.findFirst({ where: { companyId, serialNumber: b.serialNumber, NOT: { id: item.id } }, select: { assetTag: true } }),
      prisma.employeeAssetAllocation.findFirst({
        where: { serialNumber: b.serialNumber, returnedDate: null, employee: { companyId }, ...(open ? { NOT: { id: open.id } } : {}) },
        select: { employee: { select: { firstName: true, lastName: true } } },
      }),
    ]);
    if (itemClash) return NextResponse.json({ error: `Serial "${b.serialNumber}" is already in the register as ${itemClash.assetTag}` }, { status: 409 });
    if (allocClash) {
      const who = [allocClash.employee.firstName, allocClash.employee.lastName].filter(Boolean).join(' ');
      return NextResponse.json({ error: `Serial "${b.serialNumber}" is already with ${who}` }, { status: 409 });
    }
  }

  const specs = { assetMasterId: b.assetMasterId, serialNumber: b.serialNumber, make: b.make, model: b.model, ram: b.ram, rom: b.rom, os: b.os };
  const updated = await prisma.$transaction(async (tx) => {
    const row = await tx.assetItem.update({
      where: { id: item.id },
      data: {
        ...specs,
        assetTag,
        unitId: b.unitId,
        status: open ? item.status : b.status,
        purchaseDate: b.purchaseDate ? isoDay(b.purchaseDate) : null,
        purchaseValue: b.purchaseValue,
        vendor: b.vendor,
        invoiceNo: b.invoiceNo,
        warrantyUntil: b.warrantyUntil ? isoDay(b.warrantyUntil) : null,
        notes: b.notes,
      },
    });
    if (open) await tx.employeeAssetAllocation.update({ where: { id: open.id }, data: specs });
    return row;
  });
  return NextResponse.json(updated);
}

export async function DELETE(request: NextRequest, ctx: Ctx) {
  const permErr = await checkAssetDeskPermission(request);
  if (permErr) return permErr;
  const s = await scope(request, ctx);
  if ('error' in s) return s.error;
  const history = await prisma.employeeAssetAllocation.count({ where: { assetItemId: s.item.id } });
  if (history > 0) {
    return NextResponse.json(
      { error: `${s.item.assetTag} was given out before. Set its Status to Retired instead of deleting, so its history stays.` },
      { status: 409 },
    );
  }
  await prisma.assetItem.delete({ where: { id: s.item.id } });
  return NextResponse.json({ message: 'Deleted' });
}
