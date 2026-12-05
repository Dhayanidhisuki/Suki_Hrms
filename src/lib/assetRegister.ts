/**
 * Asset register (2026-12-04): every unit IT holds, where it is, and how
 * that maps to headcount — for the ESS Asset Desk's Asset Register and Stock
 * by Branch tabs. Pure (no server imports); the loader is assetBook.server.ts
 * and the bulk upload checker is assetRegisterBulk.ts.
 *
 * One register row per unit:
 *  - an AssetItem (added on the Asset Desk or by bulk upload) — "With
 *    employee" when an open allocation points at it, else its own status
 *    (In Stock / Under Repair / Retired);
 *  - an open allocation entered on an employee's Assets tab without a unit
 *    (before the register existed) — counted as "With employee", no tag.
 *
 * Branch: a unit with an employee is in that employee's branch (their current
 * Job Info unit — Chennai / Hosur); any other unit is in the branch it was
 * kept in (AssetItem.unitId).
 */

import type { AssetAllocationRow, AssetPerson, AssetTypeRow } from './assetBook';

export const ITEM_STATUSES = [
  { code: 'IN_STOCK', label: 'In Stock' },
  { code: 'REPAIR', label: 'Under Repair' },
  { code: 'RETIRED', label: 'Retired' },
] as const;
export type ItemStatus = (typeof ITEM_STATUSES)[number]['code'];
export type AssetState = 'WITH_EMPLOYEE' | ItemStatus;

export const STATE_LABEL: Record<AssetState, string> = {
  WITH_EMPLOYEE: 'With Employee',
  IN_STOCK: 'In Stock',
  REPAIR: 'Under Repair',
  RETIRED: 'Retired',
};

export const isItemStatus = (v: unknown): v is ItemStatus => ITEM_STATUSES.some((s) => s.code === v);

/** "In stock", "stock", "repair", "scrap", "lost"… → a status code, or null when not recognised. */
export function statusFromText(text: string): ItemStatus | null {
  const t = text.trim().toLowerCase().replace(/[\s_-]+/g, ' ');
  if (!t) return null;
  if (['in stock', 'stock', 'instock', 'available', 'spare', 'new', 'returned'].includes(t)) return 'IN_STOCK';
  if (['under repair', 'repair', 'in repair', 'service', 'under service', 'faulty', 'damaged'].includes(t)) return 'REPAIR';
  if (['retired', 'retire', 'scrap', 'scrapped', 'disposed', 'lost', 'stolen', 'written off', 'sold'].includes(t)) return 'RETIRED';
  return null;
}

export interface AssetBranch {
  id: number;
  name: string;
  /** Active employees whose current Job Info unit is this branch. */
  headcount: number;
}

/** An AssetItem as the Asset Desk receives it (dates as ISO strings, money as a string). */
export interface AssetItemRow {
  id: number;
  assetMasterId: number;
  assetTag: string;
  serialNumber: string | null;
  make: string | null;
  model: string | null;
  ram: string | null;
  rom: string | null;
  os: string | null;
  unitId: number | null;
  status: ItemStatus;
  purchaseDate: string | null;
  purchaseValue: string | null;
  vendor: string | null;
  invoiceNo: string | null;
  warrantyUntil: string | null;
  notes: string | null;
  createdAt: string;
}

export interface RegisterRow {
  /** 'i<itemId>' for a register unit, 'a<allocationId>' for an allocation without one. */
  key: string;
  item: AssetItemRow | null;
  /** The open allocation (who has it now), if any. */
  allocation: AssetAllocationRow | null;
  assetMasterId: number;
  assetTypeName: string;
  deviceType: string;
  assetTag: string | null;
  serialNumber: string | null;
  make: string | null;
  model: string | null;
  ram: string | null;
  rom: string | null;
  os: string | null;
  state: AssetState;
  branchId: number | null;
  branchName: string;
  holder: AssetPerson | null;
  /** The unit was handed out at least once (so it cannot be deleted, only retired). */
  everAllocated: boolean;
}

export const NO_BRANCH = 'No branch';

