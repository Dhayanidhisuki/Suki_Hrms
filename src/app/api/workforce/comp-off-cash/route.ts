/**
 * Comp-off cash requests (src/lib/compOffCredits.ts).
 *
 * GET  ?scope=mine     — the employee's comp-off days (use-by dates, state,
 *                        cash requests), the policy and a per-day estimate.
 *                        Days past their use-by date lapse first.
 *      ?scope=manager  — requests from the caller's direct reports awaiting them.
 *      ?scope=hr       — requests awaiting HR (workforce.leave.approve).
 *      ?scope=actioned — requests the caller decided.
 * POST                 — the employee asks for cash for one earned day:
 *                        { creditTxnId, reason? }.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { resolveOwnEmployeeId } from '@/lib/reportingManager';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { cashRequestBlock, compOffDayRate, compOffDays, compOffRuleFor, lapseCompOff, PENDING_CASH } from '@/lib/compOffCredits';
import { canEncash, canTakeLeave } from '@/lib/compOffRules';
import type { QuotaUsage } from '@/lib/approvalUsage';

const createSchema = z.object({ creditTxnId: z.coerce.number().int().positive(), reason: z.string().trim().max(500).optional() });

const employeeSelect = { id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true, reportingManagerId: true };

/** Earned · used · pending · left for each request's employee. */
async function withUsage<T extends { employeeId: number }>(rows: T[]) {
  const ids = [...new Set(rows.map((r) => r.employeeId))];
  const [balances, pending, employees] = await Promise.all([
    prisma.compOffBalance.findMany({ where: { employeeId: { in: ids } } }),
    prisma.compOffEncashRequest.groupBy({ by: ['employeeId'], where: { employeeId: { in: ids }, status: { in: PENDING_CASH } }, _sum: { days: true } }),
    prisma.employee.findMany({ where: { id: { in: ids } }, select: employeeSelect }),
  ]);
  return rows.map((r) => {
    const b = balances.find((x) => x.employeeId === r.employeeId);
    const p = Number(pending.find((x) => x.employeeId === r.employeeId)?._sum.days ?? 0);
    const earned = Number(b?.earned ?? 0);
    const used = Number(b?.used ?? 0) + Number(b?.encashed ?? 0) + Number(b?.expired ?? 0);
    const usage: QuotaUsage = { unit: 'days', limit: earned, availed: used, pending: p, left: Number(b?.balance ?? 0) - p, period: 'Comp-off' };
    return { ...r, usage, employee: employees.find((e) => e.id === r.employeeId) ?? null };
  });
}

/** Rough pay for one day, for the employee's estimate: current salary ÷ days this month. */
async function estimatePerDay(employeeId: number, rule: Awaited<ReturnType<typeof compOffRuleFor>>): Promise<number> {
  const rev = await prisma.employeeSalaryRevision.findFirst({
    where: { employeeId, effectiveTo: null },
    select: { grossSalary: true, components: { select: { amount: true, salaryComponent: { select: { code: true } } } } },
  });
  const now = new Date();
  const days = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate();
  const basic = Number(rev?.components.find((c) => c.salaryComponent.code === 'BASIC')?.amount ?? 0);
  return Math.round(compOffDayRate(rule, 'monthly', { gross: Number(rev?.grossSalary ?? 0), basic }, days));
}

