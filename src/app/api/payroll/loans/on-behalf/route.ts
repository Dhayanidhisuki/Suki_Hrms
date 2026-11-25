/**
 * /api/payroll/loans/on-behalf — apply for a loan on an employee's behalf (Approvals > Loan Approval and
 * ESS > My Loans, "Apply for team member" / "Apply Loan").
 *
 *   Reporting manager — for their own team (Level-1 or Level-2 reports).
 *   HR / admin (payroll.processing.manage) — for any employee; may tick
 *     "approve now" so the loan is created already approved, ready to
 *     disburse from Payroll > Loans.
 *
 * GET  → { canApproveNow, employees: [{ id, label }], loanTypes: [...] }
 * GET ?view=raised      → { data } loans this login raised for others (HR / admin: every
 *                         loan raised on someone's behalf), with who raised each
 * GET ?view=annotations → { raisedBy: { [loanId]: name } } for the approval list
 *                         (needs payroll.processing.view)
 * GET ?view=for-me      → { raisedBy: { [loanId]: name } } the login's own loans that
 *                         someone else raised
 * POST { employeeId, loanTypeId, principal, tenureMonths, remarks?, approveNow? }
 *   Same checks as the employee's own application (ESS > My Loans): loan
 *   type limits, one open loan per type, Approval Chain start, Hold block.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { netSalaryCapError } from '@/lib/loanLimit';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { resolveOwnEmployeeId } from '@/lib/reportingManager';
import { generateInstallmentSchedule } from '@/lib/loanCalculation';
import { chainStart } from '@/lib/approvalChainEngine';
import { flowOnHoldResponse } from '@/lib/approvalFlowAccess';
import { empId } from '@/lib/employeeId';

const schema = z.object({
  employeeId: z.coerce.number().int().positive(),
  loanTypeId: z.coerce.number().int().positive(),
  principal: z.coerce.number().min(0.01),
  tenureMonths: z.coerce.number().int().min(1).max(120),
  remarks: z.string().trim().max(500).optional().nullable(),
  approveNow: z.boolean().optional(),
});

/** Who the caller may apply for: everyone (HR / admin) or their team, else nobody. */
async function callerScope(request: NextRequest, companyId: number) {
  const userId = Number(request.headers.get('x-user-id')) || 0;
  const isHr = (await checkSpecificPermission(request, 'payroll.processing.manage')) === null;
  const ownEmployeeId = userId ? await resolveOwnEmployeeId(userId) : null;
  const where = isHr
    ? { companyId, deletedAt: null, isActive: true }
    : ownEmployeeId
      ? { companyId, deletedAt: null, isActive: true, OR: [{ reportingManagerId: ownEmployeeId }, { secondReportingManagerId: ownEmployeeId }] }
      : null;
  return { userId, isHr, where };
}

/** Loans raised on someone else's behalf (requester ≠ the employee's own login), with the requester's name. */
async function onBehalfLoans(where: Record<string, unknown>) {
  const loans = await prisma.loan.findMany({
    where: { ...where, requestedByUserId: { not: null } },
    include: {
      employee: { select: { userId: true, oldEmployeeCode: true, employeeCode: true, firstName: true, lastName: true } },
      loanType: { select: { name: true } },
    },
    orderBy: { createdAt: 'desc' },
    take: 300,
  });
  const raised = loans.filter((l) => l.requestedByUserId !== l.employee.userId);
  const userIds = [...new Set(raised.map((l) => l.requestedByUserId!))];
  const users = userIds.length
    ? await prisma.user.findMany({
        where: { id: { in: userIds } },
        select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } },
      })
    : [];
  const nameOf = new Map(users.map((u) => [u.id, u.employee ? `${u.employee.firstName} ${u.employee.lastName}`.trim() : u.email]));
  return raised.map((l) => ({ loan: l, raisedBy: nameOf.get(l.requestedByUserId!) ?? 'Another user' }));
}

