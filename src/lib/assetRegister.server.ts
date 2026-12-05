/**
 * Server half of the asset register (assetRegister.ts / assetRegisterBulk.ts):
 * loads what the bulk check needs, writes checked units in one transaction,
 * moves a unit to its holder's branch, and counts stock per asset type for
 * Masters > Asset Masters. Callers check access first (Asset Desk APIs:
 * checkAssetDeskPermission; asset masters: checkMasterPermission).
 */

import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { prisma } from './prisma';
import { logActivity } from './activity-log';
import { planDrafts, type BulkContext, type PlannedUnit } from './assetRegisterBulk';
import { quantityChange, type StockUnit } from './assetRegister';

const fullName = (e: { firstName: string | null; lastName: string | null }) => [e.firstName, e.lastName].filter(Boolean).join(' ').trim();

/** Today in India as YYYY-MM-DD. */
export const todayIst = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

export const isoDay = (d: string) => new Date(`${d.slice(0, 10)}T00:00:00.000Z`);

export async function loadBulkContext(companyId: number): Promise<BulkContext> {
  const [masters, units, employees, items, open] = await Promise.all([
    prisma.assetMaster.findMany({ where: { deletedAt: null } }),
    prisma.unit.findMany({ where: { companyId, deletedAt: null }, select: { id: true, name: true, code: true } }),
    prisma.employee.findMany({
      where: { companyId, deletedAt: null },
      select: {
        id: true,
        employeeCode: true,
        oldEmployeeCode: true,
        firstName: true,
        lastName: true,
        isActive: true,
        jobInfos: { where: { effectiveTo: null }, take: 1, select: { unitId: true } },
      },
    }),
    prisma.assetItem.findMany({ where: { companyId }, select: { id: true, assetTag: true, serialNumber: true } }),
    prisma.employeeAssetAllocation.findMany({
      where: { returnedDate: null, employee: { companyId, deletedAt: null } },
      select: {
        id: true,
        employeeId: true,
        assetMasterId: true,
        assetItemId: true,
        serialNumber: true,
        employee: { select: { firstName: true, lastName: true } },
      },
    }),
  ]);
  const itemIds = new Set(items.map((i) => i.id));
  const unlinked = (a: (typeof open)[number]) => a.assetItemId == null || !itemIds.has(a.assetItemId);
  return {
    masters: masters.map((m) => ({ ...m, defaultValue: m.defaultValue === null ? null : m.defaultValue.toString() })),
    units,
    employees: employees.map((e) => ({
      id: e.id,
      codes: [e.oldEmployeeCode, e.employeeCode].filter((c): c is string => !!c && !!c.trim()),
      name: fullName(e),
      isActive: e.isActive,
      unitId: e.jobInfos[0]?.unitId ?? null,
    })),
    takenTags: items.map((i) => i.assetTag),
    itemSerials: items.filter((i) => i.serialNumber).map((i) => ({ serial: i.serialNumber as string, tag: i.assetTag })),
    openSerials: open
      .filter((a) => a.serialNumber)
      .map((a) => ({ serial: a.serialNumber as string, employeeId: a.employeeId, holder: fullName(a.employee), allocationId: a.id, unlinked: unlinked(a) })),
    unlinkedOpen: open.filter(unlinked).map((a) => ({ id: a.id, employeeId: a.employeeId, assetMasterId: a.assetMasterId, serialNumber: a.serialNumber })),
    today: todayIst(),
  };
}

const itemData = (companyId: number, u: PlannedUnit, userId: number | null) => ({
  companyId,
  assetMasterId: u.assetMasterId,
  assetTag: u.assetTag,
  serialNumber: u.serialNumber,
  make: u.make,
  model: u.model,
  ram: u.ram,
  rom: u.rom,
  os: u.os,
  unitId: u.unitId,
  status: u.status,
  purchaseDate: u.purchaseDate ? isoDay(u.purchaseDate) : null,
  purchaseValue: u.purchaseValue,
  vendor: u.vendor,
  invoiceNo: u.invoiceNo,
  warrantyUntil: u.warrantyUntil ? isoDay(u.warrantyUntil) : null,
  notes: u.notes,
  createdByUserId: userId,
});

