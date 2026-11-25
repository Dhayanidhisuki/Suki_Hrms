/**
 * GET /api/dashboard/per-day-salary?from=YYYY-MM-DD&to=YYYY-MM-DD[&unitId=&departmentId=&shiftId=&employeeId=]
 *
 * Payroll Overview > Per Day Salary: gross and net salary due per employee per
 * day from attendance (src/lib/payroll/perDaySalary.ts). Read-only. Each date
 * uses its own salary cycle (Masters > Payroll Workflow Config). Days after
 * today are never counted, and today is in progress until it has a punch-out.
 * Someone who has left is included for the dates before they left, and nobody
 * is listed for dates outside their employment. Past DAY_WISE_DAYS days the
 * breakdown is per salary month instead of per day.
 */

import { NextRequest, NextResponse } from 'next/server';
import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/prisma';
import { checkSpecificPermission } from '@/lib/rbac-employee';
import { getCompanyId } from '@/lib/companyScope';
import { employeeOrgWhere, parseOrgFilter } from '@/lib/dashboardOrgFilter';
import { buildHolidayLookup, buildWeeklyOffResolver } from '@/lib/weeklyOff';
import { cycleLabel, cycleOf, cyclesBetween, type SalaryCycle } from '@/lib/salaryCycle';
import { cycleRuleForCompany } from '@/lib/salaryCycleDb';
import { payStage, PAY_STAGE_LABEL } from '@/lib/payroll/payStage';
import { dayRate, grossOf, paidShare, revisionOn, round2, type WageType } from '@/lib/payroll/perDaySalary';

const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 86_400_000;
const MAX_DAYS = 366;
const DAY_WISE_DAYS = 93;

