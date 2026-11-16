/**
 * Headcount Extension (docs/RECRUITMENT_AUTO_OPENINGS_PLAN_2026-11-13.md, Chart 4).
 *
 * GET  /api/recruitment/headcount-extensions?status=pending|all
 *      → requests of this company, with sub-department / department names and
 *        whether the caller can decide each one.
 * POST /api/recruitment/headcount-extensions  { subDepartmentId, extendBy, reason?, jobPostingId? }
 *      → raises a request. With RECRUIT_HEADCOUNT Blocked (or no approvers) it is
 *        applied at once; Connected → it waits for its approvers.
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { resolveOwnEmployeeId } from '@/lib/reportingManager';
import { canAccessHeadcountRequests, headcountApprovalRequired, raiseExtension } from '@/lib/recruitment/headcount';
import { requireRecruitment } from '@/lib/recruitment/access';
import { getVacancy } from '@/lib/recruitment/vacancy';

const raiseSchema = z.object({
  subDepartmentId: z.coerce.number().int().positive(),
  extendBy: z.coerce.number().int().min(1).max(10000),
  reason: z.string().trim().max(500).nullish(),
  jobPostingId: z.coerce.number().int().positive().nullish(),
});

export async function GET(request: NextRequest) {
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  if (!(await canAccessHeadcountRequests(request, scope.companyId))) {
    return NextResponse.json({ error: 'Forbidden — only HR and Headcount Extension approvers can see these requests.' }, { status: 403 });
  }
  const status = new URL(request.url).searchParams.get('status') ?? 'pending';
  const rows = await prisma.headcountExtensionRequest.findMany({
    where: { companyId: scope.companyId, ...(status === 'pending' ? { status: { in: ['pending_manager', 'pending_hr'] } } : {}) },
    orderBy: { createdAt: 'desc' },
    take: 200,
    include: { subDepartment: { select: { name: true, code: true, sanctionedHeadcount: true, department: { select: { name: true } } } } },
  });
  const userIds = [...new Set(rows.flatMap((r) => [r.requestedByUserId, r.decidedByUserId]).filter((x): x is number => x != null))];
  const users = userIds.length
    ? await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } } })
    : [];
  const nameOf = new Map(
    users.map((u) => [u.id, u.employee ? `${u.employee.firstName} ${u.employee.lastName}`.trim() : u.email])
  );
  return NextResponse.json({
    approvalRequired: await headcountApprovalRequired(scope.companyId),
    data: rows.map((r) => ({
      ...r,
      requestedBy: r.requestedByUserId ? nameOf.get(r.requestedByUserId) ?? null : null,
      decidedBy: r.decidedByUserId ? nameOf.get(r.decidedByUserId) ?? null : null,
      history: r.history ? JSON.parse(r.history) : [],
    })),
  });
}

export async function POST(request: NextRequest) {
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const denied = await requireRecruitment(request, 'work', 'Only HR can raise a headcount extension.');
  if (denied) return denied;
  const parsed = raiseSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'Validation failed', details: parsed.error.flatten() }, { status: 400 });
  const userId = Number(request.headers.get('x-user-id')) || null;

  const pending = await prisma.headcountExtensionRequest.findFirst({
    where: { subDepartmentId: parsed.data.subDepartmentId, companyId: scope.companyId, status: { in: ['pending_manager', 'pending_hr'] } },
    select: { id: true, extendBy: true },
  });
  if (pending) {
    return NextResponse.json(
      { error: `A headcount extension of +${pending.extendBy} for this sub-department is already waiting for approval.` },
      { status: 409 }
    );
  }

  try {
    const created = await raiseExtension({
      companyId: scope.companyId,
      subDepartmentId: parsed.data.subDepartmentId,
      extendBy: parsed.data.extendBy,
      reason: parsed.data.reason ?? null,
      jobPostingId: parsed.data.jobPostingId ?? null,
      userId,
      requesterEmployeeId: userId ? await resolveOwnEmployeeId(userId) : null,
    });
    const vacancy = await getVacancy(parsed.data.subDepartmentId, scope.companyId);
    return NextResponse.json({ request: created, vacancy }, { status: 201 });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Could not raise the extension' }, { status: 400 });
  }
}
