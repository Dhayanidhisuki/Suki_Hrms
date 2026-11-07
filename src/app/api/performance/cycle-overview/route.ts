import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { resolveActor, scopedEmployeeIds } from '@/lib/performance/access';
import { canReissueAssignment } from '@/lib/performance/copyTemplate';
import { safeErrorMessage } from '@/lib/safeError';

/** A PENDING_ACCEPTANCE set left untouched this long surfaces as needs-action. */
const STALE_PENDING_DAYS = 7;
const RECENT_CYCLES_LIMIT = 10;

/**
 * Company/manager-scoped rollup for the Cycle Overview landing page: the
 * active cycle's assignment funnel, sets that need attention, and recent
 * cycles with which template(s) they used. No score/rating data — the
 * assessment module doesn't exist yet, so there is nothing to aggregate
 * there.
 */
export async function GET(request: NextRequest) {
  try {
    const scope = getCompanyId(request);
    if ('error' in scope) return scope.error;
    const actor = await resolveActor(request, scope.companyId);
    if (!actor) return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });

    const scopedIds = await scopedEmployeeIds(actor, scope.companyId);
    const employeeFilter: Prisma.EmployeeGoalSetWhereInput = scopedIds ? { employeeId: { in: scopedIds } } : {};

    const activeCycles = await prisma.performanceCycle.findMany({
      where: { companyId: scope.companyId, status: 'ACTIVE' },
      orderBy: { startDate: 'desc' },
    });

    let funnel: Array<{ status: string; _count: { _all: number } }> = [];
    let needsActionRows: Array<{
      id: number;
      employeeId: number;
      cycleId: number;
      templateId: number | null;
      status: string;
      submittedAt: Date | null;
      returnedAt: Date | null;
      /** submittedAt, or updatedAt when a pending set has no submittedAt. */
      pendingSince: Date | null;
      employeeRemark: string | null;
      employee: { id: number; employeeCode: string; oldEmployeeCode: string | null; firstName: string; lastName: string } | null;
      template: { id: number; code: string; name: string } | null;
      reissuable: boolean;
    }> = [];

    if (activeCycles.length === 1) {
      const cycleId = activeCycles[0].id;

      const funnelResult = await prisma.employeeGoalSet.groupBy({
        by: ['status'],
        where: { companyId: scope.companyId, cycleId, ...employeeFilter },
        _count: { _all: true },
        orderBy: { status: 'asc' },
      });
      funnel = funnelResult;

      const staleCutoff = new Date(Date.now() - STALE_PENDING_DAYS * 24 * 60 * 60 * 1000);
      const needsAction = await prisma.employeeGoalSet.findMany({
        where: {
          companyId: scope.companyId,
          cycleId,
          ...employeeFilter,
          OR: [
            { status: 'RETURNED' },
            { status: 'PENDING_ACCEPTANCE', submittedAt: { lt: staleCutoff } },
            // Older/imported sets can be PENDING_ACCEPTANCE with no
            // submittedAt — fall back to updatedAt so they still surface.
            { status: 'PENDING_ACCEPTANCE', submittedAt: null, updatedAt: { lt: staleCutoff } },
          ],
        },
        select: {
          id: true,
          employeeId: true,
          cycleId: true,
          templateId: true,
          status: true,
          submittedAt: true,
          returnedAt: true,
          employeeRemark: true,
          updatedAt: true,
        },
        orderBy: { updatedAt: 'asc' },
      });

      const empIds = [...new Set(needsAction.map((r) => r.employeeId))];
      const employees = empIds.length
        ? await prisma.employee.findMany({
            where: { id: { in: empIds } },
            select: { id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true },
          })
        : [];
      const byEmp = new Map(employees.map((e) => [e.id, e]));

      const tplIds = [...new Set(needsAction.map((r) => r.templateId).filter((id): id is number => id != null))];
      const templates = tplIds.length
        ? await prisma.goalTemplate.findMany({ where: { id: { in: tplIds } }, select: { id: true, code: true, name: true } })
        : [];
      const byTpl = new Map(templates.map((t) => [t.id, t]));

      needsActionRows = needsAction.map(({ updatedAt, ...r }) => ({
        ...r,
        pendingSince: r.submittedAt ?? updatedAt,
        employee: byEmp.get(r.employeeId) ?? null,
        template: r.templateId != null ? (byTpl.get(r.templateId) ?? null) : null,
        reissuable: canReissueAssignment(r.status) && r.templateId != null,
      }));
    }

    const recentCycles = await prisma.performanceCycle.findMany({
      where: { companyId: scope.companyId },
      orderBy: { startDate: 'desc' },
      take: RECENT_CYCLES_LIMIT,
    });
    const cycleIds = recentCycles.map((c) => c.id);
    const provenance = cycleIds.length
      ? await prisma.employeeGoalSet.groupBy({
          by: ['cycleId', 'templateId'],
          where: { companyId: scope.companyId, cycleId: { in: cycleIds }, ...employeeFilter },
          orderBy: { cycleId: 'asc' },
        })
      : [];

    const templateIdsByCycle = new Map<number, number[]>();
    for (const p of provenance) {
      if (p.templateId == null) continue;
      const arr = templateIdsByCycle.get(p.cycleId) ?? [];
      arr.push(p.templateId);
      templateIdsByCycle.set(p.cycleId, arr);
    }
    const allTplIds = [...new Set(provenance.map((p) => p.templateId).filter((id): id is number => id != null))];
    const allTemplates = allTplIds.length
      ? await prisma.goalTemplate.findMany({ where: { id: { in: allTplIds } }, select: { id: true, code: true, name: true } })
      : [];
    const tplById = new Map(allTemplates.map((t) => [t.id, t]));

    const recentCyclesOut = recentCycles.map((c) => ({
      ...c,
      templatesUsed: (templateIdsByCycle.get(c.id) ?? [])
        .map((id) => tplById.get(id))
        .filter((t): t is { id: number; code: string; name: string } => t != null),
    }));

    return NextResponse.json({
      activeCycles,
      funnel,
      needsAction: needsActionRows,
      staleThresholdDays: STALE_PENDING_DAYS,
      recentCycles: recentCyclesOut,
      scope: { isHr: actor.isHr },
    });
  } catch (err) {
    console.error('[cycle-overview] GET failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Failed to load cycle overview') }, { status: 500 });
  }
}
