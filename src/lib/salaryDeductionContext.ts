/**
 * Everything the Salary Details tab (and the CTC Break-Up document) needs to
 * preview PF / ESI / PT / Deduction-Rate amounts with the same formula
 * payrollCalculation.ts uses — moved unchanged from GET /api/employees/[id]/salary.
 * Returns null when the employee does not exist.
 */

import { prisma } from '@/lib/prisma';
import type { DeductionContext } from '@/components/employees/salary/salaryMath';

export async function buildDeductionContext(employeeId: number): Promise<DeductionContext | null> {
  const employee = await prisma.employee.findFirst({
    where: { id: employeeId },
    select: {
      companyId: true,
      jobInfos: { where: { effectiveTo: null }, take: 1, select: { pfApplicable: true, esiApplicable: true, pfRestrictionAmount: true, bonusApplicable: true, insuranceApplicable: true, insuranceAmount: true, professionalTaxApplicable: true, unitId: true } },
    },
  });
  // deductionContext — everything the Salary Details tab needs to preview
  // PF/ESI/other-deduction amounts using the SAME formula payrollCalculation.ts
  // uses for a real run: PF/ESI Rate's own top-level Employee Rate % applied
  // to a wage base, and active DeductionRate rows (PERCENT of gross, or FLAT)
  // matched to a SalaryComponent by code for display. This is a live preview
  // only — the actual payroll run recomputes for real with LOP/attendance
  // context this page doesn't have.
  let deductionContext = null;
  if (employee) {
    const { companyId } = employee;
    // PfRate/EsiRate are NOT company-scoped in this schema (no companyId
    // column — matches how payrollCalculation.ts already queries them);
    // only DeductionRate is.
    const [pfRate, esiRate, deductionRates, exclusions, bonusRate, ptSlabs, statePtConfigs] = await Promise.all([
      // Same pick as payrollCalculation.ts, so Salary Details and payroll use one PF rate.
      prisma.pfRate.findFirst({ where: { isActive: true, effectiveTo: null }, orderBy: { effectiveFrom: 'desc' } }),
      prisma.esiRate.findFirst({ where: { isActive: true, effectiveTo: null } }),
      // In force today — a rate dated to start later is not deducted yet.
      prisma.deductionRate.findMany({ where: { companyId, isActive: true, isLop: false, effectiveFrom: { lte: new Date() }, OR: [{ effectiveTo: null }, { effectiveTo: { gte: new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`) } }] } }),
      prisma.employeeDeductionExclusion.findMany({ where: { employeeId }, select: { deductionCode: true, excluded: true, overrideAmount: true } }),
      prisma.bonusRate.findFirst({ where: { companyId, isActive: true, effectiveTo: null } }),
      prisma.professionalTaxSlab.findMany({ where: { isActive: true, effectiveTo: null }, select: { code: true, minSalary: true, maxSalary: true, monthlyAmount: true } }),
      prisma.statePtConfig.findMany({ where: { companyId, isActive: true, effectiveTo: null }, select: { state: true, slabCode: true } }),
    ]);
    // State-wise PT — same resolution payrollCalculation.ts does: the
    // employee's work-unit state maps to a slab-code pool via StatePtConfig.
    const unitId = employee.jobInfos[0]?.unitId ?? null;
    const unit = unitId ? await prisma.unit.findUnique({ where: { id: unitId }, select: { state: true } }) : null;
    const stateSlabCode = unit?.state ? (statePtConfigs.find((c) => c.state === unit.state)?.slabCode ?? null) : null;
    const overrideByCode = new Map(exclusions.map((e) => [e.deductionCode, { excluded: e.excluded, overrideAmount: e.overrideAmount != null ? Number(e.overrideAmount) : null }]));
    const drCodes = deductionRates.map((d) => d.code);
    const drComponents = drCodes.length
      ? await prisma.salaryComponent.findMany({ where: { companyId, code: { in: drCodes }, deletedAt: null }, select: { code: true, name: true } })
      : [];
    const drNameByCode = new Map(drComponents.map((c) => [c.code, c.name]));

    // PF wage base = sum of the employee's amounts for whichever Salary
    // Components are attached to this PF Rate (Masters > PF Rates > + Add
    // Salary Component), not a per-component includeInPf flag and not the
    // whole Actual Gross.
    // Each attached component counts at the % (or fixed INR) set on the PF Rate, as in payroll.
    const pfRateComponents = pfRate
      ? (await prisma.pfRateComponent.findMany({ where: { pfRateId: pfRate.id }, select: { salaryComponentId: true, calculationType: true, value: true } })).map((c) => ({
          salaryComponentId: c.salaryComponentId,
          calculationType: c.calculationType,
          value: Number(c.value),
        }))
      : [];
    const pfRateComponentIds = pfRateComponents.map((c) => c.salaryComponentId);

    // Bonus (report) — for each processed payroll month this financial year
    // (Apr–Mar), take that month's real attendance-prorated Basic pay
    // (PayrollLineComponent for code BASIC — already reduced for LOP by
    // payrollCalculation.ts's lopFactor), AVERAGE those monthly figures
    // (not summed — averaging projects correctly to a full year even when
    // fewer than 12 months have been processed yet), × 12, × Bonus Rate's
    // Rate %. Once all 12 months of the year are processed this equals a
    // straight sum × rate — matches the "Earned Basic Salary Summary"
    // report in that case, but also gives a sane mid-year estimate.
    // acYear = the year April fell in for "today" (Jan–Mar counts as the
    // FY that started the previous April).
    const now = new Date();
    const acYear = now.getUTCMonth() + 1 >= 4 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
    const fyMonths: { year: number; month: number }[] = [];
    for (let i = 0, y = acYear, m = 4; i < 12; i++, m++) {
      if (m > 12) { m = 1; y += 1; }
      fyMonths.push({ year: y, month: m });
    }
    const earnedBasicRows = await prisma.payrollLineComponent.findMany({
      where: {
        payrollLine: {
          employeeId,
          payrollRun: { companyId, status: { in: ['CALCULATED', 'APPROVED', 'LOCKED'] }, OR: fyMonths },
        },
        salaryComponent: { code: 'BASIC' },
      },
      select: { amount: true },
    });
    // null = no processed payroll months this FY yet, don't fabricate a figure
    const avgMonthlyEarnedBasic = earnedBasicRows.length
      ? earnedBasicRows.reduce((s, r) => s + Number(r.amount), 0) / earnedBasicRows.length
      : null;

    deductionContext = {
      pfApplicable: employee.jobInfos[0]?.pfApplicable ?? true,
      esiApplicable: employee.jobInfos[0]?.esiApplicable ?? false,
      bonusApplicable: employee.jobInfos[0]?.bonusApplicable ?? false,
      insuranceApplicable: employee.jobInfos[0]?.insuranceApplicable ?? false,
      insuranceAmount: employee.jobInfos[0]?.insuranceAmount != null ? Number(employee.jobInfos[0].insuranceAmount) : null,
      // 0 is treated the same as unset (null) — a zero restriction would
      // otherwise zero out the whole PF wage base instead of meaning "no
      // restriction, use the statutory ceiling" (the help text's promise).
      pfRestrictionAmount:
        employee.jobInfos[0]?.pfRestrictionAmount != null && Number(employee.jobInfos[0].pfRestrictionAmount) > 0
          ? Number(employee.jobInfos[0].pfRestrictionAmount)
          : null,
      pfRateComponentIds,
      pfRateComponents,
      pfRate: pfRate
        ? {
            employeeContributionRate: Number(pfRate.employeeContributionRate),
            // Employer's PF cost — same rate payrollCalculation.ts uses to
            // split EPF + EPS for a real run; here it's kept as one combined
            // rate since the CTC preview only needs the total employer cost.
            employerContributionRate: Number(pfRate.employerContributionRate),
            wageCeilingMonthly: Number(pfRate.wageCeilingMonthly),
          }
        : null,
      esiRate: esiRate
        ? {
            employeeContributionRate: Number(esiRate.employeeContributionRate),
            employerContributionRate: Number(esiRate.employerContributionRate),
            wageCeilingMonthly: Number(esiRate.wageCeilingMonthly),
          }
        : null,
      professionalTaxApplicable: employee.jobInfos[0]?.professionalTaxApplicable ?? false,
      ptSlabs: ptSlabs.map((s) => ({
        code: s.code,
        minSalary: Number(s.minSalary),
        maxSalary: s.maxSalary == null ? null : Number(s.maxSalary),
        monthlyAmount: Number(s.monthlyAmount),
      })),
      stateSlabCode,
      // Bonus (report) = avgMonthlyEarnedBasic × 12 × Rate %. Null
      // avgMonthlyEarnedBasic (no processed payroll months this FY yet)
      // means no figure to show, not a fabricated projection.
      bonusRate: bonusRate ? { ratePercent: Number(bonusRate.ratePercent), calculationWageCeiling: Number(bonusRate.calculationWageCeiling) } : null,
      avgMonthlyEarnedBasic,
      deductionRates: deductionRates.map((d) => {
        const override = overrideByCode.get(d.code);
        return {
          code: d.code,
          name: drNameByCode.get(d.code) ?? d.name,
          deductionType: d.deductionType === 'PERCENT' ? ('PERCENT' as const) : ('FLAT' as const),
          rateValue: Number(d.rateValue),
          // Per-employee override (Salary Details Deductions panel's Remove/
          // Edit/Add back) — still returned even when excluded, not filtered
          // out server-side, so the UI can show it struck through with an
          // "Add back" action rather than silently hiding it.
          excluded: override?.excluded ?? false,
          overrideAmount: override?.excluded ? null : (override?.overrideAmount ?? null),
        };
      }),
    };
  }

  return deductionContext;
}