export async function GET(request: NextRequest) {
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const view = request.nextUrl.searchParams.get('view');

  if (view === 'annotations') {
    const permErr = await checkSpecificPermission(request, 'payroll.processing.view');
    if (permErr) return permErr;
    const rows = await onBehalfLoans({ companyId: scope.companyId });
    return NextResponse.json({ raisedBy: Object.fromEntries(rows.map((r) => [r.loan.id, r.raisedBy])) });
  }

  const userId = Number(request.headers.get('x-user-id')) || 0;
  if (view === 'for-me') {
    const own = userId ? await resolveOwnEmployeeId(userId) : null;
    if (!own) return NextResponse.json({ raisedBy: {} });
    const rows = await onBehalfLoans({ companyId: scope.companyId, employeeId: own });
    return NextResponse.json({ raisedBy: Object.fromEntries(rows.map((r) => [r.loan.id, r.raisedBy])) });
  }

  const { isHr, where } = await callerScope(request, scope.companyId);
  if (view === 'raised') {
    const rows = await onBehalfLoans(isHr ? { companyId: scope.companyId } : { companyId: scope.companyId, requestedByUserId: userId });
    return NextResponse.json({
      data: rows.map(({ loan: l, raisedBy }) => ({
        id: l.id,
        code: l.code,
        status: l.status,
        principal: l.principal,
        installmentAmount: l.installmentAmount,
        tenureMonths: l.tenureMonths,
        createdAt: l.createdAt,
        rejectionReason: l.rejectionReason,
        employee: `${empId(l.employee)} — ${l.employee.firstName} ${l.employee.lastName}`.trim(),
        loanType: l.loanType.name,
        raisedBy,
      })),
    });
  }
  const [employees, loanTypes] = await Promise.all([
    where
      ? prisma.employee.findMany({
          where,
          select: { id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true },
          orderBy: { firstName: 'asc' },
        })
      : [],
    prisma.loanType.findMany({
      where: { deletedAt: null, isActive: true },
      select: { id: true, code: true, name: true, minAmount: true, maxAmount: true, maxPercentOfNetSalary: true },
      orderBy: { name: 'asc' },
    }),
  ]);
  return NextResponse.json({
    canApproveNow: isHr,
    employees: employees.map((e) => ({ id: e.id, label: `${empId(e)} — ${e.firstName} ${e.lastName}`.trim() })),
    loanTypes,
  });
}

export async function POST(request: NextRequest) {
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  // Masters > Approval Chain: no new requests while this flow is on Hold.
  const flowHold = await flowOnHoldResponse(scope.companyId, 'LOAN');
  if (flowHold) return flowHold;

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  const { employeeId, loanTypeId, principal, tenureMonths, remarks, approveNow } = parsed.data;

  const { userId, isHr, where } = await callerScope(request, scope.companyId);
  if (!userId) return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
  const employee = where ? await prisma.employee.findFirst({ where: { ...where, id: employeeId }, select: { id: true, oldEmployeeCode: true } }) : null;
  if (!employee) {
    return NextResponse.json(
      { error: isHr ? 'Employee not found in this company' : 'You can apply only for your own team members' },
      { status: isHr ? 404 : 403 }
    );
  }
  if (approveNow && !isHr) return NextResponse.json({ error: 'Only HR / admin can approve while applying' }, { status: 403 });

  const loanType = await prisma.loanType.findFirst({ where: { id: loanTypeId, deletedAt: null } });
  if (!loanType || !loanType.isActive) return NextResponse.json({ error: 'Invalid or inactive loan type' }, { status: 400 });
  if (loanType.minAmount && principal < Number(loanType.minAmount)) {
    return NextResponse.json({ error: `Amount below minimum (${loanType.minAmount}) for this loan type` }, { status: 400 });
  }
  if (loanType.maxAmount && principal > Number(loanType.maxAmount)) {
    return NextResponse.json({ error: `Amount exceeds maximum (${loanType.maxAmount}) for this loan type` }, { status: 400 });
  }
  const capError = await netSalaryCapError(loanType, employeeId, principal);
  if (capError) return NextResponse.json({ error: capError }, { status: 400 });
  const existingOpen = await prisma.loan.findFirst({
    where: { employeeId, loanTypeId, status: { in: ['pending', 'approved', 'active'] } },
  });
  if (existingOpen) return NextResponse.json({ error: 'This employee already has an open request/loan of this type' }, { status: 409 });

  const disbursementDate = new Date();
  const schedule = generateInstallmentSchedule(principal, 0, tenureMonths, disbursementDate);
  const installmentAmount = schedule[0]?.totalAmount ?? Number((principal / tenureMonths).toFixed(2));
  const code = `LN-${employee.oldEmployeeCode?.trim() || employee.id}-${Date.now().toString(36).toUpperCase()}`;
  // Approved straight away (HR ticked "approve now") skips the approval chain.
  const chain = approveNow ? null : await chainStart(scope.companyId, 'LOAN', employeeId);

  const loan = await prisma.loan.create({
    data: {
      ...(chain ? { approvalStage: chain.stage } : {}),
      companyId: scope.companyId,
      employeeId,
      loanTypeId,
      code,
      principal,
      interestRate: 0,
      tenureMonths,
      installmentAmount,
      disbursementDate,
      outstandingBalance: principal,
      status: approveNow ? 'approved' : 'pending',
      requestedByUserId: userId,
      ...(approveNow ? { approvedByUserId: userId, approvedAt: new Date() } : {}),
      remarks: remarks || null,
    },
    include: { loanType: { select: { code: true, name: true } } },
  });
  return NextResponse.json(loan, { status: 201 });
}
