/**
 * GET  /api/workforce/ot-conversion-request
 *   — own view (default): { otEligible, days, requests } — the days the caller
 *     could convert right now and their own requests.
 *   — ?scope=all (HR, needs workforce.ot.approve): every request in the company.
 * POST /api/workforce/ot-conversion-request
 *   — employee asks HR to convert a weekly-off / holiday work day between OT
 *     and comp-off. Body: { workedDate: 'YYYY-MM-DD', reason? }. The direction
 *     follows the caller's OT eligibility. Blocked once payroll for that
 *     month is approved. See src/lib/otConversion.ts.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { chainStart } from '@/lib/approvalChainEngine';
import { resolveOwnEmployeeId } from '@/lib/reportingManager';
import { listConvertibleDays, validateNewRequest, parseWorkedDate } from '@/lib/otConversion';

const createSchema = z.object({
  workedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD expected'),
  reason: z.string().max(500).optional(),
});

export async function GET(request: NextRequest) {
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });

  if (request.nextUrl.searchParams.get('scope') === 'all') {
    const permErr = await checkSpecificPermission(request, 'workforce.ot.approve');
    if (permErr) return permErr;
    const scope = getCompanyId(request);
    if ('error' in scope) return scope.error;
    const status = request.nextUrl.searchParams.get('status');
    const rows = await prisma.otConversionRequest.findMany({
      where: { employee: { companyId: scope.companyId }, ...(status ? { status } : {}) },
      include: { employee: { select: { id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true } } },
      orderBy: { createdAt: 'desc' },
      take: 300,
    });
    return NextResponse.json({ data: rows });
  }

  const employeeId = await resolveOwnEmployeeId(userId);
  if (!employeeId) return NextResponse.json({ error: 'This login has no linked employee record' }, { status: 403 });

  const [{ otEligible, days }, requests] = await Promise.all([
    listConvertibleDays(employeeId),
    prisma.otConversionRequest.findMany({ where: { employeeId }, orderBy: { createdAt: 'desc' }, take: 50 }),
  ]);
  return NextResponse.json({ otEligible, days, requests });
}

export async function POST(request: NextRequest) {
  const userId = Number(request.headers.get('x-user-id'));
  if (!userId) return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });
  const employeeId = await resolveOwnEmployeeId(userId);
  if (!employeeId) return NextResponse.json({ error: 'This login has no linked employee record' }, { status: 403 });

  const parsed = createSchema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });

  const workedDate = parseWorkedDate(parsed.data.workedDate);
  const check = await validateNewRequest(employeeId, workedDate);
  if ('error' in check) return NextResponse.json({ error: check.error }, { status: 409 });

  // Masters > Approval Chain: with approvers set for this flow, start at Approver 1.
  const chain = await chainStart(Number(request.headers.get('x-company-id')) || 0, 'OT_CONVERSION', employeeId);
  const created = await prisma.otConversionRequest.create({
    data: { ...(chain ? { approvalStage: chain.stage } : {}), employeeId, workedDate, direction: check.direction, reason: parsed.data.reason ?? null, createdByUserId: userId },
  });
  return NextResponse.json(created, { status: 201 });
}
