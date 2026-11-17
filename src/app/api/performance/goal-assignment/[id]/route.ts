import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { canManageGoalsFor, isGoalOwner, resolveActor } from '@/lib/performance/access';
import { safeErrorMessage } from '@/lib/safeError';
import { trackedActualsForSet } from '@/lib/performance/tracking';

type Ctx = { params: Promise<{ id: string }> };

const FULL_INCLUDE = {
  cycle: true,
  ratingScale: true,
  kras: {
    include: {
      kra: { select: { id: true, code: true, name: true, category: true } },
      kpis: {
        include: { kpi: { select: { id: true, code: true, name: true, aggregation: true } } },
        orderBy: { id: 'asc' as const },
      },
    },
    orderBy: { id: 'asc' as const },
  },
  competencies: { orderBy: { id: 'asc' as const } },
};

export async function GET(request: NextRequest, { params }: Ctx) {
  try {
    const scope = getCompanyId(request);
    if ('error' in scope) return scope.error;
    const actor = await resolveActor(request, scope.companyId);
    if (!actor) return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });

    const set = await prisma.employeeGoalSet.findFirst({
      where: { id: Number((await params).id), companyId: scope.companyId },
      include: FULL_INCLUDE,
    });
    if (!set) return NextResponse.json({ error: 'Goal set not found' }, { status: 404 });

    const mayView =
      isGoalOwner(actor, set.employeeId) || (await canManageGoalsFor(actor, scope.companyId, set.employeeId));
    if (!mayView) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

    const [employee, template] = await Promise.all([
      prisma.employee.findUnique({
        where: { id: set.employeeId },
        select: { id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true },
      }),
      set.templateId
        ? prisma.goalTemplate.findUnique({ where: { id: set.templateId }, select: { id: true, code: true, name: true } })
        : Promise.resolve(null),
    ]);

    // Monthly actuals entered so far (KPI Tracking), rolled up per KPI — the
    // assessment screens pre-fill these when no actual has been typed yet.
    const tracked = await trackedActualsForSet(set.id);
    const kras = set.kras.map((kra) => ({
      ...kra,
      kpis: kra.kpis.map((p) => ({
        ...p,
        trackedActual: tracked.get(p.id)?.value ?? null,
        trackedMonths: tracked.get(p.id)?.months ?? 0,
      })),
    }));

    return NextResponse.json({ ...set, kras, employee, template });
  } catch (err) {
    console.error('[goal-assignment/:id] GET failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Failed to load assignment') }, { status: 500 });
  }
}
