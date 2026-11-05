/**
 * GET  /api/masters/departments   — list departments (paginated, soft-delete filtered)
 * POST /api/masters/departments   — create department
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { nextAutoCode } from '@/lib/recruitment/auto-code';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { departmentSchema } from '@/lib/validations/master';
import { currentHeadcounts } from '@/lib/master-headcount';
import { getCompanyId } from '@/lib/companyScope';

export async function GET(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const { searchParams } = new URL(request.url);
  const page = parseInt(searchParams.get('page') ?? '1');
  const limit = parseInt(searchParams.get('limit') ?? '20');
  const search = searchParams.get('search') ?? '';
  // 'active' | 'inactive'; anything else (including absent) means no filter,
  // so an existing caller that never sends it keeps seeing every row.
  const status = searchParams.get('status');
  // The master is global, but headcount must only count this company's
  // employees. No company header → undefined → previous (unscoped) count.
  const companyScope = getCompanyId(request);
  const headcountCompanyId = 'error' in companyScope ? undefined : companyScope.companyId;

  const where = {
    deletedAt: null,
    ...(status === 'active' ? { isActive: true } : status === 'inactive' ? { isActive: false } : {}),
    ...(search
      ? {
          OR: [
            { code: { contains: search } },
            { name: { contains: search } },
          ],
        }
      : {}),
  };

  const [data, total, headcounts, subDeptCounts] = await Promise.all([
    prisma.department.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: { createdAt: 'desc' },
    }),
    prisma.department.count({ where }),
    currentHeadcounts('departmentId', headcountCompanyId),
    // Sub-department count per department, so the list can link straight
    // into "Sub Departments filtered to this department" without a fetch per row.
    prisma.subDepartment.groupBy({ by: ['departmentId'], where: { deletedAt: null }, _count: { _all: true } }),
  ]);
  const subDeptCountMap = new Map(subDeptCounts.map((g) => [g.departmentId, g._count._all]));

  return NextResponse.json({
    data: data.map((d) => ({
      ...d,
      currentHeadcount: headcounts.get(d.id) ?? 0,
      subDepartmentCount: subDeptCountMap.get(d.id) ?? 0,
    })),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  });
}

export async function POST(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const body = await request.json();
  // A typed code is kept (the duplicate check below still applies); a blank one
  // gets the next in sequence (DEPT001, DEPT002…).
  if (body && !String(body.code ?? '').trim()) body.code = await nextAutoCode('department', 'code', 'DEPT');
  const parsed = departmentSchema.safeParse(body);

  if (!parsed.success) {
    return NextResponse.json(
      { error: 'Validation failed', details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const existing = await prisma.department.findUnique({
    where: { code: parsed.data.code },
  });
  // A soft-deleted row still holds its code (the column is unique), so it blocks reuse too.
  if (existing) {
    return NextResponse.json(
      { error: existing.deletedAt ? 'This code belongs to a deleted record — use a different code' : 'Code already exists' },
      { status: 409 }
    );
  }

  const record = await prisma.department.create({ data: parsed.data });
  return NextResponse.json(record, { status: 201 });
}