export async function GET(request: NextRequest) {
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const which = request.nextUrl.searchParams.get('scope') ?? 'mine';

  if (which === 'mine') {
    const employeeId = await resolveOwnEmployeeId(userId);
    if (!employeeId) return NextResponse.json({ error: 'This login has no linked employee record' }, { status: 403 });
    const rule = await compOffRuleFor(scope.companyId);
    await lapseCompOff(employeeId, rule);
    const [days, balance, perDay] = await Promise.all([
      compOffDays(employeeId, rule),
      prisma.compOffBalance.findUnique({ where: { employeeId } }),
      estimatePerDay(employeeId, rule),
    ]);
    const today = new Date();
    return NextResponse.json({
      policy: {
        active: rule.active,
        useWithinDays: rule.useWithinDays,
        requestCloseDays: rule.requestCloseDays,
        unusedAction: rule.unusedAction,
        canTakeLeave: canTakeLeave(rule),
        canEncash: canEncash(rule),
        rateBasis: rule.rateBasis,
      },
      perDayEstimate: perDay,
      balance: {
        available: Number(balance?.balance ?? 0),
        encashed: Number(balance?.encashed ?? 0),
        lapsed: Number(balance?.expired ?? 0),
      },
      days: days
        .sort((a, b) => b.earnedOn.getTime() - a.earnedOn.getTime())
        .map((d) => ({ ...d, cashBlockedReason: cashRequestBlock(d, rule, today) })),
    });
  }

  if (which === 'manager') {
    const own = await resolveOwnEmployeeId(userId);
    if (!own) return NextResponse.json({ error: 'This login has no linked employee record' }, { status: 403 });
    const rows = await prisma.compOffEncashRequest.findMany({
      where: { companyId: scope.companyId, status: 'pending_manager', employeeId: { in: (await prisma.employee.findMany({ where: { reportingManagerId: own, companyId: scope.companyId }, select: { id: true } })).map((e) => e.id) } },
      orderBy: { createdAt: 'asc' },
    });
    return NextResponse.json({ data: await withUsage(rows) });
  }

  if (which === 'hr') {
    const permErr = await checkSpecificPermission(request, 'workforce.leave.approve');
    if (permErr) return permErr;
    const rows = await prisma.compOffEncashRequest.findMany({ where: { companyId: scope.companyId, status: 'pending_hr' }, orderBy: { createdAt: 'asc' } });
    return NextResponse.json({ data: await withUsage(rows) });
  }

  if (which === 'actioned') {
    const rows = await prisma.compOffEncashRequest.findMany({
      where: { companyId: scope.companyId, OR: [{ managerActionByUserId: userId }, { hrActionByUserId: userId }] },
      orderBy: { updatedAt: 'desc' },
      take: 50,
    });
    return NextResponse.json({ data: await withUsage(rows) });
  }

  return NextResponse.json({ error: 'scope must be one of: mine, manager, hr, actioned' }, { status: 400 });
}

export async function POST(request: NextRequest) {
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const employeeId = await resolveOwnEmployeeId(userId);
  if (!employeeId) return NextResponse.json({ error: 'This login has no linked employee record' }, { status: 403 });

  const parsed = createSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });

  const rule = await compOffRuleFor(scope.companyId);
  if (!rule.active) return NextResponse.json({ error: 'Comp-off is not set up for your company.' }, { status: 400 });
  await lapseCompOff(employeeId, rule);
  const day = (await compOffDays(employeeId, rule)).find((d) => d.creditTxnId === parsed.data.creditTxnId);
  if (!day) return NextResponse.json({ error: 'That comp-off day was not found.' }, { status: 404 });
  const block = cashRequestBlock(day, rule);
  if (block) return NextResponse.json({ error: block }, { status: 400 });
  // Days already reserved by other waiting requests can't be claimed twice.
  const balance = await prisma.compOffBalance.findUnique({ where: { employeeId } });
  const reserved = Number((await prisma.compOffEncashRequest.aggregate({ where: { employeeId, status: { in: PENDING_CASH } }, _sum: { days: true } }))._sum.days ?? 0);
  if (Number(balance?.balance ?? 0) - reserved < day.remaining) {
    return NextResponse.json({ error: 'Your comp-off balance is already taken by leave or other requests.' }, { status: 400 });
  }

  const employee = await prisma.employee.findUnique({ where: { id: employeeId }, select: { reportingManagerId: true } });
  const created = await prisma.compOffEncashRequest.create({
    data: {
      companyId: scope.companyId,
      employeeId,
      creditTxnId: day.creditTxnId,
      workedDate: day.earnedOn,
      useBy: day.useBy ?? day.earnedOn,
      days: day.remaining,
      reason: parsed.data.reason || null,
      // No reporting manager: straight to HR.
      status: employee?.reportingManagerId ? 'pending_manager' : 'pending_hr',
    },
  });
  return NextResponse.json(created, { status: 201 });
}