export interface CreateResult {
  added: number;
  allocated: number;
  linked: number;
}

/**
 * Adds checked units (planDrafts output) in one transaction: units for stock
 * in batches, units for an employee one by one with their allocation (or the
 * link to the allocation already on the employee's Assets tab), each logged
 * on the employee's activity. Fails whole if anything clashes meanwhile.
 */
export async function createPlannedUnits(companyId: number, units: PlannedUnit[], userId: number | null): Promise<CreateResult> {
  const result: CreateResult = { added: 0, allocated: 0, linked: 0 };
  await prisma.$transaction(
    async (tx) => {
      const stock = units.filter((u) => !u.allocation);
      for (let i = 0; i < stock.length; i += 500) {
        const r = await tx.assetItem.createMany({ data: stock.slice(i, i + 500).map((u) => itemData(companyId, u, userId)) });
        result.added += r.count;
      }
      for (const u of units) {
        if (!u.allocation) continue;
        const a = u.allocation;
        const item = await tx.assetItem.create({ data: itemData(companyId, u, userId) });
        result.added++;
        if (a.linkAllocationId) {
          const linked = await tx.employeeAssetAllocation.updateMany({
            where: { id: a.linkAllocationId, employeeId: a.employeeId, returnedDate: null, assetItemId: null },
            data: { assetItemId: item.id },
          });
          if (linked.count !== 1) throw new Error(`The allocation for ${u.assetTag} changed while uploading — check the file again.`);
          if (u.serialNumber) {
            await tx.employeeAssetAllocation.updateMany({ where: { id: a.linkAllocationId, serialNumber: null }, data: { serialNumber: u.serialNumber } });
          }
          await logActivity(tx, {
            employeeId: a.employeeId,
            activityType: 'asset_updated',
            module: 'assets',
            performedByUserId: userId,
            newValue: { assetTag: u.assetTag, serialNumber: u.serialNumber },
            remarks: 'Linked to the asset register (bulk upload)',
            relatedRecordId: a.linkAllocationId,
          });
          result.linked++;
        } else {
          const created = await tx.employeeAssetAllocation.create({
            data: {
              employeeId: a.employeeId,
              assetMasterId: u.assetMasterId,
              assetItemId: item.id,
              serialNumber: u.serialNumber,
              make: u.make,
              model: u.model,
              ram: u.ram,
              rom: u.rom,
              os: u.os,
              ipAddress: a.ipAddress,
              assetValue: u.purchaseValue,
              allocatedDate: isoDay(a.allocatedDate),
            },
          });
          await logActivity(tx, {
            employeeId: a.employeeId,
            activityType: 'asset_allocated',
            module: 'assets',
            performedByUserId: userId,
            newValue: { assetMasterId: u.assetMasterId, assetTag: u.assetTag, serialNumber: u.serialNumber },
            relatedRecordId: created.id,
          });
          result.allocated++;
        }
      }
    },
    { timeout: 120_000, maxWait: 15_000 },
  );
  return result;
}

/** The employee's current branch (Job Info unit), or null. */
export async function employeeUnitId(tx: Prisma.TransactionClient, employeeId: number): Promise<number | null> {
  const job = await tx.jobInfo.findFirst({ where: { employeeId, effectiveTo: null }, select: { unitId: true }, orderBy: { effectiveFrom: 'desc' } });
  return job?.unitId ?? null;
}

/** A unit given out or taken back sits where its holder works (no change when they have no branch). */
export async function moveItemToEmployeeBranch(tx: Prisma.TransactionClient, itemId: number, employeeId: number) {
  const unitId = await employeeUnitId(tx, employeeId);
  if (unitId != null) await tx.assetItem.update({ where: { id: itemId }, data: { unitId } });
}

