/**
 * The company's asset book — every allocation with its employee, the asset
 * types, and the active employees — as the ESS Asset Desk and the admin
 * Dashboard → Asset Overview read it. Pure: shapes, per-employee grouping
 * and the KPI counts. The loader is assetBook.server.ts.
 */

import type { AssetMasterSpecs } from './assetMaster';
import type { AssetBranch, AssetItemRow } from './assetRegister';

export interface AssetPerson {
  id: number;
  empId: string;
  name: string;
  department: string | null;
  designation: string | null;
  isActive: boolean;
  /** Current Job Info unit — the branch (Chennai / Hosur) they work in. */
  unitId: number | null;
  branch: string | null;
}

export interface AssetAllocationRow {
  id: number;
  employeeId: number;
  assetMasterId: number;
  assetTypeName: string;
  serialNumber: string | null;
  make: string | null;
  model: string | null;
  ram: string | null;
  rom: string | null;
  os: string | null;
  ipAddress: string | null;
  assetValue: string | null;
  allocatedDate: string;
  expectedReturnDate: string | null;
  returnedDate: string | null;
  notes: string | null;
  /** The register unit handed over (assetRegister.ts), when it came from the Asset Desk stock. */
  assetItemId: number | null;
  photoCount: number;
  employee: AssetPerson;
}

export type AssetTypeRow = AssetMasterSpecs & { name: string; isActive: boolean; code?: string; deviceType?: string | null };

export interface AssetBook {
  allocations: AssetAllocationRow[];
  assetTypes: AssetTypeRow[];
  employees: AssetPerson[];
  /** Asset register units (assetRegister.ts) — the Asset Desk's stock. */
  items?: AssetItemRow[];
  /** The company's branches (Units) with their headcount. */
  branches?: AssetBranch[];
}

/** One employee and the allocations of theirs that are in view, most devices first. */
export interface AssetHolder {
  employee: AssetPerson;
  items: AssetAllocationRow[];
  /** Latest issue date among `items`. */
  latest: string;
  /** Asset types they hold, with how many of each, most first. */
  types: { name: string; count: number }[];
}

export const todayIso = () => new Date().toISOString().slice(0, 10);

export const isOverdue = (r: Pick<AssetAllocationRow, 'returnedDate' | 'expectedReturnDate'>, today: string) =>
  !r.returnedDate && !!r.expectedReturnDate && r.expectedReturnDate.slice(0, 10) < today;

export function groupByEmployee(rows: AssetAllocationRow[]): AssetHolder[] {
  const byId = new Map<number, AssetHolder>();
  for (const r of rows) {
    let h = byId.get(r.employeeId);
    if (!h) {
      h = { employee: r.employee, items: [], latest: r.allocatedDate, types: [] };
      byId.set(r.employeeId, h);
    }
    h.items.push(r);
    if (r.allocatedDate > h.latest) h.latest = r.allocatedDate;
  }
  for (const h of byId.values()) {
    const counts = new Map<string, number>();
    for (const r of h.items) counts.set(r.assetTypeName, (counts.get(r.assetTypeName) ?? 0) + 1);
    h.types = [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }
  return [...byId.values()].sort((a, b) => b.items.length - a.items.length || a.employee.name.localeCompare(b.employee.name));
}

export interface AssetStats {
  /** Allocations not yet returned. */
  held: number;
  returned: number;
  /** Employees holding at least one device. */
  holders: number;
  /** Employees holding two or more. */
  multi: number;
  top: { name: string; count: number } | null;
  overdue: number;
  typeCount: number;
}

export function assetStats(allocations: AssetAllocationRow[], today: string): AssetStats {
  const held = allocations.filter((r) => !r.returnedDate);
  const holders = groupByEmployee(held);
  return {
    held: held.length,
    returned: allocations.length - held.length,
    holders: holders.length,
    multi: holders.filter((h) => h.items.length > 1).length,
    top: holders[0] ? { name: holders[0].employee.name, count: holders[0].items.length } : null,
    overdue: held.filter((r) => isOverdue(r, today)).length,
    typeCount: new Set(held.map((r) => r.assetMasterId)).size,
  };
}
