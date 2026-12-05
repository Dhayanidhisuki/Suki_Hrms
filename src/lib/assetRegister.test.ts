import { describe, expect, it } from 'vitest';
import type { AssetAllocationRow, AssetPerson, AssetTypeRow } from './assetBook';
import {
  branchSummaries,
  buildRegister,
  deviceTypeMatrix,
  nextTags,
  peopleWithout,
  pickIdleUnit,
  quantityChange,
  statusFromText,
  stockCounts,
  tagPrefix,
  type AssetBranch,
  type AssetItemRow,
  type StockUnit,
} from './assetRegister';

const CHENNAI = 9;
const HOSUR = 10;
const branches: AssetBranch[] = [
  { id: CHENNAI, name: 'Chennai (HQ)', headcount: 3 },
  { id: HOSUR, name: 'Hosur (Branch)', headcount: 2 },
];
const types: AssetTypeRow[] = [
  { id: 1, name: 'Laptop - Windows', code: 'LAPTOP', deviceType: 'Laptop', isActive: true },
  { id: 2, name: 'Laptop - MacBook', code: 'MAC', deviceType: 'Laptop', isActive: true },
  { id: 3, name: 'Mouse', code: 'MOU', deviceType: 'Accessory', isActive: true },
  { id: 4, name: 'Headset', code: 'HS', deviceType: null, isActive: true },
];

const person = (id: number, unitId: number | null, isActive = true): AssetPerson => ({
  id,
  empId: `E${id}`,
  name: `Person ${id}`,
  department: null,
  designation: null,
  isActive,
  unitId,
  branch: null,
});
// Chennai: 1, 2, 3 · Hosur: 4, 5 · left (inactive, Hosur): 6
const employees = [person(1, CHENNAI), person(2, CHENNAI), person(3, CHENNAI), person(4, HOSUR), person(5, HOSUR)];
const leaver = person(6, HOSUR, false);

const item = (id: number, assetMasterId: number, unitId: number | null, status: AssetItemRow['status'] = 'IN_STOCK'): AssetItemRow => ({
  id,
  assetMasterId,
  assetTag: `T-${id}`,
  serialNumber: `S${id}`,
  make: null,
  model: null,
  ram: null,
  rom: null,
  os: null,
  unitId,
  status,
  purchaseDate: null,
  purchaseValue: null,
  vendor: null,
  invoiceNo: null,
  warrantyUntil: null,
  notes: null,
  createdAt: '2026-12-01T00:00:00.000Z',
});

let nextAlloc = 100;
const alloc = (employee: AssetPerson, assetMasterId: number, assetItemId: number | null, returnedDate: string | null = null): AssetAllocationRow => ({
  id: nextAlloc++,
  employeeId: employee.id,
  assetMasterId,
  assetTypeName: types.find((t) => t.id === assetMasterId)!.name,
  serialNumber: null,
  make: null,
  model: null,
  ram: null,
  rom: null,
  os: null,
  ipAddress: null,
  assetValue: null,
  allocatedDate: '2026-11-01T00:00:00.000Z',
  expectedReturnDate: null,
  returnedDate,
  notes: null,
  assetItemId,
  photoCount: 0,
  employee,
});

const items = [
  item(1, 1, CHENNAI), // laptop kept in Chennai, now with Hosur person 4 → Hosur
  item(2, 1, CHENNAI), // laptop in stock, Chennai
  item(3, 2, HOSUR, 'REPAIR'), // mac under repair, Hosur
  item(4, 3, HOSUR), // mouse in stock, Hosur
  item(5, 1, CHENNAI, 'RETIRED'), // retired laptop
  item(6, 3, CHENNAI), // mouse, was with person 2, returned → stock
];
const allocations = [
  alloc(employees[3], 1, 1), // person 4 holds item 1
  alloc(employees[0], 1, null), // person 1: laptop from the Assets tab, no unit
  alloc(employees[0], 4, null), // person 1: headset, no unit
  alloc(employees[1], 3, 6, '2026-11-20T00:00:00.000Z'), // returned
  alloc(leaver, 2, null), // a leaver still holds a mac
];
const rows = buildRegister({ items, allocations, assetTypes: types, branches });
const byKey = (k: string) => rows.find((r) => r.key === k)!;

describe('buildRegister', () => {
  it('has one row per unit plus one per open allocation without a unit', () => {
    expect(rows).toHaveLength(6 + 3);
  });

  it('a unit with an employee is in that employee’s branch', () => {
    expect(byKey('i1')).toMatchObject({ state: 'WITH_EMPLOYEE', branchId: HOSUR, branchName: 'Hosur (Branch)' });
    expect(byKey('i1').holder?.id).toBe(4);
  });

  it('a unit in the store keeps its own branch and status', () => {
    expect(byKey('i2')).toMatchObject({ state: 'IN_STOCK', branchId: CHENNAI, holder: null, everAllocated: false });
    expect(byKey('i3')).toMatchObject({ state: 'REPAIR', branchId: HOSUR });
    expect(byKey('i6')).toMatchObject({ state: 'IN_STOCK', everAllocated: true });
  });

  it('device type falls back to the asset type name', () => {
    const headset = rows.find((r) => r.assetTypeName === 'Headset')!;
    expect(headset.deviceType).toBe('Headset');
    expect(headset.item).toBeNull();
    expect(headset.branchName).toBe('Chennai (HQ)');
  });
});

