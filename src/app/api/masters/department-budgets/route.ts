/**
 * GET /api/masters/department-budgets?year&month — every department of the
 *      company with its budgeted salary cost for the month (blank when unset).
 * PUT { year, month, rows: [{ departmentId, amount }] } — upsert budgets;
 *      a blank/zero amount removes the row.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { getCompanyId } from '@/lib/companyScope';
import { audit } from '@/lib/platform/audit/service';

const putSchema = z.object({
  year: z.number().int().min(2000).max(2100),
  month: z.number().int().min(1).max(12),
  rows: z.array(z.object({
    departmentId: z.number().int().positive(),
    amount: z.number().min(0),
  })).max(500),
});

function yearMonth(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const year = parseInt(searchParams.get('year') ?? '');
  const month = parseInt(searchParams.get('month') ?? '');
  if (!year || !month || month < 1 || month > 12) return null;
  return { year, month };
}

export async function GET(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const ym = yearMonth(request);
  if (!ym) return NextResponse.json({ error: 'year and month are required' }, { status: 400 });

  const [departments, budgets] = await Promise.all([
    prisma.department.findMany({ where: { deletedAt: null, isActive: true }, orderBy: { name: 'asc' }, select: { id: true, code: true, name: true } }),
    prisma.departmentBudget.findMany({ where: { companyId: scope.companyId, year: ym.year, month: ym.month } }),
  ]);
  const byDept = new Map(budgets.map((b) => [b.departmentId, b]));

  return NextResponse.json({
    year: ym.year,
    month: ym.month,
    data: departments.map((d) => ({
      departmentId: d.id,
      code: d.code,
      name: d.name,
      amount: byDept.has(d.id) ? Number(byDept.get(d.id)!.amount) : null,
    })),
  });
}

export async function PUT(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const parsed = putSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }
  const { year, month, rows } = parsed.data;

  await prisma.$transaction(async (tx) => {
    for (const r of rows) {
      if (!r.amount) {
        await tx.departmentBudget.deleteMany({ where: { companyId: scope.companyId, departmentId: r.departmentId, year, month } });
      } else {
        await tx.departmentBudget.upsert({
          where: { companyId_departmentId_year_month: { companyId: scope.companyId, departmentId: r.departmentId, year, month } },
          create: { companyId: scope.companyId, departmentId: r.departmentId, year, month, amount: r.amount },
          update: { amount: r.amount },
        });
      }
    }
  });
  await audit({
    companyId: scope.companyId,
    entityType: 'DepartmentBudget',
    entityId: 0,
    entityRef: `${year}-${String(month).padStart(2, '0')}`,
    action: 'UPDATE',
    actor: { userId: Number(request.headers.get('x-user-id')) || null },
    after: rows,
  });
  return NextResponse.json({ saved: rows.length });
}
