/**
 * POST /api/payroll/revisions/[id]/approve
 *
 * Two-stage approval (Manager → HR):
 *   Stage 1 (PENDING_MANAGER): only the employee's own Reporting Manager
 *     (Level 1 or Level 2) may act. Advances to PENDING_HR.
 *   Stage 2 (PENDING_HR): requires payroll.revision.approve. Versions the
 *     employee's salary (applySalaryRevision, same logic the Employee >
 *     Salary tab uses) and, if the effective date is retroactive against
 *     payroll already run for this company, calculates a month-wise
 *     arrear. The arrear (if any) is included in the response so the UI
 *     can point straight to the Arrears page.
 * A revision submitted while approvers are set on Masters > Approval Chain
 * follows those approvers instead (e.g. Reporting Manager → HR → Company
 * Admin); the last one applies the revision.
 *
 * Body (optional): { plannedArrear: { year, month } | null } — the payroll month
 * the arrear is to be paid in.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { applySalaryRevision } from '@/lib/salaryRevisioning';
import { calculateArrear } from '@/lib/arrearCalculation';
import { logActivity } from '@/lib/activity-log';
import { resolveOwnEmployeeId, isManagerOfAnyLevel } from '@/lib/reportingManager';
import { isAdminRequest } from '@/lib/adminApproval';
import { decideChainApproval } from '@/lib/approvalChainEngine';
import { REVISION_PENDING_STATUSES, revisionStatusForStage } from '@/lib/salaryRevisionChain';
import { refuseSelfApproval } from '@/lib/selfApproval';
import { approveRevisionSchema, plannedPeriodError } from '@/lib/plannedArrear';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { id } = await params;
  const performedByUserId = Number(request.headers.get('x-user-id')) || null;

  const record = await prisma.salaryRevisionRequest.findFirst({
    where: { id: Number(id), companyId: scope.companyId },
    include: { components: true, employee: { select: { id: true } } },
  });
  if (!record) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (!REVISION_PENDING_STATUSES.includes(record.status)) {
    return NextResponse.json({ error: `Cannot approve a revision in ${record.status} status.` }, { status: 409 });
  }

  // Security audit 2026-11-07 (A4): no self-approval.
  const selfErr = await refuseSelfApproval(request, record.employeeId);
  if (selfErr) return selfErr;

  const body = approveRevisionSchema.safeParse((await request.json().catch(() => null)) ?? {});
  if (!body.success) {
    return NextResponse.json({ error: 'Validation failed', details: body.error.flatten() }, { status: 400 });
  }
  const { plannedArrear } = body.data;
  if (plannedArrear) {
    const plannedErr = await plannedPeriodError(scope.companyId, record.effectiveFrom, plannedArrear);
    if (plannedErr) return NextResponse.json({ error: plannedErr }, { status: 400 });
  }
  const planned = plannedArrear === undefined ? {} : { plannedArrearYear: plannedArrear?.year ?? null, plannedArrearMonth: plannedArrear?.month ?? null };

  // ── Masters > Approval Chain ───────────────────────────────────────────
  const step = await decideChainApproval(
    scope.companyId,
    'SALARY_REVISION',
    { currentStage: record.approvalStage, status: 'pending_hr' },
    { request, userId: performedByUserId ?? 0, subjectEmployeeId: record.employeeId, hrPermission: 'payroll.revision.approve', managerLevel: 'any' }
  );
  if (step.kind === 'forbidden') return NextResponse.json({ error: step.message }, { status: 403 });
  if (step.kind === 'advance') {
    const updated = await prisma.salaryRevisionRequest.update({
      where: { id: record.id },
      data: {
        ...planned,
        status: await revisionStatusForStage(scope.companyId, step.stage),
        approvalStage: step.stage,
        managerActionByUserId: performedByUserId,
        managerActionAt: new Date(),
      },
    });
    return NextResponse.json({ message: `Approved, forwarded to ${step.label}`, data: updated });
  }

  // ── Stage 1: Manager approval ──────────────────────────────────────────
  if (step.kind === 'legacy' && record.status === 'PENDING_MANAGER') {
    const ownEmployeeId = await resolveOwnEmployeeId(performedByUserId ?? 0);
    if (!isAdminRequest(request) && (!ownEmployeeId || !(await isManagerOfAnyLevel(ownEmployeeId, record.employeeId)))) {
      return NextResponse.json(
        { error: "Forbidden — only the employee's Reporting Manager can approve this stage" },
        { status: 403 }
      );
    }
    const updated = await prisma.salaryRevisionRequest.update({
      where: { id: record.id },
      data: {
        ...planned,
        status: 'PENDING_HR',
        managerActionByUserId: performedByUserId,
        managerActionAt: new Date(),
      },
    });
    return NextResponse.json({ message: 'Approved by manager, forwarded to HR', data: updated });
  }

  // ── Stage 2: HR approval (or the last chain approver) ──────────────────
  if (step.kind === 'legacy') {
    const permErr = await checkSpecificPermission(request, 'payroll.revision.approve');
    if (permErr) return permErr;
  }

  try {
    await prisma.$transaction(async (tx) => {
      const revision = await applySalaryRevision(tx, {
        employeeId: record.employeeId,
        grossSalary: Number(record.revisedGross),
        effectiveFrom: record.effectiveFrom,
        components: record.components.map((c) => ({ salaryComponentId: c.salaryComponentId, amount: Number(c.revisedAmount) })),
        performedByUserId,
      });

      await tx.salaryRevisionRequest.update({
        where: { id: record.id },
        data: {
          ...planned,
          status: 'APPROVED',
          appliedRevisionId: revision.id,
          approvedByUserId: performedByUserId,
          approvedAt: new Date(),
        },
      });

      await logActivity(tx, {
        employeeId: record.employeeId,
        activityType: 'salary_revised',
        module: 'salary',
        performedByUserId,
        newValue: { grossSalary: record.revisedGross, effectiveFrom: record.effectiveFrom, revisionRequestId: record.id },
        relatedRecordId: revision.id,
      });
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (message.includes('Overlap detected') || message.includes('must be effective after')) {
      return NextResponse.json({ error: message }, { status: 409 });
    }
    throw err;
  }

  const arrear = await calculateArrear(record.id);

  const updated = await prisma.salaryRevisionRequest.findUnique({
    where: { id: record.id },
    include: { arrear: true },
  });

  return NextResponse.json({ revision: updated, arrear });
}
