/**
 * Loads a company's asset book (see assetBook.ts): every allocation of a
 * not-deleted employee with that employee's name, Emp ID, department,
 * designation, branch and active flag; the asset types; the active
 * employees; the asset register units; and the branches (Units) with their
 * headcount of active employees.
 * The caller checks access first — /api/ess/asset-desk (asset managers) and
 * /api/employees/asset-overview (employee.view).
 */

import { prisma } from './prisma';
import { empId } from './employeeId';
import { isItemStatus, type AssetItemRow } from './assetRegister';

const fullName = (e: { firstName: string | null; lastName: string | null }) => [e.firstName, e.lastName].filter(Boolean).join(' ').trim();

const employeeSelect = {
  id: true,
  firstName: true,
  lastName: true,
  employeeCode: true,
  oldEmployeeCode: true,
  isActive: true,
  jobInfos: {
    where: { effectiveTo: null },
    take: 1,
    select: {
      department: { select: { name: true } },
      designation: { select: { name: true } },
      unitId: true,
      unit: { select: { name: true } },
    },
  },
} as const;

const iso = (d: Date | null) => (d ? d.toISOString() : null);

export async function loadAssetBook(companyId: number) {
  const [allocations, assetTypes, employees, items, units] = await Promise.all([
    prisma.employeeAssetAllocation.findMany({
      where: { employee: { companyId, deletedAt: null } },
      include: {
        assetMaster: { select: { name: true } },
        employee: { select: employeeSelect },
        _count: { select: { photos: true } },
      },
      orderBy: { allocatedDate: 'desc' },
    }),
    prisma.assetMaster.findMany({ where: { deletedAt: null }, orderBy: { name: 'asc' } }),
    prisma.employee.findMany({
      where: { companyId, deletedAt: null, isActive: true },
      select: employeeSelect,
      orderBy: { firstName: 'asc' },
    }),
    prisma.assetItem.findMany({ where: { companyId }, orderBy: { assetTag: 'asc' } }),
    prisma.unit.findMany({ where: { companyId, deletedAt: null }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
  ]);

  const person = (e: (typeof employees)[number]) => ({
    id: e.id,
    empId: empId(e),
    name: fullName(e),
    department: e.jobInfos[0]?.department?.name ?? null,
    designation: e.jobInfos[0]?.designation?.name ?? null,
    isActive: e.isActive,
    unitId: e.jobInfos[0]?.unitId ?? null,
    branch: e.jobInfos[0]?.unit?.name ?? null,
  });

  const headcount = new Map<number, number>();
  for (const e of employees) {
    const u = e.jobInfos[0]?.unitId;
    if (u) headcount.set(u, (headcount.get(u) ?? 0) + 1);
  }

  return {
    allocations: allocations.map(({ _count, employee, assetMaster, ...row }) => ({
      ...row,
      assetTypeName: assetMaster.name,
      photoCount: _count.photos,
      employee: person(employee),
    })),
    assetTypes,
    employees: employees.map(person),
    items: items.map((i): AssetItemRow => ({
      id: i.id,
      assetMasterId: i.assetMasterId,
      assetTag: i.assetTag,
      serialNumber: i.serialNumber,
      make: i.make,
      model: i.model,
      ram: i.ram,
      rom: i.rom,
      os: i.os,
      unitId: i.unitId,
      status: isItemStatus(i.status) ? i.status : 'IN_STOCK',
      purchaseDate: iso(i.purchaseDate),
      purchaseValue: i.purchaseValue === null ? null : i.purchaseValue.toString(),
      vendor: i.vendor,
      invoiceNo: i.invoiceNo,
      warrantyUntil: iso(i.warrantyUntil),
      notes: i.notes,
      createdAt: i.createdAt.toISOString(),
    })),
    branches: units.map((u) => ({ id: u.id, name: u.name, headcount: headcount.get(u.id) ?? 0 })),
  };
}
