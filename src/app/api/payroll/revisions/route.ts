/**
 * GET  /api/payroll/revisions  — list this company's revision requests
 *                                 (optional ?status=, ?employeeId= filters)
 * POST /api/payroll/revisions  — create a DRAFT (or PENDING_MANAGER, if
 *                                 body.submit is true — see
 *                                 lib/salaryRevisionChain) revision request.
 *                                 Server computes whichever of
 *                                 incrementAmount/incrementPercent/
 *                                 revisedGross wasn't the direct input.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { revisionSubmitState } from '@/lib/salaryRevisionChain';
import { flowOnHoldResponse } from '@/lib/approvalFlowAccess';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId, findEmployeeInCompany } from '@/lib/companyScope';
import { createSalaryRevisionRequestSchema } from '@/lib/validations/payroll';

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'payroll.revision.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { searchParams } = new URL(request.url);
  const status = searchParams.get('status');
  const employeeId = searchParams.get('employeeId');

  const data = await prisma.salaryRevisionRequest.findMany({
    where: {
      companyId: scope.companyId,
      ...(status ? { status } : {}),
      ...(employeeId ? { employeeId: Number(employeeId) } : {}),
    },
    include: {
      employee: { select: { id: true, oldEmployeeCode: true, firstName: true, lastName: true } },
      arrear: { select: { id: true, status: true, netArrearTotal: true } },
    },
    orderBy: { createdAt: 'desc' },
  });

  // Reports only (?includeDirect=1): a raise saved straight on Employee →
  // Salary goes through applySalaryRevision with no SalaryRevisionRequest,
  // so it never appeared in the Salary Revision / Increment reports. Add one
  // read-only row per such revision (the employee's first revision is the
  // joining salary, not a revision, so it is skipped). Default response is
  // unchanged for the Revisions workflow screen.
  if (searchParams.get('includeDirect') === '1' && !status) {
    const revisions = await prisma.employeeSalaryRevision.findMany({
      where: {
        employee: { companyId: scope.companyId, deletedAt: null },
        ...(employeeId ? { employeeId: Number(employeeId) } : {}),
      },
      select: {
        id: true, employeeId: true, grossSalary: true, effectiveFrom: true, createdAt: true,
        appliedFromRequest: { select: { id: true } },
        employee: { select: { id: true, oldEmployeeCode: true, firstName: true, lastName: true } },
      },
      orderBy: [{ employeeId: 'asc' }, { effectiveFrom: 'asc' }],
    });
    const direct = [];
    for (let i = 1; i < revisions.length; i++) {
      const rev = revisions[i];
      const prev = revisions[i - 1];
      if (prev.employeeId !== rev.employeeId || rev.appliedFromRequest) continue;
      const oldGross = Number(prev.grossSalary);
      const newGross = Number(rev.grossSalary);
      direct.push({
        id: -rev.id,
        employeeId: rev.employeeId,
        employee: rev.employee,
        revisionType: 'DIRECT',
        revisionMethod: 'DIRECT',
        currentGross: oldGross,
        incrementAmount: newGross - oldGross,
        incrementPercent: oldGross > 0 ? Number((((newGross - oldGross) / oldGross) * 100).toFixed(2)) : null,
        revisedGross: newGross,
        effectiveFrom: rev.effectiveFrom,
        status: 'APPLIED',
        createdAt: rev.createdAt,
        arrear: null,
      });
    }
    const merged = [...data, ...direct].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
    return NextResponse.json({ data: merged });
  }

  return NextResponse.json({ data });
}

export async function POST(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'payroll.revision.edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const performedByUserId = Number(request.headers.get('x-user-id')) || null;

  const parsed = createSalaryRevisionRequestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }
  const data = parsed.data;

  const employee = await findEmployeeInCompany(data.employeeId, scope.companyId);
  if (!employee) return NextResponse.json({ error: 'Employee not found' }, { status: 404 });
  if (data.submit) {
    const blocked = await flowOnHoldResponse(scope.companyId, 'SALARY_REVISION');
    if (blocked) return blocked;
  }
  const submitState = data.submit ? await revisionSubmitState(scope.companyId, data.employeeId) : null;

  const currentRevision = await prisma.employeeSalaryRevision.findFirst({
    where: { employeeId: data.employeeId, effectiveTo: null },
    include: { components: true },
  });
  if (!currentRevision) {
    return NextResponse.json({ error: 'This employee has no current salary structure to revise.' }, { status: 400 });
  }
  const currentGross = Number(currentRevision.grossSalary);

  let incrementAmount: number;
  let incrementPercent: number;
  let revisedGross: number;
  if (data.revisionMethod === 'PERCENTAGE') {
    incrementPercent = data.incrementPercent!;
    incrementAmount = Math.round(currentGross * (incrementPercent / 100));
    revisedGross = currentGross + incrementAmount;
  } else if (data.revisionMethod === 'FIXED_AMOUNT') {
    incrementAmount = data.incrementAmount!;
    revisedGross = currentGross + incrementAmount;
    incrementPercent = currentGross > 0 ? Number(((incrementAmount / currentGross) * 100).toFixed(2)) : 0;
  } else {
    revisedGross = data.revisedGross!;
    incrementAmount = revisedGross - currentGross;
    incrementPercent = currentGross > 0 ? Number(((incrementAmount / currentGross) * 100).toFixed(2)) : 0;
  }

  if (data.components.length > 0) {
    const validCount = await prisma.salaryComponent.count({
      where: { id: { in: data.components.map((c) => c.salaryComponentId) }, companyId: scope.companyId },
    });
    if (validCount !== new Set(data.components.map((c) => c.salaryComponentId)).size) {
      return NextResponse.json({ error: 'One or more salary components do not belong to this company.' }, { status: 400 });
    }
  }

  // When the client didn't provide component-level revisions, auto-fill
  // using the company's active GrossSplitRule rows (Masters > Gross Split
  // Rules). Each rule's percentOfGross is applied to revisedGross to
  // derive the revised component amount. The client can still override
  // individual components by passing them explicitly.
  const currentByComponent = new Map(currentRevision.components.map((c) => [c.salaryComponentId, Number(c.amount)]));
  let componentsToCreate = data.components.map((c) => ({
    salaryComponentId: c.salaryComponentId,
    currentAmount: currentByComponent.get(c.salaryComponentId) ?? 0,
    revisedAmount: c.revisedAmount,
  }));
  if (data.components.length > 0) {
    // The earnings must make up the revised gross: payroll pays the components.
    // Components outside gross (CTC-only, e.g. performance incentive) don't count.
    const inGross = new Set(
      (
        await prisma.salaryComponent.findMany({
          where: { id: { in: data.components.map((c) => c.salaryComponentId) }, type: 'earning', includeInGross: true, grossTier: { not: 'NON_PAYROLL' } },
          select: { id: true },
        })
      ).map((c) => c.id),
    );
    const total = data.components.reduce((sum, c) => sum + (inGross.has(c.salaryComponentId) ? c.revisedAmount : 0), 0);
    if (inGross.size > 0 && Math.abs(total - revisedGross) > 1) {
      return NextResponse.json({ error: `The earnings add up to ₹${total}, the revised gross is ₹${revisedGross}. They must be equal.` }, { status: 400 });
    }
  }
  if (data.components.length === 0) {
    const splitRules = await prisma.grossSplitRule.findMany({
      where: { companyId: scope.companyId, isActive: true, percentOfGross: { gt: 0 } },
      include: { salaryComponent: { select: { id: true, type: true } } },
    });
    componentsToCreate = splitRules.map((rule) => ({
      salaryComponentId: rule.salaryComponentId,
      currentAmount: currentByComponent.get(rule.salaryComponentId) ?? 0,
      revisedAmount: Math.round(revisedGross * (Number(rule.percentOfGross) / 100)),
    }));
    // Rounding leaves a rupee or two: the largest takes it.
    const gap = revisedGross - componentsToCreate.reduce((sum, c) => sum + c.revisedAmount, 0);
    if (gap !== 0 && componentsToCreate.length > 0 && Math.abs(gap) <= componentsToCreate.length) {
      componentsToCreate.reduce((m, c) => (c.revisedAmount > m.revisedAmount ? c : m)).revisedAmount += gap;
    }
  }

  const created = await prisma.salaryRevisionRequest.create({
    data: {
      companyId: scope.companyId,
      employeeId: data.employeeId,
      revisionType: data.revisionType,
      revisionMethod: data.revisionMethod,
      currentGross,
      incrementPercent,
      incrementAmount,
      revisedGross,
      effectiveFrom: data.effectiveFrom,
      remarks: data.remarks ?? null,
      status: submitState?.status ?? 'DRAFT',
      approvalStage: submitState?.approvalStage ?? null,
      createdByUserId: performedByUserId,
      components: { create: componentsToCreate },
    },
    include: { components: true },
  });

  return NextResponse.json(created, { status: 201 });
}
