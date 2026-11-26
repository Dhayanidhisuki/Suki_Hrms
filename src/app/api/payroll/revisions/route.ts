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
import { flowOnHoldResponse } from '@/lib/approvalFlowAccess';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId, findEmployeeInCompany } from '@/lib/companyScope';
import { createSalaryRevisionRequestSchema } from '@/lib/validations/payroll';
import { createRevisionRequest } from '@/lib/payroll/revisionCreate';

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

  const result = await createRevisionRequest(scope.companyId, performedByUserId, data);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(result.created, { status: 201 });
}
