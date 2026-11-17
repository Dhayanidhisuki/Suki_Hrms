/**
 * Monthly KPI tracking — BRD §35 periodic progress; KUN scope: "monthly PMS
 * incentive KPIs to be updated by respective HODs".
 *
 * GET /api/performance/kpi-tracking?year=2026&month=11[&cycleId=]
 *   The caller's team (HR: everyone) with agreed goals in the cycle, each KPI
 *   with that month's actual, and the month score (also the suggested PMS
 *   Individual %). Defaults to the Active cycle.
 * PUT /api/performance/kpi-tracking { year, month, entries: [{ goalKpiId, actualValue|null, remarks? }] }
 *   Saves / clears monthly actuals. Only the employee's reporting manager
 *   (either line) or HR may enter them — never the employee for themselves.
 */

import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getCompanyId } from '@/lib/companyScope';
import { canManageGoalsFor, checkPerformanceUserPermission, resolveActor, scopedEmployeeIds } from '@/lib/performance/access';
import { monthScoresForSets, TRACKABLE_STATUSES } from '@/lib/performance/tracking';
import { safeErrorMessage } from '@/lib/safeError';

function parsePeriod(year: unknown, month: unknown): { year: number; month: number } | null {
  const y = Number(year);
  const m = Number(month);
  if (!Number.isInteger(y) || y < 2000 || y > 2100 || !Number.isInteger(m) || m < 1 || m > 12) return null;
  return { year: y, month: m };
}

function inCycle(cycle: { startDate: Date; endDate: Date }, year: number, month: number) {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const last = new Date(Date.UTC(year, month, 0));
  return last >= cycle.startDate && first <= cycle.endDate;
}

export async function GET(request: NextRequest) {
  try {
    const permErr = await checkPerformanceUserPermission(request);
    if (permErr) return permErr;
    const scope = getCompanyId(request);
    if ('error' in scope) return scope.error;
    const actor = await resolveActor(request, scope.companyId);
    if (!actor) return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });

    const sp = request.nextUrl.searchParams;
    const now = new Date();
    const period = parsePeriod(sp.get('year') ?? now.getFullYear(), sp.get('month') ?? now.getMonth() + 1);
    if (!period) return NextResponse.json({ error: 'Invalid year / month' }, { status: 400 });

    const cycleId = sp.get('cycleId') ? Number(sp.get('cycleId')) : null;
    const cycle = await prisma.performanceCycle.findFirst({
      where: { companyId: scope.companyId, ...(cycleId ? { id: cycleId } : { status: 'ACTIVE' }) },
      orderBy: { startDate: 'desc' },
      select: { id: true, code: true, name: true, status: true, startDate: true, endDate: true, achievementCapMinPct: true, achievementCapMaxPct: true },
    });
    if (!cycle) return NextResponse.json({ cycle: null, period, rows: [] });

    const scoped = await scopedEmployeeIds(actor, scope.companyId);
    // Managers enter for their team, not for themselves; HR (scoped = null) sees everyone.
    const employeeIds = scoped ? scoped.filter((eid) => eid !== actor.employeeId) : null;
    const sets = await prisma.employeeGoalSet.findMany({
      where: {
        companyId: scope.companyId,
        cycleId: cycle.id,
        status: { in: TRACKABLE_STATUSES },
        ...(employeeIds ? { employeeId: { in: employeeIds } } : {}),
      },
      select: {
        id: true, employeeId: true, status: true, selfAssessmentSubmittedAt: true,
        kras: {
          orderBy: { id: 'asc' },
          select: {
            id: true, weightage: true, kraCode: true, kraName: true,
            kpis: {
              orderBy: { id: 'asc' },
              select: {
                id: true, unit: true, target: true, measurementType: true, weightage: true,
                kpi: { select: { code: true, name: true, aggregation: true } },
                periodActuals: { where: { year: period.year, month: period.month }, select: { actualValue: true, remarks: true } },
                kpiRevisions: { where: { status: 'pending' }, select: { revisedTarget: true }, take: 1 },
              },
            },
          },
        },
      },
    });

    const [employees, scores] = await Promise.all([
      prisma.employee.findMany({
        where: { id: { in: sets.map((s) => s.employeeId) } },
        select: {
          id: true, employeeCode: true, oldEmployeeCode: true, firstName: true, lastName: true,
          jobInfos: { where: { effectiveTo: null }, take: 1, select: { department: { select: { name: true } }, designation: { select: { name: true } } } },
        },
      }),
      monthScoresForSets(sets.map((s) => s.id), period.year, period.month),
    ]);
    const empById = new Map(employees.map((e) => [e.id, e]));

    const rows = sets.map((s) => {
      const e = empById.get(s.employeeId);
      const sc = scores.get(s.id);
      return {
        goalSetId: s.id,
        employeeId: s.employeeId,
        status: s.status,
        employee: e ? {
          id: e.id, employeeCode: e.employeeCode, oldEmployeeCode: e.oldEmployeeCode, firstName: e.firstName, lastName: e.lastName,
          department: e.jobInfos[0]?.department?.name ?? null, designation: e.jobInfos[0]?.designation?.name ?? null,
        } : null,
        // A target may be revised (HR approves) until the employee submits their self-assessment.
        revisable: (s.status === 'ACCEPTED' || s.status === 'SELF_ASSESSMENT') && !s.selfAssessmentSubmittedAt,
        scorePct: sc?.scorePct ?? null,
        entered: sc?.entered ?? 0,
        total: sc?.total ?? 0,
        kras: s.kras.map((kra) => ({
          id: kra.id,
          code: kra.kraCode,
          name: kra.kraName,
          weightage: Number(kra.weightage),
          kpis: kra.kpis.map((p) => ({
            id: p.id,
            code: p.kpi.code,
            name: p.kpi.name,
            unit: p.unit,
            target: Number(p.target),
            measurementType: p.measurementType,
            aggregation: p.kpi.aggregation,
            weightage: Number(p.weightage),
            actual: p.periodActuals[0] ? Number(p.periodActuals[0].actualValue) : null,
            remarks: p.periodActuals[0]?.remarks ?? null,
            pendingRevisionTarget: p.kpiRevisions[0] ? Number(p.kpiRevisions[0].revisedTarget) : null,
          })),
        })),
      };
    }).sort((a, b) => (a.employee?.employeeCode ?? '').localeCompare(b.employee?.employeeCode ?? ''));

    return NextResponse.json({
      cycle: { id: cycle.id, code: cycle.code, name: cycle.name, status: cycle.status, startDate: cycle.startDate, endDate: cycle.endDate },
      period,
      inCycle: inCycle(cycle, period.year, period.month),
      rows,
    });
  } catch (err) {
    console.error('[kpi-tracking] GET failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Failed to load KPI tracking') }, { status: 500 });
  }
}