/** Device type of an asset type, or its own name when it has none. */
export const deviceTypeOf = (t: Pick<AssetTypeRow, 'name' | 'deviceType'> | undefined, fallback = 'Other') =>
  (t?.deviceType ?? '').trim() || (t?.name ?? '').trim() || fallback;

export function buildRegister(input: {
  items: AssetItemRow[];
  allocations: AssetAllocationRow[];
  assetTypes: AssetTypeRow[];
  branches: AssetBranch[];
}): RegisterRow[] {
  const types = new Map(input.assetTypes.map((t) => [t.id, t]));
  const branchName = new Map(input.branches.map((b) => [b.id, b.name]));
  const itemIds = new Set(input.items.map((i) => i.id));
  const openByItem = new Map<number, AssetAllocationRow>();
  const everAllocated = new Set<number>();
  for (const a of input.allocations) {
    if (a.assetItemId == null) continue;
    everAllocated.add(a.assetItemId);
    if (!a.returnedDate) openByItem.set(a.assetItemId, a);
  }

  const nameOf = (id: number | null) => (id != null ? (branchName.get(id) ?? NO_BRANCH) : NO_BRANCH);
  const rows: RegisterRow[] = [];

  for (const item of input.items) {
    const alloc = openByItem.get(item.id) ?? null;
    const type = types.get(item.assetMasterId);
    const branchId = alloc ? (alloc.employee.unitId ?? item.unitId) : item.unitId;
    rows.push({
      key: `i${item.id}`,
      item,
      allocation: alloc,
      assetMasterId: item.assetMasterId,
      assetTypeName: type?.name ?? 'Unknown type',
      deviceType: deviceTypeOf(type),
      assetTag: item.assetTag,
      serialNumber: item.serialNumber,
      make: item.make,
      model: item.model,
      ram: item.ram,
      rom: item.rom,
      os: item.os,
      state: alloc ? 'WITH_EMPLOYEE' : item.status,
      branchId,
      branchName: nameOf(branchId),
      holder: alloc?.employee ?? null,
      everAllocated: everAllocated.has(item.id),
    });
  }

  for (const a of input.allocations) {
    if (a.returnedDate) continue;
    if (a.assetItemId != null && itemIds.has(a.assetItemId)) continue;
    const type = types.get(a.assetMasterId);
    rows.push({
      key: `a${a.id}`,
      item: null,
      allocation: a,
      assetMasterId: a.assetMasterId,
      assetTypeName: a.assetTypeName,
      deviceType: deviceTypeOf(type, a.assetTypeName),
      assetTag: null,
      serialNumber: a.serialNumber,
      make: a.make,
      model: a.model,
      ram: a.ram,
      rom: a.rom,
      os: a.os,
      state: 'WITH_EMPLOYEE',
      branchId: a.employee.unitId,
      branchName: nameOf(a.employee.unitId),
      holder: a.employee,
      everAllocated: true,
    });
  }

  return rows;
}

export interface StockCounts {
  /** Every unit not retired: with employees + in stock + under repair. */
  total: number;
  withEmployee: number;
  inStock: number;
  repair: number;
  retired: number;
  /** With employees who have since left (inactive) — to take back. */
  withLeavers: number;
  /** With employees but entered on the Assets tab, not in the register (no tag). */
  untagged: number;
}

export function stockCounts(rows: RegisterRow[]): StockCounts {
  const c: StockCounts = { total: 0, withEmployee: 0, inStock: 0, repair: 0, retired: 0, withLeavers: 0, untagged: 0 };
  for (const r of rows) {
    if (r.state === 'RETIRED') {
      c.retired++;
      continue;
    }
    c.total++;
    if (r.state === 'WITH_EMPLOYEE') {
      c.withEmployee++;
      if (r.holder && !r.holder.isActive) c.withLeavers++;
      if (!r.item) c.untagged++;
    } else if (r.state === 'IN_STOCK') c.inStock++;
    else c.repair++;
  }
  return c;
}

/** Branch key for maps: the Unit id, 0 for "No branch". */
export const branchKey = (id: number | null) => id ?? 0;