export async function GET(request: NextRequest) {
  const permErr = await checkSpecificPermission(request, 'payroll.processing.view');
  if (permErr) return permErr;
  const scope = getCompanyId(request);
  if ('error' in scope) return scope.error;
  const { companyId } = scope;

  const sp = request.nextUrl.searchParams;
  const fromIso = sp.get('from') ?? '';
  const toIso = sp.get('to') ?? '';
  const from = new Date(`${fromIso}T00:00:00.000Z`);
  const toAsked = new Date(`${toIso}T00:00:00.000Z`);
  if (!ISO_RE.test(fromIso) || !ISO_RE.test(toIso) || Number.isNaN(from.getTime()) || Number.isNaN(toAsked.getTime()) || toAsked < from) {
    return NextResponse.json({ error: 'from and to must be dates, with to on or after from' }, { status: 400 });
  }
  if ((toAsked.getTime() - from.getTime()) / DAY_MS + 1 > MAX_DAYS) {
    return NextResponse.json({ error: `Pick at most ${MAX_DAYS} days` }, { status: 400 });
  }
  const todayIst = new Date(`${new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10)}T00:00:00.000Z`);
  const to = toAsked > todayIst ? todayIst : toAsked;

  const cycleRule = await cycleRuleForCompany(companyId);
  const cycles = to < from ? [] : cyclesBetween(from, to, cycleRule);
  const monthKey = (c: { year: number; month: number }) => `${c.year}-${c.month}`;
  const current = cycleOf(todayIst, cycleRule);
  const previous = cycleOf(new Date(current.start.getTime() - DAY_MS), cycleRule);
  const cycleInfo = (c: SalaryCycle) => ({
    year: c.year,
    month: c.month,
    from: c.start.toISOString().slice(0, 10),
    to: c.end.toISOString().slice(0, 10),
    days: c.days,
    label: cycleLabel(c),
  });

  const monthsWhere = cycles.map((c) => ({ year: c.year, month: c.month }));
  const employeeWhere: Prisma.EmployeeWhereInput = {
    companyId,
    deletedAt: null,
    AND: [
      employeeOrgWhere(parseOrgFilter(sp)),
      {
        OR: [
          { isActive: true },
          { exitInterview: { exitDate: { gte: from } } },
          ...(monthsWhere.length ? [{ payrollLines: { some: { payrollRun: { companyId, OR: monthsWhere } } } }] : []),
        ],
      },
    ],
  };
  const employees = await prisma.employee.findMany({
    where: employeeWhere,
    orderBy: { employeeCode: 'asc' },
    select: {
      id: true,
      employeeCode: true,
      oldEmployeeCode: true,
      firstName: true,
      lastName: true,
      exitInterview: { select: { exitDate: true } },
      salaryRevisions: {
        where: { effectiveFrom: { lt: new Date(toAsked.getTime() + DAY_MS) }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: from } }] },
        select: {
          effectiveFrom: true,
          effectiveTo: true,
          grossSalary: true,
          components: {
            select: {
              amount: true,
              salaryComponent: { select: { id: true, type: true, includeInGross: true, grossTier: true, includeInEsi: true } },
            },
          },
        },
      },
      jobInfos: {
        where: { effectiveTo: null },
        take: 1,
        orderBy: { effectiveFrom: 'desc' },
        select: {
          joinDate: true,
          wageType: true,
          pfApplicable: true,
          pfRestrictionAmount: true,
          esiApplicable: true,
          professionalTaxApplicable: true,
          department: { select: { name: true } },
          subDepartment: { select: { name: true } },
          designation: { select: { name: true } },
          employeeType: { select: { name: true } },
          unit: { select: { name: true, state: true } },
        },
      },
    },
  });
  const ids = employees.map((e) => e.id);

  const firstDue = cycles.length ? new Date(Date.UTC(cycles[0].year, cycles[0].month - 1, 1)) : from;
  const lastDue = cycles.length ? new Date(Date.UTC(cycles[cycles.length - 1].year, cycles[cycles.length - 1].month, 1)) : from;

  const [attendance, holidays, weeklyOff, lines, tdsLines, pfRate, esiRate, ptSlabs, statePt, installments] = await Promise.all([
    prisma.dailyAttendance.findMany({
      where: { employee: employeeWhere, date: { gte: from, lte: to } },
      select: { employeeId: true, date: true, status: true, leaveApplicationId: true },
    }),
    buildHolidayLookup(companyId, from, to),
    buildWeeklyOffResolver(companyId, ids),
    monthsWhere.length
      ? prisma.payrollLine.findMany({
          where: { payrollRun: { companyId, OR: monthsWhere } },
          select: {
            employeeId: true, status: true, payStatus: true, payableDays: true,
            pfEmployee: true, esiEmployee: true, professionalTax: true, tds: true,
            payrollRun: { select: { year: true, month: true } },
          },
        })
      : Promise.resolve([]),
    // The last paid month's TDS, for months with no payroll yet.
    prisma.payrollLine.findMany({
      where: { status: { in: ['OK', 'PROCESSED'] }, payrollRun: { companyId } },
      orderBy: [{ payrollRun: { year: 'asc' } }, { payrollRun: { month: 'asc' } }],
      select: { employeeId: true, tds: true },
    }),
    prisma.pfRate.findFirst({
      where: { effectiveTo: null, isActive: true },
      orderBy: { effectiveFrom: 'desc' },
      include: { components: { select: { salaryComponentId: true, calculationType: true, value: true } } },
    }),
    prisma.esiRate.findFirst({ where: { effectiveTo: null, isActive: true } }),
    prisma.professionalTaxSlab.findMany({ where: { effectiveTo: null, isActive: true } }),
    prisma.statePtConfig.findMany({ where: { companyId, isActive: true, effectiveTo: null } }),
    prisma.loanInstallment.findMany({
      where: {
        dueDate: { gte: firstDue, lt: lastDue },
        status: { in: ['pending', 'deducted'] },
        loan: { employee: { companyId }, OR: [{ status: 'active' }, { installments: { some: { status: 'deducted', dueDate: { gte: firstDue, lt: lastDue } } } }] },
      },
      select: { dueDate: true, totalAmount: true, loan: { select: { employeeId: true } } },
    }),
  ]);

  // Who worked or was on leave in each salary cycle (the whole cycle, not just the dates picked).
  const present = new Set<string>();
  await Promise.all(
    cycles.map(async (c) => {
      const groups = await prisma.dailyAttendance.groupBy({
        by: ['employeeId'],
        where: { employee: employeeWhere, date: { gte: c.start, lt: c.endExclusive }, status: { notIn: ['WeeklyOff', 'Holiday', 'Absent', 'LOP', 'MissingPunch'] } },
      });
      for (const g of groups) present.add(`${g.employeeId}|${monthKey(c)}`);
    })
  );

  const leaveIds = [...new Set(attendance.map((a) => a.leaveApplicationId).filter((id): id is number => id != null))];
  const leaves = leaveIds.length
    ? await prisma.leaveApplication.findMany({ where: { id: { in: leaveIds } }, select: { id: true, leaveMaster: { select: { isPaid: true } } } })
    : [];
  const leavePaid = new Map(leaves.map((l) => [l.id, l.leaveMaster?.isPaid ?? true]));

  const dayOf = new Map(attendance.map((a) => [`${a.employeeId}|${a.date.toISOString().slice(0, 10)}`, a]));
  const lineOf = new Map(lines.map((l) => [`${l.employeeId}|${monthKey(l.payrollRun)}`, l]));
  const lastTds = new Map(tdsLines.map((l) => [l.employeeId, Number(l.tds)]));
  const loanOf = new Map<string, number>();
  for (const i of installments) {
    const key = `${i.loan.employeeId}|${i.dueDate.getUTCFullYear()}-${i.dueDate.getUTCMonth() + 1}`;
    loanOf.set(key, (loanOf.get(key) ?? 0) + Number(i.totalAmount));
  }

  const dates: Date[] = [];
  for (let t = from; t <= to; t = new Date(t.getTime() + DAY_MS)) dates.push(t);

  const dayWise = dates.length <= DAY_WISE_DAYS;

  const rows = employees.map((e) => {
    const job = e.jobInfos[0];
    const wageType: WageType = job?.wageType === 'daily' || job?.wageType === 'hourly' ? job.wageType : 'monthly';
    const joined = job?.joinDate ? new Date(`${new Date(job.joinDate).toISOString().slice(0, 10)}T00:00:00.000Z`) : null;
    const left = e.exitInterview?.exitDate ? new Date(`${new Date(e.exitInterview.exitDate).toISOString().slice(0, 10)}T00:00:00.000Z`) : null;

    const grossCache = new Map<object, number>();
    const grossFor = (rev: (typeof e.salaryRevisions)[number]) => {
      const hit = grossCache.get(rev);
      if (hit !== undefined) return hit;
      const g = grossOf(
        rev.components.map((c) => ({
          amount: Number(c.amount),
          type: c.salaryComponent.type,
          includeInGross: c.salaryComponent.includeInGross !== false,
          grossTier: c.salaryComponent.grossTier,
        }))
      );
      grossCache.set(rev, g);
      return g;
    };

    /** Deductions per fully paid day of a salary month, and whether they are an estimate. */
    const deductionFor = (cycle: SalaryCycle, rev: (typeof e.salaryRevisions)[number]) => {
      const key = `${e.id}|${monthKey(cycle)}`;
      const loan = loanOf.get(key) ?? 0;
      const line = lineOf.get(key);
      if (line && (line.status === 'OK' || line.status === 'PROCESSED') && Number(line.payableDays) > 0) {
        const total = Number(line.pfEmployee) + Number(line.esiEmployee) + Number(line.professionalTax) + Number(line.tds) + loan;
        return { perDay: total / Number(line.payableDays), estimated: false };
      }
      // No payroll for the month yet: a full month at today's rules.
      const gross = grossFor(rev) * (wageType === 'daily' ? cycle.divisor : wageType === 'hourly' ? cycle.divisor * 8 : 1);
      const scale = grossFor(rev) > 0 ? gross / grossFor(rev) : 1;
      let total = loan + (lastTds.get(e.id) ?? 0);
      const slab = job?.pfApplicable ?? true ? pfRate : null;
      if (slab) {
        const parts = new Map(slab.components.map((c) => [c.salaryComponentId, c]));
        const base = parts.size === 0
          ? gross
          : rev.components.reduce((sum, c) => {
              const part = parts.get(c.salaryComponent.id);
              if (!part || c.salaryComponent.type !== 'earning') return sum;
              return sum + (part.calculationType === 'inr' ? Number(part.value) : Number(c.amount) * scale * (Number(part.value) / 100));
            }, 0);
        const caps = [Number(slab.wageCeilingMonthly), Number(job?.pfRestrictionAmount ?? 0)].filter((v) => v > 0);
        total += Math.round(Math.min(base, ...caps) * (Number(slab.employeeContributionRate) / 100));
      }
      if (job?.esiApplicable && esiRate && Number(rev.grossSalary) <= Number(esiRate.wageCeilingMonthly)) {
        const flagged = rev.components.filter((c) => c.salaryComponent.type === 'earning' && c.salaryComponent.includeInEsi);
        const base = flagged.length ? flagged.reduce((sum, c) => sum + Number(c.amount) * scale, 0) : gross;
        total += Math.round(base * (Number(esiRate.employeeContributionRate) / 100));
      }
      if (job?.professionalTaxApplicable) {
        const code = job.unit?.state ? statePt.find((c) => c.state === job.unit?.state)?.slabCode : undefined;
        const pool = code ? ptSlabs.filter((s) => s.code === code) : ptSlabs;
        const pt = pool.find((s) => gross >= Number(s.minSalary) && (s.maxSalary === null || gross <= Number(s.maxSalary)));
        total += pt ? Number(pt.monthlyAmount) : 0;
      }
      return { perDay: total / cycle.divisor, estimated: true };
    };
    const deductionCache = new Map<string, { perDay: number; estimated: boolean }>();

    let gross = 0;
    let net = 0;
    let paidDays = 0;
    let noRecord = 0;
    let inProgress = 0;
    let workDates = 0;
    let estimated = false;
    let rate = 0;
    /** Per date, or per salary month (its first date in the range) for a long range. */
    const days: { date: string; status: string | null; share: number; gross: number; net: number; inProgress?: boolean }[] = [];
    for (const date of dates) {
      if (joined && date < joined) continue;
      if (left && date > left) continue;
      workDates += 1;
      const iso = date.toISOString().slice(0, 10);
      const rec = dayOf.get(`${e.id}|${iso}`);
      const { share, kind } = paidShare(
        {
          status: rec?.status ?? null,
          leavePaid: rec?.leaveApplicationId != null ? leavePaid.get(rec.leaveApplicationId) ?? null : null,
          weeklyOff: weeklyOff.isWeeklyOff(e.id, date),
          holiday: holidays.has(iso),
          today: date.getTime() === todayIst.getTime(),
          hasAttendance: present.has(`${e.id}|${monthKey(cycleOf(date, cycleRule))}`),
        },
        wageType
      );
      if (kind === 'none') noRecord += 1;
      if (kind === 'progress') inProgress += 1;
      const dateCycle = cycleOf(date, cycleRule);
      const rev = revisionOn(e.salaryRevisions, date);
      let dayGross = 0;
      let dayNet = 0;
      if (rev) {
        const cycle = dateCycle;
        rate = dayRate(grossFor(rev), wageType, cycle.divisor);
        if (share > 0) {
          const cacheKey = `${monthKey(cycle)}|${rev.effectiveFrom.getTime()}`;
          let d = deductionCache.get(cacheKey);
          if (!d) {
            d = deductionFor(cycle, rev);
            deductionCache.set(cacheKey, d);
          }
          dayGross = rate * share;
          dayNet = Math.max(0, dayGross - d.perDay * share);
          if (d.estimated) estimated = true;
        }
      }
      gross += dayGross;
      net += dayNet;
      paidDays += share;
      if (dayWise) {
        days.push({
          date: iso,
          status: rec?.status ?? (kind === 'off' ? (holidays.has(iso) ? 'Holiday' : 'WeeklyOff') : null),
          share,
          gross: round2(dayGross),
          net: round2(dayNet),
          ...(kind === 'progress' ? { inProgress: true } : {}),
        });
      } else {
        const bucket = `${dateCycle.year}-${String(dateCycle.month).padStart(2, '0')}`;
        const last = days[days.length - 1];
        if (last?.date === bucket) {
          last.share += share;
          last.gross += dayGross;
          last.net += dayNet;
        } else days.push({ date: bucket, status: null, share, gross: dayGross, net: dayNet });
      }
    }
    if (!dayWise) for (const d of days) Object.assign(d, { gross: round2(d.gross), net: round2(d.net) });

    // One status per salary month in the range; several months show each.
    const statuses = cycles.map((c) => {
      const line = lineOf.get(`${e.id}|${monthKey(c)}`);
      return line ? PAY_STAGE_LABEL[payStage(line)] : 'Not processed';
    });

    return {
      employeeId: e.id,
      employeeCode: e.employeeCode,
      oldEmployeeCode: e.oldEmployeeCode,
      name: `${e.firstName} ${e.lastName}`.trim(),
      department: job?.department?.name ?? null,
      subDepartment: job?.subDepartment?.name ?? null,
      designation: job?.designation?.name ?? null,
      unit: job?.unit?.name ?? null,
      employeeType: job?.employeeType?.name ?? null,
      wageType,
      employed: workDates > 0,
      // "zero": a salary is saved but comes to nothing (or was not in force on these dates).
      salary: rate > 0 ? ('set' as const) : e.salaryRevisions.length > 0 ? ('zero' as const) : ('none' as const),
      perDay: round2(rate),
      paidDays,
      noRecord,
      inProgress,
      gross: round2(gross),
      net: round2(net),
      estimated,
      status: [...new Set(statuses)].join(', ') || 'Not processed',
      days,
    };
  });

  return NextResponse.json({
    from: fromIso,
    to: to.toISOString().slice(0, 10),
    cycles: cycles.map(cycleInfo),
    current: cycleInfo(current),
    previous: cycleInfo(previous),
    dayWise,
    data: dates.length ? rows.filter((r) => r.employed) : rows,
  });
}
