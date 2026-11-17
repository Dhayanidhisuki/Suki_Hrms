/**
 * Resolves who a course / path assignment goes to: explicit employee ids and /
 * or everyone currently in a department — always limited to active employees
 * of the company.
 */

import { prisma } from '@/lib/prisma';

export async function resolveAssignees(companyId: number, body: { employeeIds?: unknown; departmentId?: unknown }): Promise<number[]> {
  const ids = Array.isArray(body.employeeIds) ? body.employeeIds.map(Number).filter((n) => Number.isInteger(n) && n > 0) : [];
  const dept = Number(body.departmentId);
  const or: object[] = [];
  if (ids.length) or.push({ id: { in: ids } });
  if (Number.isInteger(dept) && dept > 0) or.push({ jobInfos: { some: { effectiveTo: null, departmentId: dept } } });
  if (or.length === 0) return [];
  const rows = await prisma.employee.findMany({ where: { companyId, deletedAt: null, OR: or }, select: { id: true } });
  return rows.map((r) => r.id);
}

export function parseDueDate(v: unknown): Date | null {
  if (typeof v !== 'string' || !v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}
