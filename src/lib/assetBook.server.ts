/**
 * Loads a company's asset book (see assetBook.ts): every allocation of a
 * not-deleted employee with that employee's name, Emp ID, department,
 * designation and active flag; the asset types; and the active employees.
 * The caller checks access first — /api/ess/asset-desk (asset managers) and
 * /api/employees/asset-overview (employee.view).
 */

import { prisma } from './prisma';
import { empId } from './employeeId';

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
    select: { department: { select: { name: true } }, designation: { select: { name: true } } },
  },
} as const;

export async function loadAssetBook(companyId: number) {
  const [allocations, assetTypes, employees] = await Promise.all([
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
  ]);

  const person = (e: (typeof employees)[number]) => ({
    id: e.id,
    empId: empId(e),
    name: fullName(e),
    department: e.jobInfos[0]?.department?.name ?? null,
    designation: e.jobInfos[0]?.designation?.name ?? null,
    isActive: e.isActive,
  });

  return {
    allocations: allocations.map(({ _count, employee, assetMaster, ...row }) => ({
      ...row,
      assetTypeName: assetMaster.name,
      photoCount: _count.photos,
      employee: person(employee),
    })),
    assetTypes,
    employees: employees.map(person),
  };
}