describe('stockCounts', () => {
  it('counts every state; retired is left out of the total', () => {
    expect(stockCounts(rows)).toEqual({ total: 8, withEmployee: 4, inStock: 3, repair: 1, retired: 1, withLeavers: 1, untagged: 3 });
  });
});

describe('branchSummaries', () => {
  const s = branchSummaries(rows, branches, employees);
  it('maps headcount to people holding a device', () => {
    expect(s.map((b) => [b.name, b.headcount, b.withAssets, b.withoutAssets])).toEqual([
      ['Chennai (HQ)', 3, 1, 2],
      ['Hosur (Branch)', 2, 1, 1],
    ]);
  });
  it('counts units kept in each branch', () => {
    expect(s[0].counts).toMatchObject({ withEmployee: 2, inStock: 2, repair: 0, retired: 1 });
    expect(s[1].counts).toMatchObject({ withEmployee: 2, inStock: 1, repair: 1, withLeavers: 1 });
  });
  it('adds a "No branch" summary only when someone or something sits there', () => {
    expect(s.some((b) => b.key === 0)).toBe(false);
    const withNone = branchSummaries(rows, branches, [...employees, person(7, null)]);
    expect(withNone.at(-1)).toMatchObject({ key: 0, name: 'No branch', headcount: 1, withoutAssets: 1 });
  });
});

describe('deviceTypeMatrix', () => {
  const s = branchSummaries(rows, branches, employees);
  const m = deviceTypeMatrix(rows, s, employees);
  it('lists device types with most units first', () => {
    expect(m.map((r) => r.deviceType)).toEqual(['Laptop', 'Accessory', 'Headset']);
  });
  it('splits each type by branch with the people who hold none', () => {
    const laptop = m[0];
    expect(laptop.cells[CHENNAI]).toEqual({ withEmployee: 1, inStock: 1, repair: 0, peopleWithout: 2 });
    expect(laptop.cells[HOSUR]).toEqual({ withEmployee: 2, inStock: 0, repair: 1, peopleWithout: 1 });
    expect(laptop.total).toEqual({ withEmployee: 3, inStock: 1, repair: 1, peopleWithout: 3 });
  });
});

describe('peopleWithout', () => {
  it('lists active people in a branch without the device type', () => {
    expect(peopleWithout(rows, employees, { branch: CHENNAI, deviceType: 'Laptop' }).map((p) => p.id)).toEqual([2, 3]);
    expect(peopleWithout(rows, employees, { branch: null, deviceType: '' }).map((p) => p.id)).toEqual([2, 3, 5]);
  });
});

describe('tags and status text', () => {
  it('makes the tag prefix from the type code', () => {
    expect(tagPrefix('Laptop 1')).toBe('LAPTOP1');
    expect(tagPrefix('')).toBe('AST');
  });
  it('gives the next free numbers after the highest used', () => {
    expect(nextTags('MOU', ['mou-0002', 'MOU-0007', 'LAPTOP-0009'], 2)).toEqual(['MOU-0008', 'MOU-0009']);
    expect(nextTags('HS', [], 1)).toEqual(['HS-0001']);
  });
  it('reads status words', () => {
    expect(statusFromText('In Stock')).toBe('IN_STOCK');
    expect(statusFromText('under_repair')).toBe('REPAIR');
    expect(statusFromText('Scrapped')).toBe('RETIRED');
    expect(statusFromText('maybe')).toBeNull();
  });
});

describe('stock quantity', () => {
  const u = (id: number, tag: string, status: string, unitId: number | null, withSomeone = false): StockUnit => ({ id, assetTag: tag, status, unitId, withSomeone });
  const units = [
    u(1, 'LAP-0001', 'IN_STOCK', CHENNAI, true),
    u(2, 'LAP-0002', 'IN_STOCK', CHENNAI),
    u(3, 'LAP-0003', 'IN_STOCK', HOSUR),
    u(4, 'LAP-0004', 'REPAIR', HOSUR),
    u(5, 'LAP-0005', 'RETIRED', HOSUR),
    u(6, 'LAP-0010', 'IN_STOCK', HOSUR),
  ];

  it('hands over an idle unit at the employee branch first', () => {
    expect(pickIdleUnit(units, HOSUR)?.id).toBe(3);
    expect(pickIdleUnit(units, CHENNAI)?.id).toBe(2);
    expect(pickIdleUnit(units, null)?.id).toBe(2);
    expect(pickIdleUnit(units, 99)?.id).toBe(2);
  });
  it('finds nothing when every unit is with someone, in repair or retired', () => {
    expect(pickIdleUnit([units[0], units[3], units[4]], CHENNAI)).toBeNull();
  });

  // Current total: 2 with employees (one outside the register) + 3 idle + 1 repair = 6.
  it('adds units when the quantity goes up', () => {
    expect(quantityChange(units, 2, 6)).toEqual({ kind: 'same' });
    expect(quantityChange(units, 2, 10)).toEqual({ kind: 'add', count: 4 });
    expect(quantityChange([], 0, 3)).toEqual({ kind: 'add', count: 3 });
  });
  it('retires the newest idle units when it goes down', () => {
    expect(quantityChange(units, 2, 4)).toEqual({ kind: 'retire', ids: [6, 3] });
    expect(quantityChange(units, 2, 3)).toEqual({ kind: 'retire', ids: [6, 3, 2] });
  });
  it('refuses to go below what is with employees or in repair', () => {
    expect(quantityChange(units, 2, 2)).toEqual({ kind: 'short', idle: 3, withEmployees: 2, repair: 1 });
  });
});