export interface MasterStock {
  stockTotal: number;
  stockWithEmployees: number;
  stockInStock: number;
  stockRepair: number;
}

/**
 * Per asset type, for one company: units with employees (every open
 * allocation, in the register or not), in stock and under repair (register
 * units with no open allocation), and their total. Retired units are left out.
 */
export async function stockByMaster(companyId: number, masterIds: number[]): Promise<Map<number, MasterStock>> {
  const out = new Map<number, MasterStock>(masterIds.map((id) => [id, { stockTotal: 0, stockWithEmployees: 0, stockInStock: 0, stockRepair: 0 }]));
  if (!masterIds.length) return out;
  const [open, items] = await Promise.all([
    prisma.employeeAssetAllocation.findMany({
      where: { returnedDate: null, assetMasterId: { in: masterIds }, employee: { companyId, deletedAt: null } },
      select: { assetMasterId: true, assetItemId: true },
    }),
    prisma.assetItem.findMany({ where: { companyId, assetMasterId: { in: masterIds } }, select: { id: true, assetMasterId: true, status: true } }),
  ]);
  const withSomeone = new Set(open.map((a) => a.assetItemId).filter((id): id is number => id != null));
  for (const a of open) {
    const s = out.get(a.assetMasterId);
    if (s) s.stockWithEmployees++;
  }
  for (const i of items) {
    const s = out.get(i.assetMasterId);
    if (!s || withSomeone.has(i.id)) continue;
    if (i.status === 'IN_STOCK') s.stockInStock++;
    else if (i.status === 'REPAIR') s.stockRepair++;
  }
  for (const s of out.values()) s.stockTotal = s.stockWithEmployees + s.stockInStock + s.stockRepair;
  return out;
}

/** One company's units of one asset type, marked when an open allocation points at them. */
export async function stockUnitsOf(companyId: number, assetMasterId: number): Promise<(StockUnit & { serialNumber: string | null })[]> {
  const items = await prisma.assetItem.findMany({
    where: { companyId, assetMasterId },
    select: { id: true, assetTag: true, serialNumber: true, status: true, unitId: true },
  });
  if (!items.length) return [];
  const open = await prisma.employeeAssetAllocation.findMany({
    where: { returnedDate: null, assetItemId: { in: items.map((i) => i.id) } },
    select: { assetItemId: true },
  });
  const busy = new Set(open.map((a) => a.assetItemId));
  return items.map((i) => ({ ...i, withSomeone: busy.has(i.id) }));
}

/**
 * Total Quantity / Kept at Branch from an asset type form body, for the
 * caller's company. Null when the form left quantity blank or the login has
 * no company — the asset type saves as before. Error when a branch is needed.
 */
export async function readQuantityInput(
  headers: Headers,
  body: unknown,
): Promise<{ companyId: number; target: number; unitId: number | null; userId: number | null } | { error: string } | null> {
  const b = (body ?? {}) as Record<string, unknown>;
  const companyId = Number(headers.get('x-company-id'));
  if (!Number.isInteger(companyId) || companyId <= 0) return null;
  if (b.quantity === undefined || b.quantity === null || b.quantity === '') return null;
  const target = Number(b.quantity);
  if (!Number.isInteger(target) || target < 0) return { error: 'Total Quantity must be a whole number, 0 or more.' };
  const unitId = b.unitId === undefined || b.unitId === null || b.unitId === '' ? null : Number(b.unitId);
  if (unitId != null) {
    const unit = await prisma.unit.findFirst({ where: { id: unitId, companyId, deletedAt: null }, select: { id: true } });
    if (!unit) return { error: 'That branch is not a branch of this company.' };
  }
  return { companyId, target, unitId, userId: Number(headers.get('x-user-id')) || null };
}

