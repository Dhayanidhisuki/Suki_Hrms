/**
 * Salary Revision & Arrear Phase 1 — arrear calculation.
 *
 * A revision is retroactive when its effectiveFrom falls in or before a
 * month this company has already run Payroll for (a PayrollRun in
 * CALCULATED/APPROVED/LOCKED/POSTED status). For every such month, "old gross" is
 * read from that month's actual PayrollLine.grossEarnings — the amount
 * really paid — not re-derived from a salary structure, so the arrear
 * reflects reality even if that month's own calculation had ad-hoc
 * adjustments.
 *
 * PF/ESI arrear mirrors src/lib/payrollCalculation.ts's wage-basis
 * convention (full gross, not a Basic-only subset) for consistency, and
 * reuses that month's own PayrollLine.pfApplicable/esiApplicable snapshot
 * as the gate rather than re-deriving eligibility — that's what actually
 * applied to the employee that month. No PT/TDS arrear (not in the BRD's
 * own arrear formula either).
 *
 * NOTE (2026-09-11): payrollCalculation.ts now uses includeInPf/includeInEsi
 * flags for the wage base when any component is flagged. This arrear
 * calculation still uses gross for the wage base because it reads from
 * the historical PayrollLine.grossEarnings (which was computed under
 * whatever rules were active that month). Phase 2 will add component-level
 * arrear PF/ESI when the full LomConfig and component-level revision data
 * are available.
 *
 * If no month qualifies (the revision is fully forward-dated), no
 * SalaryArrear is created at all (BR-07).
 */

import { prisma } from './prisma';

function round(n: number) {
  return Math.round(n);
}

interface RevisionFigures {
  companyId: number;
  employeeId: number;
  effectiveFrom: Date;
  revisedGross: unknown;
}

/**
 * The month-wise arrear of a revision — nothing is saved. Also what an approver
 * is shown before approving. `runStatus` is that month's payroll run status: a
 * CALCULATED run is still open, so recalculating it pays the new salary there.
 */
export async function arrearMonths(request: RevisionFigures) {
  const effYear = request.effectiveFrom.getUTCFullYear();
  const effMonth = request.effectiveFrom.getUTCMonth() + 1;

  const candidateRuns = await prisma.payrollRun.findMany({
    where: {
      companyId: request.companyId,
      status: { in: ['CALCULATED', 'APPROVED', 'LOCKED', 'POSTED'] },
      OR: [{ year: { gt: effYear } }, { year: effYear, month: { gte: effMonth } }],
    },
    orderBy: [{ year: 'asc' }, { month: 'asc' }],
    include: { lines: { where: { employeeId: request.employeeId } } },
  });

  const affected = candidateRuns.filter((run) => run.lines.length > 0);
  if (affected.length === 0) return [];

  const [pfRate, esiRate, currentJobInfo] = await Promise.all([
    prisma.pfRate.findFirst({ where: { effectiveTo: null, isActive: true } }),
    prisma.esiRate.findFirst({ where: { effectiveTo: null, isActive: true } }),
    prisma.jobInfo.findFirst({
      where: { employeeId: request.employeeId, effectiveTo: null },
      select: { pfRestrictionAmount: true },
    }),
  ]);

  const revisedGross = Number(request.revisedGross);

  return affected.map((run) => {
    const line = run.lines[0];
    const oldGross = Number(line.grossEarnings);

    // Prorate revisedGross by the same LOP factor that was applied to oldGross
    // so the arrear only covers days actually worked, not LOP days.
    const payableDays = Number(line.payableDays ?? line.totalWorkingDays);
    const totalDays = Number(line.totalWorkingDays) || 1;
    const lopFactor = Math.min(1, Math.max(0, payableDays / totalDays));
    const proratedRevisedGross = round(revisedGross * lopFactor);
    const grossDifference = round(proratedRevisedGross - oldGross);

    let pfArrear = 0;
    if (line.pfApplicable && pfRate) {
      // Same "Employee PF Cont. Customize" cap payrollCalculation.ts
      // applies — keeps arrear consistent with what regular payroll would
      // have deducted for this employee.
      // 0 is treated the same as unset — see payrollCalculation.ts's PF cap.
      const ceiling = currentJobInfo?.pfRestrictionAmount != null && Number(currentJobInfo.pfRestrictionAmount) > 0
        ? Math.min(Number(pfRate.wageCeilingMonthly), Number(currentJobInfo.pfRestrictionAmount))
        : Number(pfRate.wageCeilingMonthly);
      const rate = Number(pfRate.employeeContributionRate) / 100;
      pfArrear = round((Math.min(proratedRevisedGross, ceiling) - Math.min(oldGross, ceiling)) * rate);
    }

    let esiArrear = 0;
    if (line.esiApplicable && esiRate && proratedRevisedGross <= Number(esiRate.wageCeilingMonthly)) {
      esiArrear = round(grossDifference * (Number(esiRate.employeeContributionRate) / 100));
    }

    const netArrear = round(grossDifference - pfArrear - esiArrear);

    return { year: run.year, month: run.month, oldGross, revisedGross: proratedRevisedGross, grossDifference, pfArrear, esiArrear, netArrear, runStatus: run.status };
  });
}

