/**
 * Payroll Processing — calculation engine.
 *
 * Reads: the employee's current EmployeeSalaryRevision (effectiveTo: null)
 * + its EmployeeSalaryComponent rows (NOT EmployeeCtc — zero consumers,
 * explicitly forbids invented formulas; NOT the legacy SalaryStructure),
 * that period's MonthlyAttendanceSummary, JobInfo's eligibility flags, and
 * the current (effectiveTo: null) PfRate/EsiRate/ProfessionalTaxSlab/
 * TDSSlab.
 *
 * Dynamic config wiring (2026-09-11):
 * - PF wage base: the active PF rate's own component list (Masters > PF Rates),
 *   each employee component's amount x the listed percentage (or the fixed INR
 *   value). A rate with no components falls back to full gross.
 *   Falls back to full gross when no component is flagged (preserves the
 *   Phase 1 behavior for catalogs that haven't been configured yet).
 * - ESI wage base: same convention using includeInEsi.
 * - OT threshold: OTPlan.applicableAfterMinutes is the minimum daily OT
 *   minutes that must be worked before any OT is payable. Once reached,
 *   the full raw OT minutes are paid, capped by OTPlan.maxOtHoursPerDay.
 *   OTPlan.payComponentId, when set, replaces the default "OT Pay" catalog
 *   component on the payslip.
 * - Canteen / benefit rates: BenefitRateByEmployeeType rows for the
 *   employee's current EmployeeType are auto-applied as system-generated
 *   (isAdhoc: false) PayrollLineComponent rows, prorated for deductions by
 *   the same lopFactor used for recurring components. This replaces the
 *   separate apply-benefit-rates endpoint as the default path; that
 *   endpoint remains for manual re-application.
 * - DeductionRate: active PERCENT/FLAT rates are auto-applied as
 *   system-generated deduction components. Rates flagged isLop are not used:
 *   salary is already cut for LOP days.
 * - LOM: the month's APPROVED LOM minutes are converted to a currency
 *   deduction by the LomConfig master (basis, multiplier, denominator);
 *   default (gross / totalWorkingDays / 8 / 60) × minutes.
 *
 * Documented simplifications still pending (Phase 2+):
 * - LOP proration is applied uniformly to every recurring earning/deduction
 *   component (lopFactor = payableDays / totalWorkingDays), not per-component
 *   rules.
 * - TDS is a flat single-slab lookup against TDSSlab (min/maxSalary vs.
 *   monthly gross), not full annual computation with regime/exemptions/
 *   rebate/surcharge/cess.
 * - Recalculating a DRAFT/CALCULATED run replaces only the system-generated
 *   (isAdhoc: false) component rows — ad-hoc entries a user added survive a
 *   recalculation.
 */

import { prisma } from './prisma';
import { shiftLengthMinutes } from './attendanceCalc';
import { loadLateAfterGrace } from './lateGrace';
import { lomDaysByCounts } from './lomByCounts';
import { salaryCycle } from './salaryCycle';
import { cycleRuleForCompany } from './salaryCycleDb';
import { calculateAnnualTds } from './tdsCalculation';
import { computeEmployeeOtForMonth } from './payroll/otCalculation';
import { priceLapsedLeavePay } from './lapsedLeavePay';
import { priceRequestedLeaveEncash } from './leaveEncashRequests';
import { componentMonthAmount } from './payroll/componentAmount';
import { pfSplit } from './payroll/pfSplit';
import { priceCompOffEncash } from './compOffCredits';
import { isSalaryAdvance } from './loanLimit';

function round(n: number) {
  return Math.round(n);
}

/** Two decimals — what "No Rounding" keeps. */
function paise(n: number) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/** Apply configurable rounding mode to a salary amount. */
function applyRounding(amount: number, mode: string): number {
  switch (mode) {
    case 'NONE': return paise(amount);
    case 'NEAREST_1': return Math.round(amount);
    case 'NEAREST_5': return Math.round(amount / 5) * 5;
    case 'NEAREST_10': return Math.round(amount / 10) * 10;
    case 'NEAREST_100': return Math.round(amount / 100) * 100;
    default: return Math.round(amount);
  }
}

/**
 * The month's late minutes after shift grace and approved permission. Falls back
 * to the summary's raw total when the month has no day-wise late punches (a
 * month uploaded as totals).
 */
async function lateAfterGraceInCycle(companyId: number, employeeId: number, start: Date, endExclusive: Date, summaryLate: number): Promise<number> {
  if (summaryLate <= 0) return 0;
  const rows = await prisma.dailyAttendance.findMany({
    where: { employeeId, date: { gte: start, lt: endExclusive }, lateMinutes: { gt: 0 } },
    select: { employeeId: true, date: true, shiftMasterId: true, lateMinutes: true },
  });
  if (rows.length === 0) return summaryLate;
  const lateShown = await loadLateAfterGrace(companyId, rows);
  return rows.reduce((sum, r) => sum + lateShown(r), 0);
}

/**
 * opts.onlyEmployeeIds: recalculate just these employees (e.g. a held
 * employee whose attendance was verified after the run was approved). The
 * run keeps its status when it is already past CALCULATED.
 *
 * Never touched by a recalculation (2026-11-18):
 *   - a line already PROCESSED into a batch (sent to Reports / paid);
 *   - an HR hold (holdByUserId set) stays HOLD with HR's reason — the
 *     figures are refreshed, the decision is not.
 */
