/**
 * GET /api/employees/activity   — read-only chronological activity timeline
 *                                  across all employees (the "Employee Activity"
 *                                  sidebar page). Filterable by employee/type.
 *
 * Company-scoped (2026-11-08): EmployeeActivity has no companyId, so every
 * query — the list, the count and the filter dropdowns — goes through the
 * employee's company. Before this it returned every tenant's activity.
 */

import { NextRequest, NextResponse } from 'next/server';
import { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { checkEmployeePermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';

export async function GET(request: NextRequest) {
  const permErr = await checkEmployeePermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { searchParams } = new URL(request.url);
  const page = Math.max(1, parseInt(searchParams.get('page') ?? '1') || 1);
  const limit = Math.min(200, Math.max(1, parseInt(searchParams.get('limit') ?? '20') || 20));
  const employeeId = searchParams.get('employeeId');
  const activityType = searchParams.get('activityType');
  const moduleFilter = searchParams.get('module');
  const search = searchParams.get('search') ?? '';

  const inCompany: Prisma.EmployeeActivityWhereInput = { employee: { companyId: scope.companyId } };
  const where: Prisma.EmployeeActivityWhereInput = {
    AND: [
      inCompany,
      ...(employeeId ? [{ employeeId: parseInt(employeeId) }] : []),
      ...(activityType ? [{ activityType }] : []),
      ...(moduleFilter ? [{ module: moduleFilter }] : []),
      ...(search
        ? [{
            employee: {
              OR: [
                { employeeCode: { contains: search } },
                { oldEmployeeCode: { contains: search } },
                { firstName: { contains: search } },
                { lastName: { contains: search } },
              ],
            },
          }]
        : []),
    ],
  };

  const [data, total, modules, activityTypes] = await Promise.all([
    prisma.employeeActivity.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: { activityAt: 'desc' },
      include: {
        employee: { select: { id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true } },
      },
    }),
    prisma.employeeActivity.count({ where }),
    // Distinct values across this company's activity (not just this page) for
    // the Module / Activity Type filter dropdowns.
    prisma.employeeActivity.findMany({ where: inCompany, distinct: ['module'], select: { module: true }, orderBy: { module: 'asc' } }),
    prisma.employeeActivity.findMany({ where: inCompany, distinct: ['activityType'], select: { activityType: true }, orderBy: { activityType: 'asc' } }),
  ]);

  return NextResponse.json({
    data,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    filterOptions: {
      modules: modules.map((m) => m.module),
      activityTypes: activityTypes.map((a) => a.activityType),
    },
  });
}