export function arrearTotals(rows: { grossDifference: number; pfArrear: number; esiArrear: number; netArrear: number }[]) {
  return {
    grossArrearTotal: rows.reduce((s, m) => s + m.grossDifference, 0),
    pfArrearTotal: rows.reduce((s, m) => s + m.pfArrear, 0),
    esiArrearTotal: rows.reduce((s, m) => s + m.esiArrear, 0),
    netArrearTotal: rows.reduce((s, m) => s + m.netArrear, 0),
  };
}

export async function calculateArrear(salaryRevisionRequestId: number) {
  const request = await prisma.salaryRevisionRequest.findUniqueOrThrow({
    where: { id: salaryRevisionRequestId },
  });

  if (request.status !== 'APPROVED' || !request.appliedRevisionId) {
    throw new Error('Arrear can only be calculated for an approved, applied revision.');
  }

  const rows = await arrearMonths(request);

  const existing = await prisma.salaryArrear.findUnique({ where: { salaryRevisionRequestId } });
  if (existing?.status === 'APPLIED') {
    throw new Error('This arrear has already been applied to payroll and cannot be recalculated.');
  }

  if (rows.length === 0) {
    if (existing) {
      await prisma.$transaction([
        prisma.salaryArrearMonth.deleteMany({ where: { salaryArrearId: existing.id } }),
        prisma.salaryArrear.delete({ where: { id: existing.id } }),
      ]);
    }
    return null;
  }

  const monthRows = rows.map(({ year, month, oldGross, revisedGross, grossDifference, pfArrear, esiArrear, netArrear }) => ({ year, month, oldGross, revisedGross, grossDifference, pfArrear, esiArrear, netArrear }));

  const header = {
    employeeId: request.employeeId,
    companyId: request.companyId,
    oldGross: monthRows[0].oldGross,
    revisedGross: Number(request.revisedGross),
    arrearFromYear: monthRows[0].year,
    arrearFromMonth: monthRows[0].month,
    arrearToYear: monthRows[monthRows.length - 1].year,
    arrearToMonth: monthRows[monthRows.length - 1].month,
    ...arrearTotals(monthRows),
    status: 'CALCULATED' as const,
    calculatedAt: new Date(),
  };

  const arrear = await prisma.$transaction(async (tx) => {
    if (existing) {
      await tx.salaryArrearMonth.deleteMany({ where: { salaryArrearId: existing.id } });
      return tx.salaryArrear.update({
        where: { id: existing.id },
        data: { ...header, months: { create: monthRows } },
      });
    }
    return tx.salaryArrear.create({
      data: { salaryRevisionRequestId, ...header, months: { create: monthRows } },
    });
  });

  return arrear;
}
