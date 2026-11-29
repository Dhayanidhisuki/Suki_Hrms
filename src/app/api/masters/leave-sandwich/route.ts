/**
 * GET /api/masters/leave-sandwich — this company's sandwich rule (Masters ›
 *     Leave Policy), or the defaults when none is saved. `exists` says whether
 *     a row is saved; `migrationPending` that the table is not on this
 *     database yet (the defaults are still answered then).
 * PUT /api/masters/leave-sandwich — save this company's rule.
 *
 * The rule itself: src/lib/leave/sandwichRules.ts. Same permission as the
 * leave types (checkMasterPermission → masters.definition view / edit).
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { checkMasterPermission } from '@/lib/rbac-masters';
import { getCompanyId } from '@/lib/companyScope';
import {
  DEFAULT_SANDWICH_RULE,
  HOLIDAY_RULES,
  MIXED_TYPES_RULES,
  toSandwichRule,
  type HolidayRule,
  type MixedTypesRule,
} from '@/lib/leave/sandwichRules';

const MIGRATION = '20261129120000_approver_edits';

/** Prisma P2021: the table isn't in this database yet. */
const isTableMissing = (err: unknown) => (err as { code?: string })?.code === 'P2021';

const ruleSchema = z.object({
  acrossRequests: z.boolean(),
  mixedTypes: z.enum(MIXED_TYPES_RULES as [MixedTypesRule, ...MixedTypesRule[]]),
  holidays: z.enum(HOLIDAY_RULES as [HolidayRule, ...HolidayRule[]]),
});

export async function GET(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  try {
    const row = await prisma.leaveSandwichConfig.findUnique({ where: { companyId: scope.companyId } });
    return NextResponse.json({ ...toSandwichRule(row), exists: row !== null, updatedAt: row?.updatedAt ?? null, migrationPending: false });
  } catch (err) {
    if (!isTableMissing(err)) throw err;
    return NextResponse.json({ ...DEFAULT_SANDWICH_RULE, exists: false, updatedAt: null, migrationPending: true });
  }
}

export async function PUT(request: NextRequest) {
  const permErr = await checkMasterPermission(request);
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;

  const parsed = ruleSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  }
  const updatedByUserId = Number(request.headers.get('x-user-id')) || null;

  try {
    const row = await prisma.leaveSandwichConfig.upsert({
      where: { companyId: scope.companyId },
      create: { companyId: scope.companyId, ...parsed.data, updatedByUserId },
      update: { ...parsed.data, updatedByUserId },
    });
    return NextResponse.json({ ...toSandwichRule(row), exists: true, updatedAt: row.updatedAt, migrationPending: false });
  } catch (err) {
    if (!isTableMissing(err)) throw err;
    return NextResponse.json(
      { error: `The sandwich rule cannot be saved on this database yet — run migration ${MIGRATION}.` },
      { status: 409 }
    );
  }
}