export interface BranchSummary {
  key: number;
  name: string;
  headcount: number;
  /** Active employees in this branch holding at least one unit. */
  withAssets: number;
  withoutAssets: number;
  counts: StockCounts;
}

/**
 * One summary per branch (plus "No branch" when anything or anyone sits
 * there): headcount, how many of those people hold a device, and the units
 * kept there by state.
 */
export function branchSummaries(rows: RegisterRow[], branches: AssetBranch[], employees: AssetPerson[]): BranchSummary[] {
  const byBranch = new Map<number, RegisterRow[]>();
  for (const r of rows) {
    const k = branchKey(r.branchId);
    byBranch.set(k, [...(byBranch.get(k) ?? []), r]);
  }
  const holders = activeHolderIds(rows);
  const headcount = new Map<number, number>();
  const withAssets = new Map<number, number>();
  for (const e of employees) {
    if (!e.isActive) continue;
    const k = branchKey(e.unitId);
    headcount.set(k, (headcount.get(k) ?? 0) + 1);
    if (holders.has(e.id)) withAssets.set(k, (withAssets.get(k) ?? 0) + 1);
  }
  const list = branches.map((b) => ({ key: b.id, name: b.name }));
  if (byBranch.has(0) || headcount.has(0)) list.push({ key: 0, name: NO_BRANCH });
  return list.map(({ key, name }) => {
    const hc = headcount.get(key) ?? 0;
    const w = withAssets.get(key) ?? 0;
    return { key, name, headcount: hc, withAssets: w, withoutAssets: hc - w, counts: stockCounts(byBranch.get(key) ?? []) };
  });
}

function activeHolderIds(rows: RegisterRow[], deviceType?: string): Set<number> {
  const s = new Set<number>();
  for (const r of rows) {
    if (r.state !== 'WITH_EMPLOYEE' || !r.holder?.isActive) continue;
    if (deviceType && r.deviceType !== deviceType) continue;
    s.add(r.holder.id);
  }
  return s;
}

export interface TypeBranchCell {
  withEmployee: number;
  inStock: number;
  repair: number;
  /** Active people in the branch who hold none of this device type. */
  peopleWithout: number;
}

export interface DeviceTypeRow {
  deviceType: string;
  /** By branch key (see branchKey). */
  cells: Record<number, TypeBranchCell>;
  total: TypeBranchCell;
}

/**
 * Device type × branch: units with employees, in stock and under repair, and
 * how many people in the branch hold none of that type. Retired units are
 * left out. Device types with no units at all are left out. Most units first.
 */
export function deviceTypeMatrix(rows: RegisterRow[], summaries: BranchSummary[], employees: AssetPerson[]): DeviceTypeRow[] {
  const types = [...new Set(rows.filter((r) => r.state !== 'RETIRED').map((r) => r.deviceType))];
  const active = employees.filter((e) => e.isActive);
  const out = types.map((deviceType) => {
    const holders = activeHolderIds(rows, deviceType);
    const cells: Record<number, TypeBranchCell> = {};
    const total: TypeBranchCell = { withEmployee: 0, inStock: 0, repair: 0, peopleWithout: 0 };
    for (const s of summaries) cells[s.key] = { withEmployee: 0, inStock: 0, repair: 0, peopleWithout: 0 };
    for (const r of rows) {
      if (r.deviceType !== deviceType || r.state === 'RETIRED') continue;
      const cell = (cells[branchKey(r.branchId)] ??= { withEmployee: 0, inStock: 0, repair: 0, peopleWithout: 0 });
      const field = r.state === 'WITH_EMPLOYEE' ? 'withEmployee' : r.state === 'IN_STOCK' ? 'inStock' : 'repair';
      cell[field]++;
      total[field]++;
    }
    for (const e of active) {
      if (holders.has(e.id)) continue;
      const cell = cells[branchKey(e.unitId)];
      if (cell) cell.peopleWithout++;
      total.peopleWithout++;
    }
    return { deviceType, cells, total };
  });
  const units = (r: DeviceTypeRow) => r.total.withEmployee + r.total.inStock + r.total.repair;
  return out.sort((a, b) => units(b) - units(a) || a.deviceType.localeCompare(b.deviceType));
}

