/**
 * POST /api/payroll/runs/[id]/auto-payroll
 *
 * One-click automation: Calculate → Approve.
 *
 * It no longer marks the lines PROCESSED (2026-11-17). Processed now means the
 * salary was credited: finance marks it from Reports > Payroll > Overall Salary
 * Processing (lines/mark-processed) once the bank credit is done, or HR uses
 * Mark Processed on Salary Processing. Marking here set every employee to
 * Processed — and opened their payslip — before any salary had been paid.
 * HOLD lines are left as HOLD; OK lines stay pending.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { checkDesk } from '@/lib/monthClose/server';
import { capturePayslipFacts } from '@/lib/payroll/payslip-facts';
import { calculatePayrollRun } from '@/lib/payrollCalculation';
import { empId } from '@/lib/employeeId';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const permErr = await checkSpecificPermission(request, 'payroll.processing.approve');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const deskErr = await checkDesk(request, scope.companyId, 'approve');
  if (deskErr) return deskErr;

  const { id } = await params;
  const runId = parseInt(id);
  const userId = Number(request.headers.get('x-user-id'));

  const run = await prisma.payrollRun.findFirst({ where: { id: runId, companyId: scope.companyId } });
  if (!run) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  if (run.status === 'LOCKED' || run.status === 'POSTED') {
    return NextResponse.json({ error: `Run is ${run.status} — cannot auto-payroll` }, { status: 409 });
  }

  // Step 1: Calculate (if not yet approved)
  let calcResult: { calculated: number; onHold: number } | null = null;
  if (run.status === 'DRAFT' || run.status === 'CALCULATED') {
    calcResult = await calculatePayrollRun(runId);
  }

  // Step 2: Approve (if not yet approved). Held employees no longer block it
  // (2026-11-18): HR processes the rest now and the held ones in a later
  // batch. A run with nobody payable is still not approved — approving a
  // HOLD-only run used to silently lock in all-zero figures (WORKLOG 2026-10-07).
  let approved = false;
  if (run.status !== 'APPROVED') {
    const okCount = await prisma.payrollLine.count({ where: { payrollRunId: runId, status: 'OK' } });
    if (okCount > 0) {
      await prisma.payrollRun.update({
        where: { id: runId },
        data: { status: 'APPROVED', approvedAt: new Date(), approvedByUserId: userId },
      });
      approved = true;
      // Bank account + leave balances as of approval, for the payslip (never fails the run).
      await capturePayslipFacts(runId);
    }
  }

  // Step 3 (reporting only): where each line stands. Nothing is marked
  // PROCESSED here any more — see the header.
  const lines = await prisma.payrollLine.findMany({
    where: { payrollRunId: runId },
    select: {
      id: true,
      status: true,
      employeeId: true,
      employee: {
        select: {
          employeeCode: true, oldEmployeeCode: true,
          firstName: true,
          lastName: true,
          officeEmail: true,
          personalDetails: { select: { personalEmail: true } },
        },
      },
    },
  });

  const pendingCount = lines.filter((l) => l.status === 'OK').length;
  const holdLines = lines.filter((l) => l.status === 'HOLD');
  const processedCount = lines.filter((l) => l.status === 'PROCESSED').length;
  const holdCount = holdLines.length;

  // Resolve notification email for each processed employee:
  // officeEmail → personalEmail fallback. Email sending is not yet wired
  // (per user request — skip email for now), but we return the resolved
  // addresses so the frontend can display them and future email wiring
  // has the data ready.
  const processedEmployees = lines
    .filter((l) => l.status === 'PROCESSED')
    .map((l) => {
      const officeEmail = l.employee.officeEmail;
      const personalEmail = l.employee.personalDetails?.personalEmail ?? null;
      const notificationEmail = officeEmail ?? personalEmail ?? null;
      return {
        employeeCode: empId(l.employee),
        name: `${l.employee.firstName} ${l.employee.lastName}`.trim(),
        officeEmail,
        personalEmail,
        notificationEmail,
      };
    });

  return NextResponse.json({
    message: approved || run.status === 'APPROVED'
      ? `Payroll calculated and approved: ${pendingCount} pending, ${holdCount} on hold. Select the employees to pay (or Process all pending) to send them to Reports.`
      : `Calculated, but every employee is on hold — approval was skipped. Resolve the hold reasons (e.g. verify attendance) and run it again.`,
    calculated: calcResult?.calculated ?? 0,
    onHold: holdCount,
    approved,
    processed: processedCount,
    pending: pendingCount,
    processedEmployees,
    holdEmployees: holdLines.map((l) => ({
      employeeCode: empId(l.employee),
      name: `${l.employee.firstName} ${l.employee.lastName}`.trim(),
    })),
  });
}