export async function PUT(request: NextRequest) {
  try {
    const permErr = await checkPerformanceUserPermission(request);
    if (permErr) return permErr;
    const scope = getCompanyId(request);
    if ('error' in scope) return scope.error;
    const actor = await resolveActor(request, scope.companyId);
    if (!actor) return NextResponse.json({ error: 'Unauthorized — authentication required' }, { status: 401 });

    const body = (await request.json().catch(() => ({}))) as {
      year?: unknown; month?: unknown; entries?: Array<{ goalKpiId?: unknown; actualValue?: unknown; remarks?: unknown }>;
    };
    const period = parsePeriod(body.year, body.month);
    if (!period) return NextResponse.json({ error: 'Invalid year / month' }, { status: 400 });
    const entries = Array.isArray(body.entries) ? body.entries : [];
    if (entries.length === 0) return NextResponse.json({ error: 'Nothing to save' }, { status: 400 });

    const ids = entries.map((e) => Number(e.goalKpiId));
    if (ids.some((n) => !Number.isInteger(n))) return NextResponse.json({ error: 'Invalid KPI id' }, { status: 400 });
    const kpis = await prisma.employeeGoalKpi.findMany({
      where: { id: { in: ids }, goalKra: { goalSet: { companyId: scope.companyId } } },
      select: { id: true, goalKra: { select: { goalSet: { select: { id: true, employeeId: true, status: true, cycle: { select: { startDate: true, endDate: true, status: true } } } } } } },
    });
    if (kpis.length !== new Set(ids).size) return NextResponse.json({ error: 'One or more KPIs were not found' }, { status: 404 });

    // Every goal set touched must be one this caller manages, agreed, not final, and the month inside its cycle.
    const checked = new Set<number>();
    for (const k of kpis) {
      const set = k.goalKra.goalSet;
      if (checked.has(set.id)) continue;
      checked.add(set.id);
      if (set.employeeId === actor.employeeId) {
        return NextResponse.json({ error: 'Monthly actuals are entered by the reporting manager or HR, not for yourself' }, { status: 403 });
      }
      if (!(await canManageGoalsFor(actor, scope.companyId, set.employeeId))) {
        return NextResponse.json({ error: 'Forbidden — not your team member' }, { status: 403 });
      }
      if (!TRACKABLE_STATUSES.includes(set.status)) {
        return NextResponse.json({ error: `Goals are ${set.status.toLowerCase().replace(/_/g, ' ')} — monthly actuals cannot be changed` }, { status: 409 });
      }
      if (set.cycle.status === 'CLOSED') return NextResponse.json({ error: 'The cycle is closed' }, { status: 409 });
      if (!inCycle(set.cycle, period.year, period.month)) {
        return NextResponse.json({ error: 'That month is outside the performance cycle' }, { status: 400 });
      }
    }

    let saved = 0;
    let cleared = 0;
    for (const e of entries) {
      const goalKpiId = Number(e.goalKpiId);
      const remarks = typeof e.remarks === 'string' && e.remarks.trim() ? e.remarks.trim().slice(0, 500) : null;
      if (e.actualValue === null || e.actualValue === '' || e.actualValue === undefined) {
        const r = await prisma.kpiPeriodActual.deleteMany({ where: { goalKpiId, year: period.year, month: period.month } });
        cleared += r.count;
        continue;
      }
      const value = Number(e.actualValue);
      if (!Number.isFinite(value) || value < 0) return NextResponse.json({ error: 'Actual values must be numbers of 0 or more' }, { status: 400 });
      await prisma.kpiPeriodActual.upsert({
        where: { goalKpiId_year_month: { goalKpiId, year: period.year, month: period.month } },
        create: { companyId: scope.companyId, goalKpiId, year: period.year, month: period.month, actualValue: value, remarks, enteredByUserId: actor.userId },
        update: { actualValue: value, remarks, enteredByUserId: actor.userId },
      });
      saved += 1;
    }

    const scores = await monthScoresForSets([...checked], period.year, period.month);
    return NextResponse.json({
      saved,
      cleared,
      scores: [...scores.entries()].map(([goalSetId, s]) => ({ goalSetId, ...s })),
    });
  } catch (err) {
    console.error('[kpi-tracking] PUT failed', err);
    return NextResponse.json({ error: safeErrorMessage(err, 'Failed to save monthly actuals') }, { status: 500 });
  }
}