/** Most units one save of Total Quantity may add (same cap as + Add Asset). */
export const MAX_QUANTITY_STEP = 500;

/**
 * Masters > Asset Masters → Total Quantity: bring one company's count of an
 * asset type to `target` (see quantityChange). Adds In Stock units with
 * automatic tags at `unitId`, or retires the newest idle ones. Returns an
 * error message for the form, or null when done.
 */
export async function setTypeQuantity(
  companyId: number,
  assetMasterId: number,
  target: number,
  unitId: number | null,
  userId: number | null,
): Promise<string | null> {
  const [units, withEmployees] = await Promise.all([
    stockUnitsOf(companyId, assetMasterId),
    prisma.employeeAssetAllocation.count({ where: { returnedDate: null, assetMasterId, employee: { companyId, deletedAt: null } } }),
  ]);
  const change = quantityChange(units, withEmployees, target);
  if (change.kind === 'same') return null;
  if (change.kind === 'short') {
    const floor = change.withEmployees + change.repair;
    return `Total Quantity can't go below ${floor} — ${change.withEmployees} with employees, ${change.repair} under repair, only ${change.idle} idle.`;
  }
  if (change.kind === 'retire') {
    await prisma.assetItem.updateMany({ where: { id: { in: change.ids }, companyId, status: 'IN_STOCK' }, data: { status: 'RETIRED' } });
    return null;
  }
  if (change.count > MAX_QUANTITY_STEP) return `Add at most ${MAX_QUANTITY_STEP} units in one save.`;
  const ctx = await loadBulkContext(companyId);
  const [row] = planDrafts(
    [
      {
        rowNo: 1,
        input: null,
        problems: [],
        warnings: [],
        draft: {
          assetMasterId,
          assetTag: null,
          serialNumber: null,
          make: null,
          model: null,
          ram: null,
          rom: null,
          os: null,
          unitId,
          status: 'IN_STOCK',
          quantity: change.count,
          employeeId: null,
          allocatedDate: null,
          ipAddress: null,
          purchaseDate: null,
          purchaseValue: null,
          vendor: null,
          invoiceNo: null,
          warrantyUntil: null,
          notes: null,
        },
      },
    ],
    ctx,
  );
  if (row.problems.length) return row.problems.join(' ');
  await createPlannedUnits(companyId, row.units, userId);
  return null;
}

// ─── Add / Edit form body ────────────────────────────────────────────────────

const blankToNull = (v: unknown) => (v === '' || v === undefined ? null : v);
const optText = (max: number) =>
  z.preprocess(
    (v) => (typeof v === 'string' ? v.trim() || null : blankToNull(v)),
    z.string().max(max).nullable(),
  );
const optDay = z.preprocess(blankToNull, z.string().regex(/^\d{4}-\d{2}-\d{2}/, 'Use a date').nullable()).transform((v) => (v ? v.slice(0, 10) : null));
const optId = z.preprocess(blankToNull, z.coerce.number().int().positive().nullable());

/** The Add Asset / Edit Asset form on the Asset Desk. */
export const assetItemBodySchema = z.object({
  assetMasterId: z.coerce.number().int().positive(),
  assetTag: optText(30),
  serialNumber: optText(50),
  make: optText(50),
  model: optText(100),
  ram: optText(30),
  rom: optText(30),
  os: optText(50),
  unitId: optId,
  status: z.enum(['IN_STOCK', 'REPAIR', 'RETIRED']).default('IN_STOCK'),
  quantity: z.preprocess(blankToNull, z.coerce.number().int().min(1).max(500).nullable()).transform((v) => v ?? 1),
  purchaseDate: optDay,
  purchaseValue: z.preprocess(blankToNull, z.coerce.number().nonnegative().nullable()),
  vendor: optText(100),
  invoiceNo: optText(50),
  warrantyUntil: optDay,
  notes: optText(500),
});
export type AssetItemBody = z.infer<typeof assetItemBodySchema>;
