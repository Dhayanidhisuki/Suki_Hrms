/**
 * GET  /api/payroll/project-allocations?year&month&page&limit&search
 *      Employees of the company with their project allocations for one
 *      payroll month (KUN "Project Wise General Costing" input grid).
 * PUT  { year, month, employeeId, allocations: [{projectId, percentage, category}] }
 *      Replace one employee's allocation set for the month. Non-empty sets
 *      must total exactly 100% (the costing sheet's invariant); an empty
 *      array clears the employee's allocations for the month.
 * POST { action: 'copy', year, month }
 *      Copy-forward: duplicate the previous month's allocations for every
 *      employee who has none in the target month yet.
 * POST { action: 'from-assignments', year, month }
 *      Fill the month from Masters > Cost Centres & Projects assignments
 *      (day-weighted over the salary month) for every employee who has no
 *      allocation in it yet. Existing allocations are never touched.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { audit } from '@/lib/platform/audit/service';
import { empId } from '@/lib/employeeId';
import { monthProjectShares } from '@/lib/masters/costStructure';
import { salaryCycle } from '@/lib/salaryCycle';
import { cycleRuleForCompany } from '@/lib/salaryCycleDb';

const ALLOCATION_CATEGORIES = ['PRODUCTION', 'FAI'] as const;

const allocationRowSchema = z.object({
  projectId: z.number().int().positive(),
  percentage: z.number().min(0.01).max(100),
  category: z.enum(ALLOCATION_CATEGORIES).default('PRODUCTION'),
});

const putSchema = z.object({
  year: z.number().int().min(2000).max(2100),
  month: z.number().int().min(1).max(12),
  employeeId: z.number().int().positive(),
  allocations: z.array(allocationRowSchema).max(60),
});

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'payroll.processing.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { searchParams } = new URL(request.url);
  const year = parseInt(searchParams.get('year') ?? '');
  const month = parseInt(searchParams.get('month') ?? '');
  if (!year || !month || month < 1 || month > 12) {
    return NextResponse.json({ error: 'year and month are required' }, { status: 400 });
  }
  const page = Math.max(1, parseInt(searchParams.get('page') ?? '1') || 1);
  const limit = Math.min(200, Math.max(1, parseInt(searchParams.get('limit') ?? '50') || 50));
  const search = searchParams.get('search') ?? '';
  const departmentId = parseInt(searchParams.get('departmentId') ?? '');

  const where = {
    companyId: scope.companyId,
    deletedAt: null,
    isActive: true,
    ...(search ? {
      OR: [
        { employeeCode: { contains: search } },
        { oldEmployeeCode: { contains: search } },
        { firstName: { contains: search } },
        { lastName: { contains: search } },
      ],
    } : {}),
    ...(departmentId ? { jobInfos: { some: { effectiveTo: null, departmentId } } } : {}),
  };

  const [employees, total, projects] = await Promise.all([
    prisma.employee.findMany({
      where,
      skip: (page - 1) * limit,
      take: limit,
      orderBy: { employeeCode: 'asc' },
      select: {
        id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true,
        jobInfos: { where: { effectiveTo: null }, take: 1, select: { department: { select: { name: true } } } },
        projectAllocations: { where: { year, month }, select: { projectId: true, percentage: true, category: true } },
      },
    }),
    prisma.employee.count({ where }),
    prisma.project.findMany({ where: { companyId: scope.companyId, deletedAt: null, isActive: true }, orderBy: { code: 'asc' }, select: { id: true, code: true, name: true } }),
  ]);

  let allocated = 0;
  const data = employees.map((e) => {
    const totalPct = e.projectAllocations.reduce((s, a) => s + Number(a.percentage), 0);
    if (Math.abs(totalPct - 100) <= 0.01) allocated += 1;
    return {
      employeeId: e.id,
      employeeCode: empId(e),
      name: `${e.firstName} ${e.lastName}`.trim(),
      department: e.jobInfos[0]?.department?.name ?? null,
      totalPct: Math.round(totalPct * 100) / 100,
      allocations: e.projectAllocations.map((a) => ({ projectId: a.projectId, percentage: Number(a.percentage), category: a.category })),
    };
  });

  return NextResponse.json({
    year, month, projects, data,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    summary: { allocated },
  });
}

export async function PUT(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'payroll.processing.edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const parsed = putSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }
  const { year, month, employeeId, allocations } = parsed.data;

  const employee = await prisma.employee.findFirst({
    where: { id: employeeId, companyId: scope.companyId, deletedAt: null },
    select: { id: true, employeeCode: true, oldEmployeeCode: true },
  });
  if (!employee) return NextResponse.json({ error: 'Employee not found' }, { status: 404 });

  if (allocations.length > 0) {
    const total = allocations.reduce((s, a) => s + a.percentage, 0);
    if (Math.abs(total - 100) > 0.01) {
      return NextResponse.json({ error: `Allocations must total 100% (got ${total.toFixed(2)}%)` }, { status: 400 });
    }
    const projectIds = [...new Set(allocations.map((a) => a.projectId))];
    const valid = await prisma.project.count({ where: { id: { in: projectIds }, companyId: scope.companyId, deletedAt: null } });
    if (valid !== projectIds.length) {
      return NextResponse.json({ error: 'One or more projects are invalid for this company' }, { status: 400 });
    }
  }

  const result = await prisma.$transaction(async (tx) => {
    await tx.employeeProjectAllocation.deleteMany({ where: { employeeId, year, month } });
    if (allocations.length) {
      await tx.employeeProjectAllocation.createMany({
        data: allocations.map((a) => ({ employeeId, projectId: a.projectId, year, month, percentage: a.percentage, category: a.category })),
      });
    }
    return tx.employeeProjectAllocation.findMany({ where: { employeeId, year, month } });
  });

  await audit({
    companyId: scope.companyId,
    entityType: 'EmployeeProjectAllocation',
    entityId: employeeId,
    entityRef: `${empId(employee)} ${year}-${String(month).padStart(2, '0')}`,
    action: 'UPDATE',
    actor: { userId: Number(request.headers.get('x-user-id')) || null },
    after: { count: result.length, allocations },
  });
  return NextResponse.json({ employeeId, year, month, count: result.length });
}

export async function POST(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'payroll.processing.edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const body = await request.json().catch(() => null) as { action?: string; year?: number; month?: number } | null;
  if ((body?.action !== 'copy' && body?.action !== 'from-assignments') || !body.year || !body.month || body.month > 12) {
    return NextResponse.json({ error: "Expected { action: 'copy' | 'from-assignments', year, month }" }, { status: 400 });
  }
  const { year, month } = body;
  if (body.action === 'from-assignments') {
    return fillFromAssignments(scope.companyId, year, month, Number(request.headers.get('x-user-id')) || null);
  }
  const fromMonth = month === 1 ? 12 : month - 1;
  const fromYear = month === 1 ? year - 1 : year;

  const source = await prisma.employeeProjectAllocation.findMany({
    where: { year: fromYear, month: fromMonth, employee: { companyId: scope.companyId, deletedAt: null, isActive: true } },
    select: { employeeId: true, projectId: true, percentage: true, category: true },
  });
  if (!source.length) {
    return NextResponse.json({ copied: 0, message: `No allocations found for ${fromYear}-${String(fromMonth).padStart(2, '0')}` });
  }

  const haveTarget = await prisma.employeeProjectAllocation.findMany({
    where: { year, month, employeeId: { in: [...new Set(source.map((s) => s.employeeId))] } },
    select: { employeeId: true },
  });
  const skip = new Set(haveTarget.map((h) => h.employeeId));
  const toInsert = source.filter((s) => !skip.has(s.employeeId)).map((s) => ({ ...s, year, month }));

  if (toInsert.length) await prisma.employeeProjectAllocation.createMany({ data: toInsert });
  await audit({
    companyId: scope.companyId,
    entityType: 'EmployeeProjectAllocation',
    entityId: 0,
    entityRef: `${fromYear}-${String(fromMonth).padStart(2, '0')} → ${year}-${String(month).padStart(2, '0')}`,
    action: 'CREATE',
    actor: { userId: Number(request.headers.get('x-user-id')) || null },
    after: { copiedRows: toInsert.length },
  });
  return NextResponse.json({ copied: toInsert.length, skippedEmployees: skip.size });
}

async function fillFromAssignments(companyId: number, year: number, month: number, userId: number | null) {
  const { start, end } = salaryCycle(year, month, await cycleRuleForCompany(companyId));
  const inMonth = { effectiveFrom: { lte: end }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: start } }], project: { deletedAt: null } };
  const employees = await prisma.employee.findMany({
    where: { companyId, deletedAt: null, isActive: true, projectAssignments: { some: inMonth } },
    select: {
      id: true,
      projectAllocations: { where: { year, month }, select: { id: true }, take: 1 },
      projectAssignments: { where: inMonth, select: { projectId: true, contributionPercent: true, effectiveFrom: true, effectiveTo: true } },
    },
  });

  let keptExisting = 0;
  let below100 = 0;
  let filled = 0;
  const toInsert: { employeeId: number; projectId: number; year: number; month: number; percentage: number; category: string }[] = [];
  for (const e of employees) {
    if (e.projectAllocations.length > 0) {
      keptExisting += 1;
      continue;
    }
    const shares = monthProjectShares(
      e.projectAssignments.map((a) => ({ projectId: a.projectId, percent: Number(a.contributionPercent), from: a.effectiveFrom, to: a.effectiveTo })),
      start,
      end
    );
    if (!shares) {
      below100 += 1;
      continue;
    }
    filled += 1;
    for (const s of shares) toInsert.push({ employeeId: e.id, projectId: s.projectId, year, month, percentage: s.percentage, category: 'PRODUCTION' });
  }

  if (toInsert.length) {
    await prisma.employeeProjectAllocation.createMany({ data: toInsert });
    await audit({
      companyId,
      entityType: 'EmployeeProjectAllocation',
      entityId: 0,
      entityRef: `assignments → ${year}-${String(month).padStart(2, '0')}`,
      action: 'CREATE',
      actor: { userId },
      after: { employees: filled, rows: toInsert.length, keptExisting, below100 },
    });
  }
  return NextResponse.json({ filled, keptExisting, below100 });
}