export async function calculatePayrollRun(payrollRunId: number, opts: { onlyEmployeeIds?: number[] } = {}) {
  const run = await prisma.payrollRun.findUniqueOrThrow({ where: { id: payrollRunId } });
  const { companyId, year, month } = run;
  // The days this run pays — Masters > Payroll Workflow Config (salaryCycle.ts).
  const cycle = salaryCycle(year, month, await cycleRuleForCompany(companyId));
  const totalWorkingDays = cycle.divisor;
  const now = new Date();

  const [employees, pfRate, esiRate, ptSlabs, tdsSlabs, otPlans, benefitRates, deductionRates, lomConfig, roundingConfig, validationConfig, otIncentiveSlabs, attendanceBonusConfig, lwfRates, healthInsuranceConfig, incentivePolicies, allowanceConfigs, statePtConfigs, licDeductionConfig, tdsRegimeConfig] = await Promise.all([
    prisma.employee.findMany({
      where: { companyId, deletedAt: null, isActive: true, ...(opts.onlyEmployeeIds ? { id: { in: opts.onlyEmployeeIds } } : {}) },
      select: {
        id: true,
        // Enrolments decide who gets an "all employee types" benefit component.
        employeeBenefits: { where: { isActive: true }, select: { benefitRateId: true } },
        salaryRevisions: {
          where: { effectiveTo: null },
          take: 1,
          select: {
            id: true,
            grossSalary: true,
            components: {
              select: {
                amount: true,
                salaryComponent: {
                  select: { id: true, type: true, code: true, includeInPf: true, includeInEsi: true, includeInGross: true, grossTier: true, cutForLop: true, isInsurance: true },
                },
              },
            },
          },
        },
        jobInfos: {
          where: { effectiveTo: null },
          take: 1,
          select: {
            pfApplicable: true,
            esiApplicable: true,
            insuranceApplicable: true,
            insuranceAmount: true,
            professionalTaxApplicable: true,
            lossOfMinutesDeductionApplicable: true,
            overtimeAllowed: true,
            overtimeFactor: true,
            overtimeRatePerHour: true,
            pfRestrictionAmount: true,
            employeeTypeId: true,
            unitId: true,
            wageType: true,
          },
        },
      },
    }),
    prisma.pfRate.findFirst({
      where: { effectiveTo: null, isActive: true },
      orderBy: { effectiveFrom: 'desc' },
      include: { components: { select: { salaryComponentId: true, calculationType: true, value: true } } },
    }),
    prisma.esiRate.findFirst({ where: { effectiveTo: null, isActive: true } }),
    prisma.professionalTaxSlab.findMany({ where: { effectiveTo: null, isActive: true } }),
    prisma.tDSSlab.findMany({ where: { effectiveTo: null, isActive: true } }),
    prisma.oTPlan.findMany({ where: { isActive: true, deletedAt: null } }),
    prisma.benefitRateByEmployeeType.findMany({
      where: { companyId, isActive: true },
      include: { salaryComponent: { select: { id: true, type: true, code: true } } },
    }),
    // Only rates in force during the payroll month: started on/before the
    // month's last day and not ended before its first day. Loading every
    // open rate ignored effectiveFrom, so a rate starting 6 Nov was deducted
    // when October was (re)calculated after it was created.
    prisma.deductionRate.findMany({
      where: {
        companyId,
        isActive: true,
        // Salary is already cut for LOP days (lopFactor): a rate flagged LOP would
        // charge them twice, so it is not used (decided 2026-11-25).
        isLop: false,
        effectiveFrom: { lt: new Date(Date.UTC(year, month, 1)) },
        OR: [{ effectiveTo: null }, { effectiveTo: { gte: new Date(Date.UTC(year, month - 1, 1)) } }],
      },
    }),
    prisma.lomConfig.findUnique({ where: { companyId } }),
    prisma.roundingConfig.findUnique({ where: { companyId } }),
    prisma.payrollValidationConfig.findUnique({ where: { companyId } }),
    prisma.oTIncentiveSlab.findMany({ where: { companyId, isActive: true, effectiveTo: null } }),
    prisma.attendanceBonusConfig.findUnique({ where: { companyId } }),
    prisma.lwfRate.findMany({ where: { companyId, isActive: true, effectiveTo: null } }),
    prisma.healthInsuranceConfig.findUnique({ where: { companyId } }),
    // Phase 15 — incentive policies and allowance configs.
    prisma.incentivePolicy.findMany({ where: { companyId, isActive: true } }),
    prisma.allowanceConfig.findMany({ where: { companyId, isActive: true } }),
    // Phase 17 — state PT configs and LIC deduction config.
    prisma.statePtConfig.findMany({ where: { companyId, isActive: true, effectiveTo: null } }),
    prisma.licDeductionConfig.findUnique({ where: { companyId } }),
    prisma.tdsRegimeConfig.findUnique({ where: { companyId } }),
  ]);

  // Index benefit rates by employeeTypeId for O(1) lookup per employee.
  // Rates with no employee type are open to everyone and apply only to the
  // employees enrolled in them (EmployeeBenefit).
  const benefitRatesByType = new Map<number, typeof benefitRates>();
  const benefitRatesForAllTypes: typeof benefitRates = [];
  for (const r of benefitRates) {
    if (r.employeeTypeId === null) {
      benefitRatesForAllTypes.push(r);
      continue;
    }
    const list = benefitRatesByType.get(r.employeeTypeId) ?? [];
    list.push(r);
    benefitRatesByType.set(r.employeeTypeId, list);
  }

  // ── TDS: determine financial year and fetch past APPROVED/LOCKED lines ──
  // The annual TDS engine needs YTD gross and already-deducted TDS from
  // prior months in the same financial year. We fetch all APPROVED/LOCKED
  // payroll lines for this company and filter by FY in code (since the run's
  // year/month are separate fields, not a date range we can query directly).
  const fyStartMonth = tdsRegimeConfig?.financialYearStart ?? 4;
  const financialYear = month >= fyStartMonth ? year : year - 1;
  const fyStartYear = financialYear;
  const fyEndYear = financialYear + 1;
  const fyStart = new Date(Date.UTC(fyStartYear, fyStartMonth - 1, 1));
  const fyEnd = new Date(Date.UTC(fyEndYear, fyStartMonth - 1, 1));

  const pastLines = tdsRegimeConfig
    ? await prisma.payrollLine.findMany({
        where: {
          // Not this run: a partial recalculation of an approved run must not count this month twice.
          payrollRunId: { not: payrollRunId },
          payrollRun: {
            companyId,
            status: { in: ['APPROVED', 'LOCKED'] },
          },
        },
        include: { payrollRun: { select: { year: true, month: true, status: true } } },
      })
    : [];

  // Build per-employee YTD gross, YTD TDS, and months processed from past lines.
  const ytdGrossByEmp = new Map<number, number>();
  const ytdTdsByEmp = new Map<number, number>();
  const ytdMonthsByEmp = new Map<number, number>();
  for (const pl of pastLines) {
    const runDate = new Date(Date.UTC(pl.payrollRun.year, pl.payrollRun.month - 1, 1));
    if (runDate >= fyStart && runDate < fyEnd) {
      ytdGrossByEmp.set(pl.employeeId, (ytdGrossByEmp.get(pl.employeeId) ?? 0) + Number(pl.grossEarnings));
      ytdTdsByEmp.set(pl.employeeId, (ytdTdsByEmp.get(pl.employeeId) ?? 0) + Number(pl.tds));
      ytdMonthsByEmp.set(pl.employeeId, (ytdMonthsByEmp.get(pl.employeeId) ?? 0) + 1);
    }
  }

  // Well-known catalog components used for itemized PF/ESI payslip lines —
  // isSystemDefined, so every company's catalog is guaranteed to have them
  // (seeded by bootstrap-admin via src/lib/defaultSalaryComponents.ts).
  const [pfComponent, esiComponent, otComponent, lomComponent, otIncentiveComponent, loanComponent, advanceComponent] = await Promise.all([
    prisma.salaryComponent.findUnique({ where: { companyId_code: { companyId, code: 'PF' } } }),
    prisma.salaryComponent.findUnique({ where: { companyId_code: { companyId, code: 'ESI' } } }),
    prisma.salaryComponent.findUnique({ where: { companyId_code: { companyId, code: 'OT_PAY' } } }),
    prisma.salaryComponent.findUnique({ where: { companyId_code: { companyId, code: 'LOM' } } }),
    prisma.salaryComponent.findUnique({ where: { companyId_code: { companyId, code: 'OT_INCENTIVE' } } }),
    prisma.salaryComponent.findUnique({ where: { companyId_code: { companyId, code: 'LOAN' } } }),
    prisma.salaryComponent.findUnique({ where: { companyId_code: { companyId, code: 'SALARY_ADVANCE' } } }),
  ]);

  // Resolve the OT component: prefer the OTPlan's configured payComponent,
  // fall back to the catalog OT_PAY component, fall back to null (OT amount
  // is still added to grossEarnings/otAmount, just not itemized on the
  // payslip as its own line).
  const resolvedOtComponent = otPlans.find((p) => p.payComponentId)?.payComponentId
    ? await prisma.salaryComponent.findUnique({ where: { id: otPlans.find((p) => p.payComponentId)!.payComponentId! } })
    : otComponent;

  // Masters > Salary Rounding. Net Salary Only: components to the rupee (paise
  // with "No Rounding"), the net by the chosen mode. All Components: each earning
  // of the gross by the chosen mode as well. Statutory deductions always to the rupee.
  const roundingMode = roundingConfig?.roundingMode ?? 'NEAREST_1';
  const roundPay = roundingMode === 'NONE' ? paise : round;
  const roundAll = roundingConfig?.applyTo === 'ALL_COMPONENTS';
  const roundEarning = roundAll ? (n: number) => applyRounding(n, roundingMode) : roundPay;

  // Deduction Rates find their payslip line by code (Masters > Salary Components).
  const deductionComponentByCode = new Map(
    (
      await prisma.salaryComponent.findMany({
        where: { companyId, type: 'deduction', code: { in: deductionRates.map((d) => d.code) } },
        select: { id: true, code: true, isInsurance: true },
      })
    ).map((c) => [c.code.toUpperCase(), c] as const),
  );
  // The company's insurance deduction (Masters > Salary Components, "Insurance
  // deduction"). An employee's Job Info slab is deducted under it.
  const insuranceComponent = await prisma.salaryComponent.findFirst({
    where: { companyId, type: 'deduction', isInsurance: true, isActive: true, deletedAt: null },
    select: { id: true, cutForLop: true },
    orderBy: { id: 'asc' },
  });

  let calculated = 0;
  let onHold = 0;

  // Per-employee deduction exclusions / overrides (Employee → Salary,
  // Deductions panel: Remove / Edit amount). Keyed by deduction code — the
  // DeductionRate codes, plus LIC and LWF. Before this, payroll never read
  // them, so an employee excluded from e.g. Advance Recovery was still charged.
  const exclusionRows = await prisma.employeeDeductionExclusion.findMany({
    where: { employeeId: { in: employees.map((e) => e.id) } },
    select: { employeeId: true, deductionCode: true, excluded: true, overrideAmount: true },
  });
  const exclusionsByEmp = new Map<number, Map<string, { excluded: boolean; overrideAmount: number | null }>>();
  for (const x of exclusionRows) {
    const m = exclusionsByEmp.get(x.employeeId) ?? new Map();
    m.set(x.deductionCode.toUpperCase(), { excluded: x.excluded, overrideAmount: x.overrideAmount != null ? Number(x.overrideAmount) : null });
    exclusionsByEmp.set(x.employeeId, m);
  }

  // Lines already in this run: a processed line is left alone, an HR hold is kept.
  const existingLines = await prisma.payrollLine.findMany({
    where: { payrollRunId },
    select: { employeeId: true, status: true, holdByUserId: true, holdReason: true },
  });
  const existingByEmp = new Map(existingLines.map((l) => [l.employeeId, l]));

  for (const emp of employees) {
    const prevLine = existingByEmp.get(emp.id);
    if (prevLine?.status === 'PROCESSED') continue;
    const hrHold = prevLine?.status === 'HOLD' && prevLine.holdByUserId != null;
    const revision = emp.salaryRevisions[0];
    const jobInfo = emp.jobInfos[0];
    // Insurance Applicable (Job Info): the component marked "Insurance
    // deduction" in Masters is deducted only when this is ticked — like PF
    // Applicable, wherever the component reaches the employee from.
    const insuranceApplicable = jobInfo?.insuranceApplicable ?? false;
    // Ticked with a slab (e.g. 1000 / 600): that slab is THE insurance
    // deduction, added once below — any insurance row in the salary, CTC or a
    // Deduction Rate is then ignored so it is never taken twice. Ticked with
    // no slab: the salary's own insurance row is used as before.
    const insuranceSlab = insuranceApplicable && insuranceComponent && jobInfo?.insuranceAmount != null ? Number(jobInfo.insuranceAmount) : 0;
    const skipInsuranceRow = (isInsurance: boolean | null | undefined) => Boolean(isInsurance) && (!insuranceApplicable || insuranceSlab > 0);
    if (!revision) continue; // no salary structure at all — nothing to run payroll on
    const empExclusions = exclusionsByEmp.get(emp.id);
    /** Applies this employee's exclusion / override for `code` to a computed deduction. */
    const applyExclusion = (code: string, computed: number): number => {
      const x = empExclusions?.get(code.toUpperCase());
      if (!x) return computed;
      if (x.excluded) return 0;
      return x.overrideAmount != null ? roundPay(x.overrideAmount) : computed;
    };

    const line = await prisma.payrollLine.upsert({
      where: { payrollRunId_employeeId: { payrollRunId, employeeId: emp.id } },
      // pfApplicable follows the current Job Info on EVERY calculation (same
      // convention as esiApplicable below). It used to be copied only when the
      // line was first created, so ticking PF off in Job Info afterwards never
      // reached a month already calculated (Suki Nov 2026, E125: PF unticked,
      // still deducted). Nothing in the app sets a per-line PF override, so
      // there is no manual choice to preserve.
      update: { pfApplicable: jobInfo?.pfApplicable ?? true },
      create: { payrollRunId, employeeId: emp.id, pfApplicable: jobInfo?.pfApplicable ?? true },
    });

    const summary = await prisma.monthlyAttendanceSummary.findUnique({
      where: { employeeId_year_month: { employeeId: emp.id, year, month } },
    });

    // A salary saved with a gross but no earning components would calculate
    // to ₹0 (pay is built from components, not grossSalary) — hold it with a
    // reason instead of silently paying nothing.
    const noEarningComponents = !revision.components.some((c) => c.salaryComponent.type === 'earning');

    if (noEarningComponents || !summary || summary.status === 'OPEN' || !summary.verifiedAt) {
      await prisma.payrollLine.update({
        where: { id: line.id },
        data: {
          totalWorkingDays,
          payableDays: 0,
          lopDays: 0,
          grossEarnings: 0,
          fixedGross: 0,
          additionalGross: 0,
          performanceIncentive: 0,
          otAmount: 0,
          otIncentiveAmount: 0,
          otherEarningsTotal: 0,
          pfEmployee: 0,
          esiEmployee: 0,
          professionalTax: 0,
          tds: 0,
          otherDeductionsTotal: 0,
          netSalary: 0,
          status: 'HOLD',
          holdReason: noEarningComponents
            ? `Salary has no component breakdown (gross ₹${Number(revision.grossSalary).toLocaleString('en-IN')}) — re-save the salary in Salary Details`
            : !summary
            ? 'No attendance record for this period'
            : summary.status === 'OPEN'
              ? 'Attendance not finalized for this period'
              : 'Attendance not verified for this period',
        },
      });
      await prisma.payrollLineComponent.deleteMany({ where: { payrollLineId: line.id, isAdhoc: false } });
      onHold++;
      continue;
    }

    const payableDays = Number(summary.payableDays ?? (summary.totalWorkingDays - Number(summary.lopDays)));
    const totalDays = summary.totalWorkingDays > 0 ? summary.totalWorkingDays : totalWorkingDays;
    const lopFactor = totalDays > 0 ? Math.min(1, Math.max(0, payableDays / totalDays)) : 0;

    let grossEarnings = 0;
    // Unprorated bases for pricing lapsed-leave pay (a day's worth is not cut by this month's LOP).
    let fullGross = 0;
    let fullBasic = 0;
    let fullDa = 0;
    let fixedGross = 0;
    let additionalGross = 0;
    let ctcOnlyEarnings = 0;
    let recurringDeductions = 0;
    /** Sum of the rounded gross components, and where they sit in newComponentRows. */
    let roundedGross = 0;
    const grossRows: number[] = [];
    const newComponentRows: { salaryComponentId: number; amount: number }[] = [];

    // Phase 17 — wageType handling. For hourly/daily employees, the
    // salary components are per-period rates (hourly/daily), so multiply
    // by payable days (daily) or payable days × 8 (hourly) instead of
    // prorating by lopFactor.
    const wageType = jobInfo?.wageType ?? 'monthly';
    const isHourly = wageType === 'hourly';
    const isDaily = wageType === 'daily';

    for (const c of revision.components) {
      // NON_PAYROLL components (e.g. a CTC-quoted Performance Incentive
      // figure) must never touch payroll in any way — not Gross, not a
      // deduction, not a PF/ESI/PT/TDS base. Skip before any accumulation.
      if (c.salaryComponent.grossTier === 'NON_PAYROLL') continue;
      if (skipInsuranceRow(c.salaryComponent.isInsurance)) continue;
      const proratedAmount = componentMonthAmount(Number(c.amount), {
        wageType: isHourly ? 'hourly' : isDaily ? 'daily' : 'monthly',
        payableDays,
        lopFactor,
        cutForLop: c.salaryComponent.cutForLop !== false,
      });
      if (c.salaryComponent.type === 'earning') {
        // CTC-only components (includeInGross = false, e.g. performance
        // incentive paid from PMS) are NOT part of Gross and never a base
        // for PF/ESI/PT/TDS. They are NOT itemized as regular payslip rows
        // — the Performance Incentive is paid separately via the PMS auto-
        // earning mechanism below (only when PMS is approved/finalized).
        // Other CTC-only components are simply not paid until a payment
        // mechanism is built for them.
        if (c.salaryComponent.includeInGross === false) {
          ctcOnlyEarnings += proratedAmount;
        } else {
          grossEarnings += proratedAmount;
          fullGross += Number(c.amount);
          if (c.salaryComponent.code === 'BASIC') fullBasic += Number(c.amount);
          if (c.salaryComponent.code === 'DA') fullDa += Number(c.amount);
          if (c.salaryComponent.grossTier === 'FIXED') {
            fixedGross += roundAll ? roundEarning(proratedAmount) : proratedAmount;
          } else {
            additionalGross += roundAll ? roundEarning(proratedAmount) : proratedAmount;
          }
          const shown = roundEarning(proratedAmount);
          roundedGross += shown;
          grossRows.push(newComponentRows.length);
          newComponentRows.push({ salaryComponentId: c.salaryComponent.id, amount: shown });
        }
      } else if (c.salaryComponent.type === 'deduction') {
        recurringDeductions += proratedAmount;
        newComponentRows.push({ salaryComponentId: c.salaryComponent.id, amount: roundPay(proratedAmount) });
      }
      // employer_contribution components are employer cost, not part of
      // employee earnings/deductions — skipped in Phase 1.
    }
    grossEarnings = roundAll ? paise(roundedGross) : roundPay(grossEarnings);
    fixedGross = roundPay(fixedGross);
    additionalGross = roundPay(additionalGross);
    ctcOnlyEarnings = roundPay(ctcOnlyEarnings);
    recurringDeductions = roundPay(recurringDeductions);
    // Rounding each component can leave the rows ₹1 off the gross they make up:
    // the largest one takes the difference, so the payslip adds up.
    const roundingGap = paise(grossEarnings - roundedGross);
    if (roundingGap !== 0 && grossRows.length > 0) {
      const largest = grossRows.reduce((m, i) => (newComponentRows[i].amount > newComponentRows[m].amount ? i : m));
      newComponentRows[largest].amount = paise(newComponentRows[largest].amount + roundingGap);
    }

    // OT — status filter, threshold/rounding/daily cap, day-type factors,
    // weekly + monthly caps and the OTIncentiveSlab match all live in one
    // shared module (src/lib/payroll/otCalculation.ts) so the OT reports
    // call the same code rather than re-deriving it and drifting.
    const otResult = await computeEmployeeOtForMonth({
      employeeId: emp.id,
      year,
      month,
      jobInfo,
      revision,
      lopFactor,
      totalWorkingDays,
      otPlans,
      otIncentiveSlabs,
    });
    const otAmount = otResult.otAmount;
    // Flat monthly bonus from an OTIncentiveSlab.flatBonusAmount match —
    // a separate earning, never folded into otAmount (that stays pure OT pay).
    const otIncentiveAmount = otResult.otIncentiveAmount;

    const pfApplicable = line.pfApplicable; // per-line override, default true, editable before approval
    let pfEmployee = 0;
    let pfEmployer = 0;
    let epsEmployer = 0;
    if (pfApplicable && pfRate) {
      // "Employee PF Cont. Customize" (legacy screen) — a per-employee cap
      // below the statutory wage ceiling, e.g. PF restricted to 15000 even
      // though actual gross is higher. Read from JobInfo.pfRestrictionAmount
      // when the admin has set one; otherwise only the statutory ceiling applies.
      // 0 is treated the same as unset — a zero restriction would otherwise
      // cap PF wage at 0 instead of meaning "no restriction" (see the field's
      // help text).
      // A wage ceiling of 0 (or blank) on the PF rate means "no ceiling" —
      // the same convention as the restriction above — so PF is then
      // calculated on the full component sum instead of being capped to 0.
      const rateCeiling = Number(pfRate.wageCeilingMonthly);
      const employeeRestriction = jobInfo?.pfRestrictionAmount != null ? Number(jobInfo.pfRestrictionAmount) : 0;
      const caps = [rateCeiling, employeeRestriction].filter((v) => v > 0);
      const pfWageCap = caps.length > 0 ? Math.min(...caps) : Number.POSITIVE_INFINITY;
      // PF wage base: the components listed on the active PF rate
      // (Masters > PF Rates), each employee component's amount x the
      // percentage given there (or the fixed INR value), LOP-prorated like
      // every other amount. A rate with no components listed falls back to
      // full gross. The sum is then capped by pfWageCap above.
      const pfRateComponents = pfRate.components ?? [];
      let pfWageBase: number;
      if (pfRateComponents.length === 0) {
        pfWageBase = grossEarnings;
      } else {
        const rateByComponent = new Map(pfRateComponents.map((rc) => [rc.salaryComponentId, rc]));
        pfWageBase = 0;
        for (const c of revision.components) {
          const rc = rateByComponent.get(c.salaryComponent.id);
          if (!rc || c.salaryComponent.type !== 'earning') continue;
          const contribution = rc.calculationType === 'inr'
            ? Number(rc.value)
            : Number(c.amount) * (Number(rc.value) / 100);
          pfWageBase += contribution * lopFactor;
        }
      }
      const pfWage = Math.min(pfWageBase, pfWageCap);
      // Employer 12% split into EPS (8.33% of at most ₹15,000) + EPF (the rest) — pfSplit.ts.
      ({ pfEmployee, pfEmployer, epsEmployer } = pfSplit(pfWage, pfRate, round));
    }

    const esiApplicable = jobInfo?.esiApplicable ?? false;
    let esiEligible = false;
    if (esiApplicable && esiRate) {
      const esiWageCeiling = Number(esiRate.wageCeilingMonthly);
      if (Number(revision.grossSalary) <= esiWageCeiling) {
        // Condition 1: their structured (un-prorated) monthly salary is
        // already at/under the ceiling — the common case.
        esiEligible = true;
      } else if (grossEarnings <= esiWageCeiling) {
        // Condition 2: structured salary is above the ceiling, but this
        // month's actual LOP-adjusted gross alone still falls at/under it
        // (e.g. a heavy-LOP month) — still ESI-eligible for this month.
        esiEligible = true;
      }
    }
    // ESI wage base: sum only components flagged includeInEsi = true. Falls
    // back to full gross when no component is flagged, preserving the
    // Phase 1 behavior for catalogs that haven't been configured yet.
    const esiFlagged = revision.components.filter(
      (c) => c.salaryComponent.type === 'earning' && c.salaryComponent.includeInEsi
    );
    const esiWageBase = esiFlagged.length > 0
      ? esiFlagged.reduce((sum, c) => sum + Number(c.amount) * lopFactor, 0)
      : grossEarnings;
    // Either way the deduction itself is computed on the actual gross
    // earned this month, never the structured salary.
    const esiEmployee = esiEligible && esiRate ? round(esiWageBase * (Number(esiRate.employeeContributionRate) / 100)) : 0;
    const esiEmployer = esiEligible && esiRate ? round(esiWageBase * (Number(esiRate.employerContributionRate) / 100)) : 0;

    const ptApplicable = jobInfo?.professionalTaxApplicable ?? false;
    let professionalTax = 0;
    if (ptApplicable) {
      // Phase 17 — state-wise PT: if StatePtConfig maps the employee's
      // work state to a specific slab code, use that slab; otherwise fall
      // back to the global ptSlabs lookup.
      let stateSlabCode: string | null = null;
      if (jobInfo?.unitId && statePtConfigs.length > 0) {
        const unit = await prisma.unit.findUnique({
          where: { id: jobInfo.unitId },
          select: { state: true },
        });
        if (unit?.state) {
          const stateConfig = statePtConfigs.find((c) => c.state === unit.state);
          if (stateConfig) stateSlabCode = stateConfig.slabCode;
        }
      }
      const slabPool = stateSlabCode
        ? ptSlabs.filter((s) => s.code === stateSlabCode)
        : ptSlabs;
      const slab = slabPool.find(
        (s) => grossEarnings >= Number(s.minSalary) && (s.maxSalary === null || grossEarnings <= Number(s.maxSalary))
      );
      professionalTax = slab ? Number(slab.monthlyAmount) : 0;
    }

    // Phase 17 — LIC deduction from LicDeductionConfig.
    let licDeduction = 0;
    if (licDeductionConfig?.isActive) {
      if (licDeductionConfig.deductionType === 'PERCENT') {
        licDeduction = round(grossEarnings * (Number(licDeductionConfig.amount) / 100));
      } else {
        licDeduction = round(Number(licDeductionConfig.amount));
      }
      if (Number(licDeductionConfig.minAmount) > 0) {
        licDeduction = Math.max(licDeduction, Number(licDeductionConfig.minAmount));
      }
      if (licDeductionConfig.maxAmount !== null) {
        licDeduction = Math.min(licDeduction, Number(licDeductionConfig.maxAmount));
      }
      licDeduction = applyExclusion('LIC', licDeduction);
    }

    // ── TDS ──────────────────────────────────────────────────────────────
    // When TdsRegimeConfig exists, use the annual TDS engine (regime-aware,
    // with declarations, rebate 87A, surcharge, cess). The engine computes
    // the projected annual tax and spreads the remaining TDS evenly over the
    // remaining months in the FY (including this one).
    // Fall back to the flat slab lookup when no config exists (backward
    // compatibility for companies that haven't configured TDS yet).
    let tds = 0;
    if (tdsRegimeConfig) {
      const pastGross = ytdGrossByEmp.get(emp.id) ?? 0;
      const pastTds = ytdTdsByEmp.get(emp.id) ?? 0;
      const pastMonths = ytdMonthsByEmp.get(emp.id) ?? 0;
      // Projected annual gross = past months + this month's gross.
      const projectedGrossYTD = pastGross + grossEarnings;
      // Remaining months includes this month (we're computing TDS for it now).
      const remainingMonths = Math.max(1, 12 - pastMonths);
      try {
        const tdsResult = await calculateAnnualTds(
          emp.id,
          financialYear,
          projectedGrossYTD,
          pastTds,
          remainingMonths
        );
        tds = round(tdsResult.remainingTDS);
      } catch {
        // If the annual engine fails (e.g. missing employee), fall back to 0.
        tds = 0;
      }
    } else {
      const tdsSlab = tdsSlabs.find(
        (s) => grossEarnings >= Number(s.minSalary) && (s.maxSalary === null || grossEarnings <= Number(s.maxSalary))
      );
      tds = tdsSlab ? round(grossEarnings * (Number(tdsSlab.ratePercent) / 100)) : 0;
    }

    // ── Auto-applied components (system-generated, isAdhoc: false) ───────
    // These are recalculated each run alongside the recurring salary
    // components. Ad-hoc entries (user-added) survive recalculation.
    const autoComponentRows: { salaryComponentId: number; amount: number }[] = [];

    // LWF (Labour Welfare Fund) — applied when the employee's work state
    // matches a configured LwfRate row. Frequency determines whether to
    // deduct this month (MONTHLY = always; HALF_YEARLY/YEARLY = only on
    // deductionMonth). Phase 2C uses a placeholder state resolution —
    // reads from JobInfo's Site state when available; defaults to the
    // first LWF row when no state can be resolved.
    let lwfAmount = 0;
    if (lwfRates.length > 0) {
      // TODO: resolve employee work state from JobInfo → Site.state.
      // For now, apply the first active LWF rate (single-state companies).
      const lwfRate = lwfRates[0];
      const appliesThisMonth = lwfRate.frequency === 'MONTHLY'
        ? true
        : lwfRate.deductionMonth === month;
      if (appliesThisMonth) {
        const empRate = lwfRate.rateType === 'PERCENT'
          ? round(grossEarnings * (Number(lwfRate.employeeRate) / 100))
          : round(Number(lwfRate.employeeRate));
        lwfAmount = applyExclusion('LWF', empRate);
        if (lwfAmount > 0) {
          const lwfComp = await prisma.salaryComponent.findUnique({
            where: { companyId_code: { companyId, code: 'LWF' } },
          });
          if (lwfComp) {
            autoComponentRows.push({ salaryComponentId: lwfComp.id, amount: lwfAmount });
          }
        }
      }
    }

    // Health insurance — employee contribution as % of gross or flat premium.
    let healthInsuranceAmount = 0;
    if (healthInsuranceConfig?.isActive) {
      const empRate = round(grossEarnings * (Number(healthInsuranceConfig.employeeContributionRate) / 100));
      const flatPremium = round(Number(healthInsuranceConfig.monthlyPremium));
      healthInsuranceAmount = Math.max(empRate, flatPremium);
      if (healthInsuranceAmount > 0) {
        const hiComp = await prisma.salaryComponent.findUnique({
          where: { companyId_code: { companyId, code: 'HEALTH_INS' } },
        });
        if (hiComp) {
          autoComponentRows.push({ salaryComponentId: hiComp.id, amount: healthInsuranceAmount });
        }
      }
    }

    // Canteen / benefit rates by employee type — auto-applied. Deduction
    // rates (e.g. Canteen) are prorated by lopFactor; earning rates (e.g.
    // Petrol) are applied in full (BRD gave no proration rule for those).
    const employeeTypeId = jobInfo?.employeeTypeId;
    const enrolledRateIds = new Set(emp.employeeBenefits.map((b) => b.benefitRateId));
    const applicableBenefitRates = [
      ...(employeeTypeId ? benefitRatesByType.get(employeeTypeId) ?? [] : []),
      ...benefitRatesForAllTypes.filter((r) => enrolledRateIds.has(r.id)),
    ];
    for (const rate of applicableBenefitRates) {
      if (!rate.salaryComponent || !rate.salaryComponentId) continue;
      const isDeduction = rate.salaryComponent.type === 'deduction';
      const factor = isDeduction ? lopFactor : 1;
      const amount = round(Number(rate.amount) * factor);
      if (amount !== 0) {
        autoComponentRows.push({ salaryComponentId: rate.salaryComponentId, amount });
      }
    }

    // DeductionRate — active PERCENT (of gross) / FLAT rates.
    let deductionRatesTotal = 0;
    for (const dr of deductionRates) {
      const drComponent = deductionComponentByCode.get(dr.code.toUpperCase());
      if (skipInsuranceRow(drComponent?.isInsurance)) continue;
      const amount = applyExclusion(
        dr.code,
        roundPay(dr.deductionType === 'PERCENT' ? grossEarnings * (Number(dr.rateValue) / 100) : Number(dr.rateValue)),
      );
      deductionRatesTotal += amount;
      // Only a deduction component may carry it: a code that matches an earning
      // would print money taken FROM salary as a +₹ earning. With no component
      // it still deducts, under "Other Auto Deductions".
      if (amount !== 0 && drComponent) autoComponentRows.push({ salaryComponentId: drComponent.id, amount });
    }

    // PAYROLL_HIDDEN CTC components (e.g. "Medical") — attached per-employee
    // via the CTC tab's "+ Add Component" picker (the same table NON_PAYROLL
    // components use), but unlike NON_PAYROLL these DO move Net Pay: a real,
    // flat (not LOP-prorated) monthly earning or deduction that's
    // deliberately kept off the Salary Details tab. Read here — not from
    // revision.components — since that picker never lets them be attached
    // to a Salary Revision. Neither side touches Gross/PF/ESI/PT/TDS bases,
    // same treatment as the other auto-applied earnings/deductions below.
    let payrollHiddenCtcDeductionAmount = 0;
    let payrollHiddenCtcEarningAmount = 0;
    const currentEmployeeCtc = await prisma.employeeCtc.findFirst({
      where: { employeeId: emp.id, effectiveTo: null },
      select: {
        components: {
          include: { salaryComponent: { select: { id: true, type: true, grossTier: true, isInsurance: true } } },
        },
      },
    });
    for (const c of currentEmployeeCtc?.components ?? []) {
      if (c.salaryComponent.grossTier !== 'PAYROLL_HIDDEN') continue;
      if (skipInsuranceRow(c.salaryComponent.isInsurance)) continue;
      if (c.salaryComponent.type !== 'deduction' && c.salaryComponent.type !== 'earning') continue;
      const amount = round(Number(c.amount));
      if (amount === 0) continue;
      autoComponentRows.push({ salaryComponentId: c.salaryComponent.id, amount });
      if (c.salaryComponent.type === 'deduction') payrollHiddenCtcDeductionAmount += amount;
      else payrollHiddenCtcEarningAmount += amount;
    }

    // Insurance slab from Job Info — a flat monthly amount unless the
    // component is set to "Cut for LOP days".
    let insuranceSlabAmount = 0;
    if (insuranceSlab > 0 && insuranceComponent) {
      insuranceSlabAmount = round(insuranceSlab * (insuranceComponent.cutForLop ? lopFactor : 1));
      if (insuranceSlabAmount !== 0) autoComponentRows.push({ salaryComponentId: insuranceComponent.id, amount: insuranceSlabAmount });
    }

    // LOM (Loss of Minutes) — only APPROVED LOM minutes are deducted (rule
    // agreed 2026-11-25), whether approved day by day or as the month's total
    // (Approvals > LOM > Monthly Total). Waiting and rejected days cost nothing.
    // Grace, stay-back credit and the daily cap were applied at approval time.
    const lomMonthStart = cycle.start;
    const lomMonthEnd = cycle.endExclusive;
    const approvedLomRows = await prisma.dailyAttendance.findMany({
      where: {
        employeeId: emp.id,
        date: { gte: lomMonthStart, lt: lomMonthEnd },
        lomApprovalStatus: 'approved',
        lomApprovedMinutes: { gt: 0 },
      },
      select: { lomApprovedMinutes: true, shiftMaster: { select: { startTime: true, endTime: true, breakMinutes: true } } },
    });
    // Each day's minutes as a share of that day's work time: a fixed 8 hours, or
    // the day's own shift less its break (8 hours when the day has no shift).
    // Masters > LOM Configuration switched off = no LOM deduction.
    // "Number of times late / early" (Masters > LOM Configuration): the approved
    // days are counted instead, and the company's rule gives the days to cut.
    const lomShare =
      lomConfig?.isActive === false
        ? 0
        : lomConfig?.deductionMode === 'COUNTS'
        ? await lomDaysByCounts(emp.id, cycle, lomConfig)
        : approvedLomRows.reduce((sum, r) => {
            const shiftMinutes =
              lomConfig?.shiftDurationSource === 'SHIFT_MASTER' && r.shiftMaster
                ? shiftLengthMinutes({ startTime: r.shiftMaster.startTime, endTime: r.shiftMaster.endTime, graceMinutes: 0 }) - r.shiftMaster.breakMinutes
                : 0;
            return sum + (r.lomApprovedMinutes ?? 0) / (shiftMinutes > 0 ? shiftMinutes : 480);
          }, 0);
    let lomAmount = 0;
    // Loss of Minutes is deducted only for employees whose profile has "LOM deduction applicable" on.
    if (jobInfo?.lossOfMinutesDeductionApplicable && lomShare > 0 && grossEarnings > 0 && totalDays > 0) {
      const basis = lomConfig?.calculationBasis === 'BASIC'
        ? revision.components.filter((c) => c.salaryComponent.code === 'BASIC' && c.salaryComponent.type === 'earning')
            .reduce((sum, c) => sum + Number(c.amount) * lopFactor, 0)
        : grossEarnings;
      const denom = lomConfig?.payrollDaysDenominator === 'FIXED_26' ? 26 : totalDays;
      const multiplier = lomConfig ? Number(lomConfig.multiplier) : 1;
      lomAmount = roundPay((basis / denom) * lomShare * multiplier);
      if (lomComponent && lomAmount > 0) {
        autoComponentRows.push({ salaryComponentId: lomComponent.id, amount: lomAmount });
      }
    }

    // OT as its own payslip line (when a component is configured).
    if (resolvedOtComponent && otAmount > 0) {
      autoComponentRows.push({ salaryComponentId: resolvedOtComponent.id, amount: otAmount });
    }
    // Flat OT incentive bonus (OTIncentiveSlab.flatBonusAmount match) as its
    // own payslip line, separate from OT pay itself.
    if (otIncentiveComponent && otIncentiveAmount > 0) {
      autoComponentRows.push({ salaryComponentId: otIncentiveComponent.id, amount: otIncentiveAmount });
    }

    // ── Workforce > Benefits > Double Machine Incentive ──────────────
    // The monthly figures HR keys on /payroll/processing/double-machine.
    // Only `complete` rows are paid — draft/process are not finished, and
    // `hold` is the one explicit "do not pay" the module offers. Same gate
    // the OT & Other Incentive register applies (otIncentiveRegister.ts).
    //
    // This module replaced the per-day DoubleMachineEntry path, which had
    // an approve endpoint and a payroll consumer but no way to create a row,
    // so DM_INCENTIVE was always zero. Where this module carries a figure it
    // wins outright over the computed AttendanceBonusConfig / IncentivePolicy
    // values below: two producers for one payslip line is precisely the
    // ambiguity being removed everywhere else in this codebase.
    const dmModuleRow = await prisma.doubleMachineIncentive.findFirst({
      where: { companyId, employeeId: emp.id, year, month, status: 'complete' },
    });
    const dmModuleAmount = (field: 'doubleMachine' | 'attendanceBonus' | 'shiftIncentive' | 'otWeeklyInc' | 'employeeR') =>
      dmModuleRow ? round(Number(dmModuleRow[field])) : 0;

    /** Credit an auto earning and itemise it when its component master exists. */
    const creditAutoEarning = async (code: string, amount: number, createAsName?: string) => {
      if (amount <= 0) return;
      autoEarningsTotal += amount;
      let comp = await prisma.salaryComponent.findUnique({
        where: { companyId_code: { companyId, code } },
      });
      // Payouts that must show on the payslip get their component made on first use.
      if (!comp && createAsName) {
        comp = await prisma.salaryComponent.create({
          data: { companyId, code, name: createAsName, type: 'earning', isSystemDefined: true, includeInGross: false, grossTier: 'ADDITIONAL', cutForLop: false },
        });
      }
      if (comp) autoComponentRows.push({ salaryComponentId: comp.id, amount });
    };

    // Attendance bonus — auto-applied when configured and employee qualifies.
    // Qualification: zero LOP (if required), zero late (if required), zero
    // early-out (if required), and payable days >= min % of total days.
    // Skipped entirely when the Benefits module supplies the figure.
    let attendanceBonus = dmModuleAmount('attendanceBonus');
    if (attendanceBonus > 0) {
      const bonusComp = await prisma.salaryComponent.findUnique({
        where: { companyId_code: { companyId, code: 'ATT_BONUS' } },
      });
      if (bonusComp) autoComponentRows.push({ salaryComponentId: bonusComp.id, amount: attendanceBonus });
    } else
    if (attendanceBonusConfig?.isActive && Number(attendanceBonusConfig.bonusAmount) > 0) {
      const lopDays = Number(summary.lopDays);
      // Late counts after the shift grace and approved permission, as on the attendance screens.
      const lateMin = attendanceBonusConfig.requiresZeroLate
        ? await lateAfterGraceInCycle(companyId, emp.id, cycle.start, cycle.endExclusive, Number(summary.lateMinutesTotal ?? 0))
        : 0;
      const earlyMin = Number(summary.earlyOutMinutesTotal ?? 0);
      const clDays = Number(summary.clDays ?? 0);
      const payablePercent = totalDays > 0 ? (Number(payableDays) / totalDays) * 100 : 0;
      const qualifies =
        (!attendanceBonusConfig.requiresZeroLop || lopDays === 0) &&
        (!attendanceBonusConfig.requiresZeroLate || lateMin === 0) &&
        (!attendanceBonusConfig.requiresZeroEarlyOut || earlyMin === 0) &&
        (!attendanceBonusConfig.requiresZeroCl || clDays === 0) &&
        (payablePercent >= Number(attendanceBonusConfig.minPayableDaysPercent));
      if (qualifies) {
        attendanceBonus = Number(attendanceBonusConfig.bonusAmount);
        if (attendanceBonusConfig.prorateByPayableDays && totalDays > 0) {
          attendanceBonus = attendanceBonus * (Number(payableDays) / totalDays);
        }
        attendanceBonus = roundPay(attendanceBonus);
        // Look up or create an ATT_BONUS component for the payslip line.
        const bonusComp = await prisma.salaryComponent.findUnique({
          where: { companyId_code: { companyId, code: 'ATT_BONUS' } },
        });
        if (bonusComp && attendanceBonus > 0) {
          autoComponentRows.push({ salaryComponentId: bonusComp.id, amount: attendanceBonus });
        }
      }
    }

    // Sum auto-applied earnings/deductions for net salary calculation.
    // Classify each auto row by its source to determine earning vs deduction.
    let autoEarningsTotal = 0;
    let autoDeductionsTotal = 0;
    for (const rate of applicableBenefitRates) {
      if (!rate.salaryComponent) continue;
      const isDeduction = rate.salaryComponent.type === 'deduction';
      const factor = isDeduction ? lopFactor : 1;
      const amount = round(Number(rate.amount) * factor);
      if (isDeduction) autoDeductionsTotal += amount;
      else autoEarningsTotal += amount;
    }
    autoDeductionsTotal += deductionRatesTotal;
    autoDeductionsTotal += lomAmount;
    autoDeductionsTotal += lwfAmount;
    autoDeductionsTotal += healthInsuranceAmount;
    autoDeductionsTotal += licDeduction;
    autoDeductionsTotal += payrollHiddenCtcDeductionAmount;
    autoDeductionsTotal += insuranceSlabAmount;
    autoEarningsTotal += payrollHiddenCtcEarningAmount;

    // Loan EMI deduction — for each active loan of this employee, deduct the
    // next pending installment. The deduction is split into principal and
    // interest; only the total is added to autoDeductionsTotal. The loan's
    // running totals and installment status are updated by deductNextInstallment.
    // On the payslip a salary advance shows as "Salary Advance" and any other
    // loan as "Loan" (one row each, summed across that employee's loans).
    let loanDeductionTotal = 0;
    let loanItemised = 0;
    let advanceItemised = 0;
    // Installments this same run already took on an earlier calculation. The
    // loan has moved past them (marked deducted, maybe closed), so the pending
    // lookup below no longer sees them — without this a recalculation silently
    // dropped the deduction while the loan still counted it as recovered
    // (Suki, Madubalan E022, Nov 2026: ₹7,500 advance closed, not deducted).
    const alreadyTaken = await prisma.loanInstallment.findMany({
      where: { payrollRunId, status: 'deducted', loan: { employeeId: emp.id } },
      select: { totalAmount: true, loan: { select: { loanType: { select: { name: true } } } } },
    });
    for (const inst of alreadyTaken) {
      const amount = Number(inst.totalAmount);
      loanDeductionTotal += amount;
      if (isSalaryAdvance(inst.loan.loanType)) advanceItemised += amount;
      else loanItemised += amount;
    }
    const activeLoans = await prisma.loan.findMany({
      where: { employeeId: emp.id, status: 'active' },
      include: {
        loanType: { select: { name: true } },
        installments: {
          where: { status: 'pending' },
          orderBy: { installmentNumber: 'asc' },
          take: 1,
        },
      },
    });
    for (const loan of activeLoans) {
      // Check if this installment is due this month.
      const installment = loan.installments[0];
      if (!installment) continue;
      const dueDate = new Date(installment.dueDate);
      if (dueDate.getUTCFullYear() !== year || dueDate.getUTCMonth() + 1 !== month) continue;

      const { deductNextInstallment } = await import('@/lib/loanCalculation');
      const result = await deductNextInstallment(loan.id, payrollRunId);
      if (result) {
        loanDeductionTotal += result.total;
        if (isSalaryAdvance(loan.loanType)) advanceItemised += result.total;
        else loanItemised += result.total;
      }
    }
    // Itemised when the catalog row exists; either way the amount is deducted.
    if (loanItemised > 0 && loanComponent) autoComponentRows.push({ salaryComponentId: loanComponent.id, amount: loanItemised });
    if (advanceItemised > 0) {
      const comp = advanceComponent ?? loanComponent;
      if (comp) autoComponentRows.push({ salaryComponentId: comp.id, amount: advanceItemised });
    }
    autoDeductionsTotal += loanDeductionTotal;

    autoEarningsTotal += otAmount; // OT is an earning
    autoEarningsTotal += otIncentiveAmount; // OT incentive bonus is also an earning
    autoEarningsTotal += attendanceBonus; // Attendance bonus is an earning

    // Leave that lapsed unused and is paid in salary (Leave Master → "pay unused
    // days"). Itemised as LEAVE_LAPSE_PAY when that component exists; either way
    // it is an earning outside gross, so no PF/ESI base. See lapsedLeavePay.ts.
    const lapsePay = await priceLapsedLeavePay({
      companyId,
      employeeId: emp.id,
      year,
      month,
      payrollRunId,
      wageType: isHourly ? 'hourly' : isDaily ? 'daily' : 'monthly',
      bases: { gross: fullGross, basic: fullBasic, basicDa: fullBasic + fullDa },
    });
    await creditAutoEarning('LEAVE_LAPSE_PAY', lapsePay.amount);

    // Leave the employee asked to be paid for (ESS > Leave Encashment, HR approved).
    const requestedEncash = await priceRequestedLeaveEncash({
      companyId,
      employeeId: emp.id,
      payrollRunId,
      wageType: isHourly ? 'hourly' : isDaily ? 'daily' : 'monthly',
      bases: { gross: fullGross, basic: fullBasic, basicDa: fullBasic + fullDa },
    });
    await creditAutoEarning('LEAVE_ENCASH', requestedEncash.amount, 'Leave Encashment');

    // Comp-off days the employee asked to be paid for (HR approved) — one day's
    // gross / basic of this month, or the policy's flat rate.
    const compOffCash = await priceCompOffEncash({
      companyId,
      employeeId: emp.id,
      payrollRunId,
      daysInMonth: totalDays,
      wageType: isHourly ? 'hourly' : isDaily ? 'daily' : 'monthly',
      bases: { gross: fullGross, basic: fullBasic },
    });
    await creditAutoEarning('COMPOFF_ENCASH', compOffCash.amount, 'Comp-Off Encashment');

    // ── Phase 9: Incentives & Allowances ───────────────────────────────
    // Canteen deduction — sum employee contributions for this month.
    const monthStart = cycle.start;
    const monthEnd = cycle.endExclusive;
    const canteenTokens = await prisma.canteenToken.findMany({
      where: { employeeId: emp.id, date: { gte: monthStart, lt: monthEnd } },
    });
    const canteenDeduction = canteenTokens.reduce((sum, t) => sum + Number(t.employeeContribution), 0);
    if (canteenDeduction > 0) {
      autoDeductionsTotal += canteenDeduction;
      const canteenComp = await prisma.salaryComponent.findUnique({
        // CANTEEN_DED, not CANTEEN. canteenDeduction is money taken FROM
        // salary (it is added to autoDeductionsTotal above), but this used to
        // point at the CANTEEN *earning* component, so the payslip rendered
        // the recovery as a +₹ allowance. CANTEEN_DED exists in the catalog
        // for exactly this and is typed `deduction`.
        where: { companyId_code: { companyId, code: 'CANTEEN_DED' } },
      });
      if (canteenComp) {
        autoComponentRows.push({ salaryComponentId: canteenComp.id, amount: canteenDeduction });
      }
    }

    // Petrol allowance — sum approved entries for this month.
    const petrolEntries = await prisma.petrolAllowanceEntry.findMany({
      where: { employeeId: emp.id, year, month, status: 'APPROVED' },
    });
    const petrolAllowance = petrolEntries.reduce((sum, p) => sum + Number(p.approvedAmount), 0);
    if (petrolAllowance > 0) {
      autoEarningsTotal += petrolAllowance;
      const petrolComp = await prisma.salaryComponent.findUnique({
        where: { companyId_code: { companyId, code: 'PETROL' } },
      });
      if (petrolComp) {
        autoComponentRows.push({ salaryComponentId: petrolComp.id, amount: petrolAllowance });
      }
    }

    // Double machine, OT weekly incentive and employee referral — all three
    // exist only in the Benefits module; there is no rule engine for any of
    // them. OT_WEEKLY_INC and EMP_REFERRAL have no salary component in the
    // seed, so until an admin creates them these amounts are still paid but
    // roll up under "Other Earnings" on the payslip rather than showing by
    // name — the same behaviour every other auto earning has when its
    // component master is missing.
    const doubleMachineIncentive = dmModuleAmount('doubleMachine');
    await creditAutoEarning('DM_INCENTIVE', doubleMachineIncentive);
    await creditAutoEarning('OT_WEEKLY_INC', dmModuleAmount('otWeeklyInc'));
    await creditAutoEarning('EMP_REFERRAL', dmModuleAmount('employeeR'));

    // Phase 15 — Shift bonus from IncentivePolicy (SHIFT_BONUS type).
    // Skipped when the Benefits module supplies the figure, same precedence
    // as the attendance bonus above.
    const moduleShiftIncentive = dmModuleAmount('shiftIncentive');
    if (moduleShiftIncentive > 0) {
      await creditAutoEarning('SHIFT_BONUS', moduleShiftIncentive);
    }
    for (const policy of moduleShiftIncentive > 0 ? [] : incentivePolicies) {
      if (policy.type === 'SHIFT_BONUS' && policy.calculationType === 'FLAT') {
        const shiftCodes = (policy.eligibleShiftCodes ?? '').split(',').map((s) => s.trim()).filter(Boolean);
        if (shiftCodes.length > 0) {
          const dmMonthStart = cycle.start;
          const dmMonthEnd = cycle.endExclusive;
          const matchingDays = await prisma.dailyAttendance.count({
            where: {
              employeeId: emp.id,
              date: { gte: dmMonthStart, lt: dmMonthEnd },
              status: { in: ['Present', 'HalfDay', 'OnDuty'] },
              shiftMaster: { code: { in: shiftCodes } },
            },
          });
          if (matchingDays > 0) {
            const shiftBonus = round(Number(policy.amount));
            autoEarningsTotal += shiftBonus;
            const comp = await prisma.salaryComponent.findUnique({
              where: { companyId_code: { companyId, code: 'SHIFT_BONUS' } },
            });
            if (comp) autoComponentRows.push({ salaryComponentId: comp.id, amount: shiftBonus });
          }
        }
      }
    }

    // Phase 15 — AllowanceConfig (heat/night/snacks/food allowances).
    for (const cfg of allowanceConfigs) {
      let eligible = false;
      if (cfg.eligibilityType === 'ALL') {
        eligible = true;
      } else if (cfg.eligibilityType === 'SHIFT') {
        const eligibleIds = (cfg.eligibilityValue ?? '').split(',').map((s) => parseInt(s.trim())).filter((n) => !isNaN(n));
        if (eligibleIds.length > 0) {
          const acMonthStart = cycle.start;
          const acMonthEnd = cycle.endExclusive;
          const matchingDays = await prisma.dailyAttendance.count({
            where: {
              employeeId: emp.id,
              date: { gte: acMonthStart, lt: acMonthEnd },
              shiftMasterId: { in: eligibleIds },
              status: { in: ['Present', 'HalfDay', 'OnDuty'] },
            },
          });
          eligible = matchingDays > 0;
        }
      }
      // DESIGNATION and DEPARTMENT eligibility require jobInfo fields not
      // currently in the select — future enhancement.
      if (eligible) {
        const allowanceAmount = round(Number(cfg.amount) * lopFactor);
        autoEarningsTotal += allowanceAmount;
        const comp = await prisma.salaryComponent.findUnique({
          where: { companyId_code: { companyId, code: cfg.componentCode } },
        });
        if (comp) autoComponentRows.push({ salaryComponentId: comp.id, amount: allowanceAmount });
      }
    }

    // Phase TimeOffice — Night allowance from ShiftMaster.
    // When an employee works a shift with nightAllowed=true, they receive
    // nightAllowanceAmount per night-shift day worked. This reads directly
    // from the ShiftMaster config (not AllowanceConfig) so admins only need
    // to configure it once on the shift.
    const naMonthStart = cycle.start;
    const naMonthEnd = cycle.endExclusive;
    const nightShiftDays = await prisma.dailyAttendance.findMany({
      where: {
        employeeId: emp.id,
        date: { gte: naMonthStart, lt: naMonthEnd },
        status: { in: ['Present', 'HalfDay', 'OnDuty'] },
        shiftMaster: { nightAllowed: true, nightAllowanceAmount: { gt: 0 } },
      },
      include: { shiftMaster: { select: { nightAllowanceAmount: true } } },
    });
    let nightAllowanceAmount = 0;
    if (nightShiftDays.length > 0) {
      // Sum per-shift allowance (each day's shift may have a different amount).
      nightAllowanceAmount = round(
        nightShiftDays.reduce((sum, d) => sum + Number(d.shiftMaster!.nightAllowanceAmount ?? 0), 0)
      );
      if (nightAllowanceAmount > 0) {
        autoEarningsTotal += nightAllowanceAmount;
        const naComp = await prisma.salaryComponent.findUnique({
          where: { companyId_code: { companyId, code: 'NIGHT_ALLOWANCE' } },
        });
        if (naComp) {
          autoComponentRows.push({ salaryComponentId: naComp.id, amount: nightAllowanceAmount });
        }
      }
    }

    autoEarningsTotal = roundPay(autoEarningsTotal);
    autoDeductionsTotal = roundPay(autoDeductionsTotal);

    // ── Performance Incentive (PMS) — CTC-only, paid outside Gross ──────
    // The Performance Incentive salary component is flagged includeInGross
    // = false (CTC-only), so it was excluded from grossEarnings above. Its
    // monthly payout is driven by the PMS module: an approved/finalized
    // PmsIncentive row for this employee/month carries the earned amount
    // (incentiveEarn = prorated base × total PMS %). We pay that as a flat
    // earning on top of Gross — never a base for PF/ESI/PT/TDS per business
    // rule. Only approved or finalized rows are paid; draft/submitted/
    // rejected/returned rows pay zero (performance not confirmed).
    let performanceIncentiveAmount = 0;
    const pmsRow = await prisma.pmsIncentive.findFirst({
      where: { employeeId: emp.id, year, month, status: { in: ['approved', 'finalized'] } },
      select: { incentiveEarn: true, overallAmount: true },
    });
    if (pmsRow) {
      performanceIncentiveAmount = round(Number(pmsRow.incentiveEarn) || Number(pmsRow.overallAmount) || 0);
      if (performanceIncentiveAmount > 0) {
        autoEarningsTotal += performanceIncentiveAmount;
        const perfComp = await prisma.salaryComponent.findUnique({
          where: { companyId_code: { companyId, code: 'PERFORMANCE_INS' } },
        });
        if (perfComp) autoComponentRows.push({ salaryComponentId: perfComp.id, amount: performanceIncentiveAmount });
      }
    }

    // Ad-hoc entries survive recalculation — read what's already there.
    const existingAdhoc = await prisma.payrollLineComponent.findMany({
      where: { payrollLineId: line.id, isAdhoc: true },
      include: { salaryComponent: { select: { type: true } } },
    });
    const otherEarningsTotal = roundPay(
      existingAdhoc.filter((c) => c.salaryComponent.type === 'earning').reduce((sum, c) => sum + Number(c.amount), 0) + autoEarningsTotal
    );
    const otherDeductionsFromAdhoc = roundPay(
      existingAdhoc.filter((c) => c.salaryComponent.type === 'deduction').reduce((sum, c) => sum + Number(c.amount), 0)
    );
    const otherDeductionsTotal = roundPay(recurringDeductions + otherDeductionsFromAdhoc + autoDeductionsTotal);

    const netBeforeRounding = roundPay(
      grossEarnings + otherEarningsTotal - pfEmployee - esiEmployee - professionalTax - tds - otherDeductionsTotal
    );

    // Masters > Salary Rounding; without a config, nearest rupee. The payslip
    // prints the difference as its Round Off line.
    const netSalary = applyRounding(netBeforeRounding, roundingMode);

    // Apply payroll validation (PayrollValidationConfig + Phase 11 engine).
    // When no config exists, all lines pass (no validation enforced).
    let lineStatus: 'OK' | 'HOLD' = 'OK';
    let holdReason: string | null = null;
    if (validationConfig) {
      // Gather component codes for duplicate check.
      const allComponentRows = [...newComponentRows, ...autoComponentRows];
      const componentCodes = allComponentRows.map((c) => {
        const comp = revision.components.find((rc) => rc.salaryComponent.id === c.salaryComponentId);
        return comp?.salaryComponent.code ?? '';
      }).filter(Boolean);

      // Load attendance summary status for this employee/month.
      const attendanceSummary = await prisma.monthlyAttendanceSummary.findFirst({
        where: { employeeId: emp.id, year, month },
        select: { status: true },
      });

      const { validatePayrollLine, determineLineStatus } = await import('@/lib/payrollValidation');
      const validationResults = validatePayrollLine(
        {
          employeeId: emp.id,
          employeeCode: String(emp.id),
          grossEarnings,
          totalDeductions: otherDeductionsTotal,
          componentEarnings: grossRows.reduce((sum, i) => sum + newComponentRows[i].amount, 0),
          netSalary,
          otAmount,
          otMinutes: Number(summary.otMinutesTotal) ?? 0,
          lopDays: Number(summary.lopDays),
          payableDays,
          pfEmployee,
          esiEmployee,
          professionalTax,
          tds,
          otherDeductions: otherDeductionsTotal,
          attendanceStatus: attendanceSummary?.status ?? null,
          componentCodes,
        },
        {
          allowNegativeNet: validationConfig.allowNegativeNet,
          requireApprovalIfNegative: validationConfig.requireApprovalIfNegative,
          minNetPercentOfGross: Number(validationConfig.minNetPercentOfGross),
          maxDeductionPercent: Number(validationConfig.maxDeductionPercent),
          statutoryIncludedInLimit: validationConfig.statutoryIncludedInLimit,
          maxOtHoursPerMonth: validationConfig.maxOtHoursPerMonth ? Number(validationConfig.maxOtHoursPerMonth) : null,
          maxOtPercentOfGross: validationConfig.maxOtPercentOfGross ? Number(validationConfig.maxOtPercentOfGross) : null,
          checkGrossReconciliation: validationConfig.checkGrossReconciliation,
          maxLopDaysPerMonth: validationConfig.maxLopDaysPerMonth,
          checkAttendanceFrozen: validationConfig.checkAttendanceFrozen,
          checkDuplicateComponents: validationConfig.checkDuplicateComponents,
          minPayableDays: validationConfig.minPayableDays ? Number(validationConfig.minPayableDays) : null,
          warnIfZeroGross: validationConfig.warnIfZeroGross,
        }
      );
      const status = determineLineStatus(validationResults);
      lineStatus = status.status;
      holdReason = status.reason;
    }

    await prisma.$transaction([
      prisma.payrollLineComponent.deleteMany({ where: { payrollLineId: line.id, isAdhoc: false } }),
      ...newComponentRows.map((c) =>
        prisma.payrollLineComponent.create({
          data: { payrollLineId: line.id, salaryComponentId: c.salaryComponentId, amount: c.amount, isAdhoc: false },
        })
      ),
      ...autoComponentRows.map((c) =>
        prisma.payrollLineComponent.create({
          data: { payrollLineId: line.id, salaryComponentId: c.salaryComponentId, amount: c.amount, isAdhoc: false },
        })
      ),
      ...(pfComponent && pfEmployee > 0
        ? [
            prisma.payrollLineComponent.create({
              data: { payrollLineId: line.id, salaryComponentId: pfComponent.id, amount: pfEmployee, isAdhoc: false },
            }),
          ]
        : []),
      ...(esiComponent && esiEmployee > 0
        ? [
            prisma.payrollLineComponent.create({
              data: { payrollLineId: line.id, salaryComponentId: esiComponent.id, amount: esiEmployee, isAdhoc: false },
            }),
          ]
        : []),
      prisma.payrollLine.update({
        where: { id: line.id },
        data: {
          totalWorkingDays: totalDays,
          payableDays,
          lopDays: Math.round(Number(summary.lopDays)),
          grossEarnings,
          fixedGross,
          additionalGross,
          performanceIncentive: performanceIncentiveAmount,
          otAmount,
          otIncentiveAmount,
          otherEarningsTotal,
          pfEmployee,
          pfEmployer,
          epsEmployer,
          esiEmployee,
          esiEmployer,
          professionalTax,
          tds,
          otherDeductionsTotal,
          lomAmount,
          lwfAmount,
          healthInsurance: healthInsuranceAmount,
          licAmount: licDeduction,
          netSalary,
          esiApplicable,
          ptApplicable,
          status: hrHold ? 'HOLD' : lineStatus,
          holdReason: hrHold ? prevLine!.holdReason : holdReason,
        },
      }),
    ]);
    if (hrHold || lineStatus === 'HOLD') {
      onHold++;
    } else {
      calculated++;
    }
  }

  // A partial recalculation of an approved run leaves the run where it is.
  if (!opts.onlyEmployeeIds || run.status === 'DRAFT' || run.status === 'CALCULATED') {
    await prisma.payrollRun.update({
      where: { id: payrollRunId },
      data: { status: 'CALCULATED', calculatedAt: now },
    });
  }

  return { calculated, onHold };
}
