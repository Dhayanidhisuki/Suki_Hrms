/**
 * POST /api/payroll/runs/[id]/lock — APPROVED -> LOCKED (final; no
 *      further edits, mirrors Attendance's freeze).
 *
 * Locking is also where payslips are filed into the Document Module: the
 * KUN Document Module BRD wants payroll documents indexed automatically by
 * the module that produces them, and a locked run is the first point at
 * which a payslip is final.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { checkDesk } from '@/lib/monthClose/server';
import { resolveDocumentActor } from '@/lib/platform/document/actor';
import { archiveRunPayslips } from '@/lib/payroll/payslip-pdf';
import { capturePayslipFacts } from '@/lib/payroll/payslip-facts';
import { markLapsedLeavePayPaid } from '@/lib/lapsedLeavePay';
import { safeErrorMessage } from '@/lib/safeError';
import { notify } from '@/lib/platform/notification/service';
import { findBlankDays } from '@/lib/blankDays';
import { dayBefore } from '@/lib/employedDays';
import { payStage } from '@/lib/payroll/payStage';
import { salaryCycle } from '@/lib/salaryCycle';
import { cycleRuleForCompany } from '@/lib/salaryCycleDb';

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

  const run = await prisma.payrollRun.findFirst({ where: { id: runId, companyId: scope.companyId } });
  if (!run) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
  if (run.status !== 'APPROVED') {
    return NextResponse.json({ error: `Cannot lock a run that is ${run.status} — approve it first` }, { status: 409 });
  }

  const blankErr = await blankWorkingDays(scope.companyId, run);
  if (blankErr) return NextResponse.json({ error: blankErr }, { status: 409 });

  // Locking payroll IS the attendance hard lock (client rule 2026-09-07:
  // "attendance must not be editable after payroll is processed"). Freeze
  // every summary for the period in the same transaction so the Monthly
  // page shows the truth and no writer can slip through on a summary that
  // was only FINALIZED. (getAttendanceLock also checks the run status, so
  // even an employee with no summary row is covered.)
  const now = new Date();
  const [updated, frozen] = await prisma.$transaction([
    prisma.payrollRun.update({
      where: { id: runId },
      data: { status: 'LOCKED', lockedAt: now },
    }),
    prisma.monthlyAttendanceSummary.updateMany({
      where: {
        year: run.year,
        month: run.month,
        status: { not: 'FROZEN' },
        employee: { companyId: scope.companyId, deletedAt: null },
      },
      data: { status: 'FROZEN', frozenAt: now },
    }),
  ]);

  // Bank account + leave balances as of the lock, before the payslips are filed
  // below, so the filed and any reprinted payslip agree (never fails the lock).
  await capturePayslipFacts(runId);

  // Lapsed-leave payouts attached to this run are paid now that it is final.
  const lapsePaid = await markLapsedLeavePayPaid(runId);

  // File the payslips, but never fail the lock over it — the run is already
  // locked, and archiving is idempotent, so a failure here can be retried via
  // POST /api/payroll/runs/[id]/archive-payslips without side effects.
  let payslips: { filed: number; skipped: number } | null = null;
  let payslipError: string | null = null;
  try {
    const { actor } = await resolveDocumentActor(request, scope.companyId);
    payslips = await archiveRunPayslips(scope.companyId, runId, actor);
  } catch (err) {
    payslipError = safeErrorMessage(err, 'Failed to archive payslips');
    console.error('[payroll/lock] payslip archival failed', err);
  }

  // Tell each employee their payslip is ready (event PAYSLIP_PUBLISHED). Its
  // wording, and whether it goes out at all, is set by the company in
  // Masters → Mail Templates. Sent in the background — never holds up the lock.
  void notifyPayslipsPublished(scope.companyId, runId, run.year, run.month);

  return NextResponse.json({ ...updated, attendanceFrozen: frozen.count, lapsedLeavePayPaid: lapsePaid, payslips, payslipError });
}

/**
 * Why the run cannot be locked: an employee in it is paid for working days that
 * were over when their attendance was frozen and have no record. Held and
 * already credited employees are left out — they cannot be corrected here.
 */
async function blankWorkingDays(companyId: number, run: { id: number; year: number; month: number }): Promise<string | null> {
  const lines = await prisma.payrollLine.findMany({
    where: { payrollRunId: run.id },
    select: { employeeId: true, status: true, payStatus: true },
  });
  const open = lines.filter((l) => ['PENDING', 'IN_PROGRESS'].includes(payStage(l))).map((l) => l.employeeId);
  if (open.length === 0) return null;

  const summaries = await prisma.monthlyAttendanceSummary.findMany({
    where: { year: run.year, month: run.month, employee: { companyId } },
    select: { employeeId: true, frozenAt: true, readyForPayrollAt: true },
  });
  const frozenAt = new Map(summaries.map((s) => [s.employeeId, s.frozenAt ?? s.readyForPayrollAt]));
  const now = new Date();
  const cycle = salaryCycle(run.year, run.month, await cycleRuleForCompany(companyId));
  const blank = (await findBlankDays(companyId, cycle, open, (id) => dayBefore(frozenAt.get(id) ?? now))).filter((e) => e.lop > 0);
  if (blank.length === 0) return null;

  const named = blank.slice(0, 5).map((e) => `${e.empId} ${e.name} (${e.lop})`).join(', ');
  const more = blank.length > 5 ? ` and ${blank.length - 5} more` : '';
  return `Cannot lock: ${blank.length} employee(s) have working days with no attendance — ${named}${more}. Put them on hold, reopen the month in Monthly Attendance, then finalise, freeze and push again.`;
}

async function notifyPayslipsPublished(companyId: number, runId: number, year: number, month: number) {
  try {
    const period = new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    const lines = await prisma.payrollLine.findMany({ where: { payrollRunId: runId }, select: { employeeId: true } });
    for (const employeeId of new Set(lines.map((l) => l.employeeId))) {
      await notify(companyId, 'PAYSLIP_PUBLISHED', {
        moduleCode: 'PAYR',
        subjectEmpId: employeeId,
        sourceEntityType: 'PAYROLL_RUN',
        sourceEntityId: runId,
        correlationId: `payslip-${runId}-${employeeId}`,
        linkPath: '/ess/payslip',
        data: { Request: { Period: period } },
      }).catch((err) => console.error('[payroll/lock] payslip notice failed for employee', employeeId, err));
    }
  } catch (err) {
    console.error('[payroll/lock] payslip notices failed', err);
  }
}
