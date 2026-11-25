/**
 * GET /api/masters/cost-structure?runId=
 *
 * Everything Masters → Cost Centres & Projects shows on one page: both
 * masters, every visible active employee with their current cost centre and
 * live project assignments, and — only for a role that may see payroll — one
 * payroll run's gross per employee with its project split.
 *
 * Read-only. Employees are limited to the login's data scope. Salary uses the
 * same figures as Reports → Finance → Cost Centre / Project Cost.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { hasPermission } from '@/lib/rbac';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { getCompanyId } from '@/lib/companyScope';
import { scopeContextFromHeaders, visibleEmployeeWhere } from '@/lib/employee/scope';
import { empId } from '@/lib/employeeId';
import { istTodayIso } from '@/lib/birthdays';
import { assignmentStatus, liveAssignmentWhere, toIsoDate } from '@/lib/project-assignments';
import { costCentreOn } from '@/lib/masters/costStructure';
import { cycleRuleForCompany } from '@/lib/salaryCycleDb';
import { salaryCycle } from '@/lib/salaryCycle';

const PAYABLE = ['OK', 'PROCESSED', 'PAID'];

export async function GET(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { companyId } = scope;
  const roleId = Number(request.headers.get('x-role-id'));
  const ctx = scopeContextFromHeaders(request.headers);

  const today = new Date(`${istTodayIso()}T00:00:00.000Z`);
  const visible = await visibleEmployeeWhere(ctx.userId, companyId, { isSuperAdmin: ctx.isSuperAdmin });
  const [costCentres, projects, employees, canEditMaster, canEditEmployee, canSeePayroll] = await Promise.all([
    prisma.costCentre.findMany({ where: { companyId, deletedAt: null }, orderBy: { code: 'asc' } }),
    prisma.project.findMany({ where: { companyId, deletedAt: null }, orderBy: { code: 'asc' } }),
    prisma.employee.findMany({
      where: { AND: [{ companyId, deletedAt: null, isActive: true }, visible] },
      orderBy: { firstName: 'asc' },
      select: {
        id: true,
        employeeCode: true,
        oldEmployeeCode: true,
        firstName: true,
        lastName: true,
        // Today's row as well as the open one: a future-dated move is the open row before it applies.
        jobInfos: {
          where: { OR: [{ effectiveTo: null }, { effectiveTo: { gte: today } }] },
          orderBy: { effectiveFrom: 'desc' },
          select: { effectiveFrom: true, costCentreId: true, department: { select: { name: true } } },
        },
        projectAssignments: {
          where: liveAssignmentWhere(),
          orderBy: { effectiveFrom: 'asc' },
          select: { id: true, projectId: true, contributionPercent: true, effectiveFrom: true, effectiveTo: true },
        },
      },
    }),
    hasPermission(roleId, { module: 'masters', submodule: 'org', action: 'edit' }),
    hasPermission(roleId, { module: 'employee', action: 'edit' }),
    hasPermission(roleId, { module: 'payroll', submodule: 'processing', action: 'view' }),
  ]);

  const deptIds = [...new Set(costCentres.map((c) => c.departmentId).filter((v): v is number => v !== null))];
  const ownerIds = [...new Set(costCentres.map((c) => c.ownerEmpId).filter((v): v is number => v !== null))];
  const [departments, owners] = await Promise.all([
    deptIds.length ? prisma.department.findMany({ where: { id: { in: deptIds } }, select: { id: true, name: true } }) : [],
    ownerIds.length ? prisma.employee.findMany({ where: { id: { in: ownerIds } }, select: { id: true, firstName: true, lastName: true } }) : [],
  ]);
  const deptById = new Map(departments.map((d) => [d.id, d.name]));
  const ownerById = new Map(owners.map((o) => [o.id, `${o.firstName} ${o.lastName}`.trim()]));

  return NextResponse.json({
    costCentres: costCentres.map((c) => ({
      id: c.id,
      code: c.code,
      name: c.name,
      description: c.description,
      isActive: c.isActive,
      departmentId: c.departmentId,
      departmentName: c.departmentId ? (deptById.get(c.departmentId) ?? null) : null,
      ownerEmpId: c.ownerEmpId,
      ownerName: c.ownerEmpId ? (ownerById.get(c.ownerEmpId) ?? null) : null,
      glCode: c.glCode,
      glName: c.glName,
    })),
    projects: projects.map((p) => ({ id: p.id, code: p.code, name: p.name, clientName: p.clientName, isActive: p.isActive })),
    employees: employees.map(({ jobInfos, ...e }) => ({
      id: e.id,
      empId: empId(e),
      name: `${e.firstName} ${e.lastName}`.trim(),
      ...jobToday(jobInfos, today),
      projects: e.projectAssignments.map((a) => ({
        id: a.id,
        projectId: a.projectId,
        percent: Number(a.contributionPercent),
        from: toIsoDate(a.effectiveFrom),
        to: toIsoDate(a.effectiveTo),
        status: assignmentStatus(a.effectiveFrom, a.effectiveTo),
      })),
    })),
    can: { editMaster: canEditMaster, assignCostCentre: canEditMaster && canEditEmployee, seeCost: canSeePayroll },
    cost: canSeePayroll ? await payrollCost(companyId, visible, Number(request.nextUrl.searchParams.get('runId')) || null) : null,
  });
}

/** The row in force today; someone who has not joined yet takes their first row. Rows come newest first. */
function jobToday(rows: { effectiveFrom: Date; costCentreId: number | null; department: { name: string } | null }[], today: Date) {
  const row = rows.find((r) => r.effectiveFrom <= today) ?? rows[rows.length - 1];
  return { department: row?.department?.name ?? null, costCentreId: row?.costCentreId ?? null };
}

async function payrollCost(companyId: number, visible: Awaited<ReturnType<typeof visibleEmployeeWhere>>, runId: number | null) {
  const runs = await prisma.payrollRun.findMany({
    where: { companyId, status: { not: 'DRAFT' } },
    orderBy: [{ year: 'desc' }, { month: 'desc' }],
    take: 24,
    select: { id: true, year: true, month: true, status: true },
  });
  const run = (runId ? runs.find((r) => r.id === runId) : undefined) ?? runs[0] ?? null;
  if (!run) return { runs: [], run: null, lines: [] };

  const [lines, rule] = await Promise.all([
    prisma.payrollLine.findMany({
      where: { payrollRunId: run.id, status: { in: PAYABLE }, employee: visible },
      select: {
        employeeId: true,
        grossEarnings: true,
        employee: {
          select: {
            jobInfos: { select: { effectiveFrom: true, effectiveTo: true, costCentreId: true } },
            projectAllocations: { where: { year: run.year, month: run.month }, select: { projectId: true, percentage: true } },
          },
        },
      },
    }),
    cycleRuleForCompany(companyId),
  ]);
  const monthEnd = salaryCycle(run.year, run.month, rule).end;

  return {
    runs,
    run,
    lines: lines.map((l) => ({
      employeeId: l.employeeId,
      costCentreId: costCentreOn(l.employee.jobInfos, monthEnd),
      gross: Number(l.grossEarnings),
      shares: l.employee.projectAllocations.map((a) => ({ projectId: a.projectId, percentage: Number(a.percentage) })),
    })),
  };
}
