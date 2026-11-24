/**
 * GET  /api/masters/payroll-workflow-config — this company's workflow config (or defaults).
 * PUT  /api/masters/payroll-workflow-config — upsert this company's workflow config.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { getCompanyId } from '@/lib/companyScope';
import { payrollWorkflowConfigSchema } from '@/lib/validations/master';
import { LOCKED_PAYROLL_STATUSES, LOCKED_SUMMARY_STATUSES } from '@/lib/attendanceFreeze';
import { makeCycleRule, sameCycle } from '@/lib/salaryCycle';
import { cycleRuleForCompany } from '@/lib/salaryCycleDb';

const DEFAULTS = {
  enableValidatedStage: false,
  enableSubmittedStage: false,
  enablePostedStage: false,
  approvalStages: 'HR',
  cutoffDayOfMonth: null,
  cycleFrom: null,
  allowReopenAfterLock: true,
  reopenRequiresReason: true,
};

const isoDate = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);

export async function GET(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const record = await prisma.payrollWorkflowConfig.findUnique({ where: { companyId: scope.companyId } });
  return NextResponse.json(record ? { ...record, cycleFrom: isoDate(record.cycleFrom) } : DEFAULTS);
}

export async function PUT(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const parsed = payrollWorkflowConfigSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    const details = parsed.error.flatten();
    const cycleError = details.fieldErrors.cycleFrom?.[0] ?? details.fieldErrors.cutoffDayOfMonth?.[0];
    return NextResponse.json({ error: cycleError ?? 'Validation failed', details }, { status: 400 });
  }

  // Changing the cycle moves dates between salary months, so it must leave
  // every locked month as it is: a date paid in one month could otherwise be
  // paid again in the next, or in none.
  const before = await cycleRuleForCompany(scope.companyId);
  const after = makeCycleRule(parsed.data.cutoffDayOfMonth, parsed.data.cycleFrom);
  if (before?.cutoffDay !== after?.cutoffDay || before?.from !== after?.from) {
    const [summaries, runs] = await Promise.all([
      prisma.monthlyAttendanceSummary.findMany({
        where: { status: { in: [...LOCKED_SUMMARY_STATUSES] }, employee: { companyId: scope.companyId } },
        distinct: ['year', 'month'],
        select: { year: true, month: true },
      }),
      prisma.payrollRun.findMany({
        where: { companyId: scope.companyId, status: { in: [...LOCKED_PAYROLL_STATUSES] } },
        select: { year: true, month: true },
      }),
    ]);
    const hit = [...runs, ...summaries].find((m) => !sameCycle(m.year, m.month, before, after));
    if (hit) {
      return NextResponse.json(
        { error: `This would change the days of ${String(hit.month).padStart(2, '0')}/${hit.year}, which is already frozen or approved, so they could be paid twice or missed. Use a later start date.` },
        { status: 409 }
      );
    }
  }

  const data = { ...parsed.data, cycleFrom: parsed.data.cycleFrom ? new Date(`${parsed.data.cycleFrom}T00:00:00.000Z`) : null };
  const record = await prisma.payrollWorkflowConfig.upsert({
    where: { companyId: scope.companyId },
    create: { ...data, companyId: scope.companyId },
    update: data,
  });

  return NextResponse.json({ ...record, cycleFrom: isoDate(record.cycleFrom) });
}