/**
 * Active employees (in one branch, or all when branchKey is null) who hold no
 * unit of the device type — or no unit at all when deviceType is empty.
 */
export function peopleWithout(rows: RegisterRow[], employees: AssetPerson[], o: { branch: number | null; deviceType: string }): AssetPerson[] {
  const holders = activeHolderIds(rows, o.deviceType || undefined);
  return employees
    .filter((e) => e.isActive && !holders.has(e.id) && (o.branch === null || branchKey(e.unitId) === o.branch))
    .sort((a, b) => a.name.localeCompare(b.name));
}

// ─── Asset tags ─────────────────────────────────────────────────────────────

const TAG_MAX = 30;

/** Tag prefix from an asset type code: letters and digits only, upper case ("Laptop 1" → "LAPTOP1"). */
export function tagPrefix(code: string | null | undefined): string {
  const p = (code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20);
  return p || 'AST';
}

/**
 * The next `n` free tags "<PREFIX>-0001", "-0002"… after the highest number
 * already used with that prefix (case ignored). `taken` is every tag in use.
 */
export function nextTags(prefix: string, taken: Iterable<string>, n: number): string[] {
  const head = `${prefix}-`.toUpperCase();
  let max = 0;
  const used = new Set<string>();
  for (const t of taken) {
    const u = t.toUpperCase();
    used.add(u);
    if (!u.startsWith(head)) continue;
    const num = Number(u.slice(head.length));
    if (Number.isInteger(num) && num > max) max = num;
  }
  const out: string[] = [];
  for (let k = max + 1; out.length < n; k++) {
    const tag = `${head}${String(k).padStart(4, '0')}`.slice(0, TAG_MAX);
    if (!used.has(tag)) out.push(tag);
  }
  return out;
}

// ─── Stock quantity (Masters > Asset Masters → Total Quantity) ───────────────

/** A register unit as the idle-pick and quantity rules need it. */
export interface StockUnit {
  id: number;
  assetTag: string;
  status: string;
  unitId: number | null;
  /** An open allocation points at it — it is with an employee. */
  withSomeone: boolean;
}

const isIdle = (u: StockUnit) => u.status === 'IN_STOCK' && !u.withSomeone;
const byTag = (a: StockUnit, b: StockUnit) => a.assetTag.localeCompare(b.assetTag, undefined, { numeric: true });

/**
 * The idle unit to hand over when an asset type is allocated without picking a
 * unit: In Stock and with nobody, at the employee's branch first, then any
 * branch; lowest tag first. Null when none is idle.
 */
export function pickIdleUnit(units: StockUnit[], employeeUnitId: number | null): StockUnit | null {
  const idle = units.filter(isIdle).sort(byTag);
  return (employeeUnitId != null && idle.find((u) => u.unitId === employeeUnitId)) || idle[0] || null;
}

export type QuantityChange =
  | { kind: 'same' }
  | { kind: 'add'; count: number }
  | { kind: 'retire'; ids: number[] }
  | { kind: 'short'; idle: number; withEmployees: number; repair: number };

/**
 * What setting an asset type's Total Quantity to `target` does, given its
 * current units and how many open allocations it has (`withEmployees`, which
 * counts allocations outside the register too). Total = with employees +
 * In Stock + Under Repair; Retired units are not counted. Going up adds In
 * Stock units; going down retires the newest idle units, never one that is
 * with an employee or under repair — "short" when there are not enough idle.
 */
export function quantityChange(units: StockUnit[], withEmployees: number, target: number): QuantityChange {
  const idle = units.filter(isIdle);
  const repair = units.filter((u) => u.status === 'REPAIR' && !u.withSomeone).length;
  const current = withEmployees + idle.length + repair;
  if (target === current) return { kind: 'same' };
  if (target > current) return { kind: 'add', count: target - current };
  const drop = current - target;
  if (drop > idle.length) return { kind: 'short', idle: idle.length, withEmployees, repair };
  return { kind: 'retire', ids: idle.sort(byTag).reverse().slice(0, drop).map((u) => u.id) };
}
