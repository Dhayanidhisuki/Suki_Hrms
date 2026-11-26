/**
 * GET   /api/workforce/leave/balances?employeeId=&year=
 * PATCH /api/workforce/leave/balances
 *
 * Per-employee leave entitlement. The leave master is global; this is where
 * HR gives one employee more or fewer days than the master's default.
 *
 * The override is stored in LeaveBalance.adjusted, the one bucket the annual
 * credit run (src/lib/leaveAccrual.ts) carries over untouched, so re-running
 * accrual does not wipe it. closing = opening + accrued − availed + adjusted,
 * the identity every other writer keeps. Every change is a HR_ADJUSTMENT
 * ledger row plus an audit entry, with a mandatory reason.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId, findEmployeeInCompany } from '@/lib/companyScope';
import { leaveBalanceOverrideSchema } from '@/lib/validations/workforce';
import { audit } from '@/lib/platform/audit/service';

// Comp-off draws on its own ledger and unpaid types have no balance at all.
const OVERRIDABLE = { isActive: true, deletedAt: null, isPaid: true, code: { not: 'COMPOFF' } } as const;

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'workforce.leave.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const { searchParams } = new URL(request.url);
  const employeeId = Number(searchParams.get('employeeId'));
  const year = Number(searchParams.get('year')) || new Date().getUTCFullYear();
  if (!employeeId) return NextResponse.json({ error: 'employeeId is required' }, { status: 400 });
  if (!(await findEmployeeInCompany(employeeId, scope.companyId))) {
    return NextResponse.json({ error: 'Employee not found' }, { status: 404 });
  }

  const [masters, balances, pending] = await Promise.all([
    prisma.leaveMaster.findMany({ where: OVERRIDABLE, orderBy: { name: 'asc' }, select: { id: true, code: true, name: true, defaultAnnualDays: true } }),
    prisma.leaveBalance.findMany({ where: { employeeId, year } }),
    prisma.leaveApplication.groupBy({
      by: ['leaveMasterId'],
      where: {
        employeeId,
        status: { in: ['pending_manager', 'pending_hr'] },
        fromDate: { gte: new Date(Date.UTC(year, 0, 1)), lt: new Date(Date.UTC(year + 1, 0, 1)) },
      },
      _sum: { numberOfDays: true },
    }),
  ]);

  const data = masters.map((m) => {
    const b = balances.find((x) => x.leaveMasterId === m.id);
    return {
      id: m.id,
      leaveMasterId: m.id,
      code: m.code,
      name: m.name,
      defaultAnnualDays: Number(m.defaultAnnualDays),
      hasBalance: !!b,
      openingBalance: b ? Number(b.openingBalance) : 0,
      accrued: b ? Number(b.accrued) : 0,
      availed: b ? Number(b.availed) : 0,
      adjusted: b ? Number(b.adjusted) : 0,
      closingBalance: b ? Number(b.closingBalance) : 0,
      pending: Number(pending.find((p) => p.leaveMasterId === m.id)?._sum.numberOfDays ?? 0),
    };
  });
  return NextResponse.json({ data, year });
}

export async function PATCH(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'workforce.leave.edit');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const parsed = leaveBalanceOverrideSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }
  const { employeeId, leaveMasterId, year, reason } = parsed.data;

  if (!(await findEmployeeInCompany(employeeId, scope.companyId))) {
    return NextResponse.json({ error: 'Employee not found' }, { status: 404 });
  }
  const master = await prisma.leaveMaster.findFirst({ where: { id: leaveMasterId, ...OVERRIDABLE }, select: { id: true, code: true } });
  if (!master) return NextResponse.json({ error: 'This leave type has no per-employee entitlement' }, { status: 400 });

  const userId = Number(request.headers.get('x-user-id')) || null;
  const key = { employeeId_leaveMasterId_year: { employeeId, leaveMasterId, year } };

  // Read outside the transaction, same as checkSufficientBalance does before
  // commitLeaveApproval — this is a floor check against what's already
  // availed, not a concurrent-write race the transaction needs to own.
  const existingForCheck = await prisma.leaveBalance.findUnique({ where: key });
  const availedForCheck = Number(existingForCheck?.availed ?? 0);
  const adjustedForCheck =
    parsed.data.adjusted ??
    parsed.data.totalEntitlement! - Number(existingForCheck?.openingBalance ?? 0) - Number(existingForCheck?.accrued ?? 0);
  const closingForCheck = Number(existingForCheck?.openingBalance ?? 0) + Number(existingForCheck?.accrued ?? 0) - availedForCheck + adjustedForCheck;
  if (closingForCheck < 0) {
    return NextResponse.json(
      {
        error: `Insufficient ${master.code} balance for this entitlement: ${availedForCheck.toFixed(2)} day(s) already availed, this would leave ${closingForCheck.toFixed(2)}`,
      },
      { status: 400 }
    );
  }

  const result = await prisma.$transaction(async (tx) => {
    const existing = await tx.leaveBalance.findUnique({ where: key });
    const opening = Number(existing?.openingBalance ?? 0);
    const accrued = Number(existing?.accrued ?? 0);
    const availed = Number(existing?.availed ?? 0);
    const oldAdjusted = Number(existing?.adjusted ?? 0);

    const adjusted = parsed.data.adjusted ?? parsed.data.totalEntitlement! - opening - accrued;
    // Same identity as the credit run (leaveAccrual.ts): lapsed and encashed days are gone too.
    const closing = opening + accrued - availed + adjusted - Number(existing?.lapsed ?? 0) - Number(existing?.encashed ?? 0);

    const saved = await tx.leaveBalance.upsert({
      where: key,
      update: { adjusted, closingBalance: closing },
      create: { employeeId, leaveMasterId, year, adjusted, closingBalance: closing },
    });
    const delta = adjusted - oldAdjusted;
    if (delta !== 0) {
      await tx.leaveTransaction.create({
        data: {
          companyId: scope.companyId,
          employeeId,
          leaveMasterId,
          leaveYear: existing?.leaveYear ?? `CY${year}`,
          txnType: 'HR_ADJUSTMENT',
          txnDate: new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate())),
          days: delta,
          sourceRefType: 'HR_ADJUSTMENT',
          remark: reason,
          createdByUserId: userId,
        },
      });
    }
    return { saved, before: existing };
  });

  await audit({
    companyId: scope.companyId,
    entityType: 'LeaveBalance',
    entityId: result.saved.id,
    entityRef: `${master.code}/${year}`,
    action: 'HR_BALANCE_OVERRIDE',
    actor: { userId, source: 'user', onBehalfOfEmployeeId: employeeId },
    before: result.before ? { adjusted: Number(result.before.adjusted), closingBalance: Number(result.before.closingBalance) } : null,
    after: { adjusted: Number(result.saved.adjusted), closingBalance: Number(result.saved.closingBalance) },
    remark: reason,
  });

  return NextResponse.json({
    leaveMasterId,
    year,
    adjusted: Number(result.saved.adjusted),
    closingBalance: Number(result.saved.closingBalance),
  });
}
