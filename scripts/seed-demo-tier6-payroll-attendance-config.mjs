/**
 * Tier 6 — Payroll/Attendance config masters that are still completely
 * empty for the DEMO company, so their Masters/config screens render blank
 * tables with no way to see the real UI. Populates:
 *
 *   DeductionRate, GrossSplitRule, BenefitRateByEmployeeType, LwfRate,
 *   StatePtConfig, TdsRegimeConfig, HealthInsuranceConfig, BonusRate,
 *   AllowanceConfig, LicDeductionConfig, BankFileTemplate, IncentivePolicy,
 *   PmsIncentiveConfig, DoubleMachineIncentive, RoundingConfig,
 *   PayrollValidationConfig, PayrollWorkflowConfig, PayrollDisplayConfig,
 *   AttendanceBonusConfig, OTIncentiveSlab, AttendanceColorConfig,
 *   LomConfig, ManualArrear, BonusRecord, EmployeeDeductionExclusion,
 *   EmployeeCtc (+ EmployeeCtcComponent), CanteenToken, PetrolAllowanceEntry.
 *
 * Conventions copied from the existing scripts/seed-demo-*.mjs scripts:
 *   - refuses to run unless connected database is literally "hrmsdemo"
 *   - idempotent per section (skips a section if it already has rows for
 *     the DEMO company), so safe to re-run
 *   - loads .env manually, resolves real employee/component/type ids
 *     instead of inventing fake FKs
 *
 *   node scripts/seed-demo-tier6-payroll-attendance-config.mjs
 */

import { readFileSync } from "node:fs";

for (const line of readFileSync(new URL("../.env", import.meta.url), "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
  if (!m) continue;
  const v = m[2].trim().replace(/^["']|["']$/g, "");
  if (!process.env[m[1]]) process.env[m[1]] = v;
}

const { PrismaClient } = await import("@prisma/client");
const prisma = new PrismaClient();

async function assertDemoDatabase() {
  const [{ db }] = await prisma.$queryRawUnsafe("SELECT DB_NAME() AS db");
  if (db !== "hrmsdemo") {
    console.error(`REFUSING TO RUN: connected to database "${db}", not "hrmsdemo". Check DATABASE_URL.`);
    process.exit(1);
  }
  console.log(`Connected to "${db}" — confirmed safe to seed.`);
}

// ─────────────────────────────────────────────────────────────────────────
// Payroll statutory / rate masters
// ─────────────────────────────────────────────────────────────────────────

async function seedDeductionRates(companyId) {
  const existing = await prisma.deductionRate.count({ where: { companyId } });
  if (existing > 0) return console.log("DeductionRate already exists — skipping.");
  // NOTE: deliberately no "LOP" row here. payrollCalculation.ts already
  // prorates every recurring earning/deduction by lopFactor natively
  // (payableDays / totalWorkingDays) — an isLop:true DeductionRate is for
  // a *second*, separate flat/percent charge levied specifically because of
  // LOP (e.g. a canteen-subsidy clawback), not a stand-in for LOP itself.
  // A 100%-of-gross PERCENT row here double-deducts the whole gross on top
  // of the engine's own proration and was caught putting every DEMO payroll
  // line on HOLD (net salary negative) the first time this ran — see
  // docs/WORKLOG entries around 2026-10-07 if this needs re-explaining.
  await prisma.deductionRate.create({
    data: { companyId, code: "UNIFORM-DED", name: "Uniform Deduction", deductionType: "FLAT", rateValue: 150, isLop: false, effectiveFrom: new Date("2026-04-01") },
  });
  await prisma.deductionRate.create({
    data: { companyId, code: "ADVANCE-DED", name: "Salary Advance Recovery", deductionType: "FLAT", rateValue: 2000, isLop: false, effectiveFrom: new Date("2026-04-01") },
  });
  console.log("Seeded 2 DeductionRate rows (UNIFORM-DED, ADVANCE-DED).");
}

async function seedGrossSplitRules(companyId) {
  const existing = await prisma.grossSplitRule.count({ where: { companyId } });
  if (existing > 0) return console.log("GrossSplitRule already exists — skipping.");
  const comps = await prisma.salaryComponent.findMany({
    where: { companyId, type: "earning", code: { in: ["BASIC", "HRA", "CONVEYANCE", "SPL_ALLOW", "DA"] } },
  });
  const byCode = Object.fromEntries(comps.map((c) => [c.code, c]));
  // Sums to 100% of gross across the 5 primary pay components.
  const SPLIT = { BASIC: 50, HRA: 20, DA: 10, CONVEYANCE: 5, SPL_ALLOW: 15 };
  let n = 0;
  for (const [code, pct] of Object.entries(SPLIT)) {
    if (!byCode[code]) continue;
    await prisma.grossSplitRule.create({ data: { companyId, salaryComponentId: byCode[code].id, percentOfGross: pct } });
    n++;
  }
  console.log(`Seeded ${n} GrossSplitRule rows (BASIC/HRA/DA/CONVEYANCE/SPL_ALLOW, summing to 100%).`);
}

async function seedBenefitRates(companyId) {
  const existing = await prisma.benefitRateByEmployeeType.count({ where: { companyId } });
  if (existing > 0) return console.log("BenefitRateByEmployeeType already exists — skipping.");
  const types = await prisma.employeeType.findMany({ where: { code: { in: ["1", "2", "3"] } } });
  const byCode = Object.fromEntries(types.map((t) => [t.code, t]));
  const canteen = await prisma.salaryComponent.findFirst({ where: { companyId, code: "CANTEEN" } });
  const petrol = await prisma.salaryComponent.findFirst({ where: { companyId, code: "PETROL_ALLOW" } });
  let n = 0;
  if (byCode["2"] && canteen) {
    await prisma.benefitRateByEmployeeType.create({
      data: { companyId, code: "CANTEEN-PERM", name: "Canteen Deduction — Permanent", employeeTypeId: byCode["2"].id, salaryComponentId: canteen.id, amount: 800 },
    });
    n++;
  }
  if (byCode["3"] && canteen) {
    await prisma.benefitRateByEmployeeType.create({
      data: { companyId, code: "CANTEEN-CONTRACT", name: "Canteen Deduction — Contract", employeeTypeId: byCode["3"].id, salaryComponentId: canteen.id, amount: 600 },
    });
    n++;
  }
  if (byCode["2"] && petrol) {
    await prisma.benefitRateByEmployeeType.create({
      data: { companyId, code: "PETROL-PERM", name: "Petrol Allowance — Permanent", employeeTypeId: byCode["2"].id, salaryComponentId: petrol.id, amount: 1000 },
    });
    n++;
  }
  console.log(`Seeded ${n} BenefitRateByEmployeeType rows.`);
}

async function seedLwfAndStatePt(companyId) {
  const lwfExisting = await prisma.lwfRate.count({ where: { companyId } });
  if (lwfExisting === 0) {
    await prisma.lwfRate.create({
      data: { companyId, code: "MH-LWF", state: "Maharashtra", employeeRate: 12, employerRate: 36, rateType: "FLAT", frequency: "HALF_YEARLY", deductionMonth: 6, effectiveFrom: new Date("2026-04-01") },
    });
    await prisma.lwfRate.create({
      data: { companyId, code: "TN-LWF", state: "Tamil Nadu", employeeRate: 10, employerRate: 20, rateType: "FLAT", frequency: "YEARLY", deductionMonth: 12, effectiveFrom: new Date("2026-04-01") },
    });
    console.log("Seeded 2 LwfRate rows (Maharashtra, Tamil Nadu).");
  } else console.log("LwfRate already exists — skipping.");

  const ptExisting = await prisma.statePtConfig.count({ where: { companyId } });
  if (ptExisting === 0) {
    const slabs = await prisma.professionalTaxSlab.findMany({ where: { code: { in: ["PT-STD-1", "PT-STD-2"] } } });
    if (slabs.length > 0) {
      await prisma.statePtConfig.create({ data: { companyId, code: "MH-PT", state: "Maharashtra", slabCode: "PT-STD-1", effectiveFrom: new Date("2026-04-01") } });
      await prisma.statePtConfig.create({ data: { companyId, code: "TN-PT", state: "Tamil Nadu", slabCode: "PT-STD-2", effectiveFrom: new Date("2026-04-01") } });
      console.log("Seeded 2 StatePtConfig rows (Maharashtra → PT-STD-1, Tamil Nadu → PT-STD-2).");
    } else console.log("No ProfessionalTaxSlab rows found — skipping StatePtConfig seed.");
  } else console.log("StatePtConfig already exists — skipping.");
}

async function seedSingletonConfigs(companyId) {
  const tds = await prisma.tdsRegimeConfig.count({ where: { companyId } });
  if (tds === 0) {
    await prisma.tdsRegimeConfig.create({ data: { companyId, defaultRegime: "NEW", financialYearStart: 4, cessRate: 4, surchargeThreshold: 5000000, surchargeRate: 10, rebateUptoIncome: 700000, rebateAmount: 25000, standardDeduction: 75000 } });
    console.log("Seeded 1 TdsRegimeConfig row.");
  } else console.log("TdsRegimeConfig already exists — skipping.");

  const health = await prisma.healthInsuranceConfig.count({ where: { companyId } });
  if (health === 0) {
    await prisma.healthInsuranceConfig.create({ data: { companyId, employeeContributionRate: 0.75, employerContributionRate: 3.25, monthlyPremium: 0, applyToAllEmployees: true } });
    console.log("Seeded 1 HealthInsuranceConfig row.");
  } else console.log("HealthInsuranceConfig already exists — skipping.");

  const lic = await prisma.licDeductionConfig.count({ where: { companyId } });
  if (lic === 0) {
    await prisma.licDeductionConfig.create({ data: { companyId, deductionType: "FLAT", amount: 1500, minAmount: 500, maxAmount: 10000 } });
    console.log("Seeded 1 LicDeductionConfig row.");
  } else console.log("LicDeductionConfig already exists — skipping.");

  const rounding = await prisma.roundingConfig.count({ where: { companyId } });
  if (rounding === 0) {
    await prisma.roundingConfig.create({ data: { companyId, roundingMode: "NEAREST_1", applyTo: "NET_ONLY", showRoundOff: true } });
    console.log("Seeded 1 RoundingConfig row.");
  } else console.log("RoundingConfig already exists — skipping.");

  const valid = await prisma.payrollValidationConfig.count({ where: { companyId } });
  if (valid === 0) {
    await prisma.payrollValidationConfig.create({
      data: { companyId, allowNegativeNet: false, minNetPercentOfGross: 40, requireApprovalIfNegative: true, maxDeductionPercent: 60, statutoryIncludedInLimit: true, maxOtHoursPerMonth: 60, maxOtPercentOfGross: 25, checkGrossReconciliation: true, maxLopDaysPerMonth: 15, checkAttendanceFrozen: true, checkDuplicateComponents: true, minPayableDays: 1, warnIfZeroGross: true },
    });
    console.log("Seeded 1 PayrollValidationConfig row.");
  } else console.log("PayrollValidationConfig already exists — skipping.");

  const workflow = await prisma.payrollWorkflowConfig.count({ where: { companyId } });
  if (workflow === 0) {
    await prisma.payrollWorkflowConfig.create({ data: { companyId, enableValidatedStage: true, enableSubmittedStage: true, enablePostedStage: true, approvalStages: "MANAGER_HR_FINANCE", cutoffDayOfMonth: 25, allowReopenAfterLock: true, reopenRequiresReason: true } });
    console.log("Seeded 1 PayrollWorkflowConfig row.");
  } else console.log("PayrollWorkflowConfig already exists — skipping.");

  const display = await prisma.payrollDisplayConfig.count({ where: { companyId } });
  if (display === 0) {
    await prisma.payrollDisplayConfig.create({ data: { companyId, showDeductionPercent: true, decimalPlaces: 2, showYTD: true, showLeaveBalance: true, showTaxBreakdown: true } });
    console.log("Seeded 1 PayrollDisplayConfig row.");
  } else console.log("PayrollDisplayConfig already exists — skipping.");

  const attBonus = await prisma.attendanceBonusConfig.count({ where: { companyId } });
  if (attBonus === 0) {
    await prisma.attendanceBonusConfig.create({ data: { companyId, bonusAmount: 500, requiresZeroLop: true, requiresZeroLate: false, requiresZeroEarlyOut: false, requiresZeroCl: false, prorateByPayableDays: true, minPayableDaysPercent: 95 } });
    console.log("Seeded 1 AttendanceBonusConfig row.");
  } else console.log("AttendanceBonusConfig already exists — skipping.");

  const color = await prisma.attendanceColorConfig.count({ where: { companyId } });
  if (color === 0) {
    await prisma.attendanceColorConfig.create({ data: { companyId } }); // all fields have schema defaults
    console.log("Seeded 1 AttendanceColorConfig row (schema defaults).");
  } else console.log("AttendanceColorConfig already exists — skipping.");

  const lom = await prisma.lomConfig.count({ where: { companyId } });
  if (lom === 0) {
    // dailyLomCap is in MINUTES, not hours — 1 was a mistake that capped
    // every late/early-out day at 1 minute of LOM company-wide, making the
    // whole feature look like it wasn't calculating. 120 = a realistic
    // 2-hour/day ceiling.
    await prisma.lomConfig.create({ data: { companyId, calculationBasis: "GROSS", multiplier: 1, shiftDurationSource: "FIXED_8", payrollDaysDenominator: "CALENDAR", graceMinutesExempt: 10, dailyLomCap: 120 } });
    console.log("Seeded 1 LomConfig row.");
  } else console.log("LomConfig already exists — skipping.");
}

async function seedBonusRates(companyId) {
  const existing = await prisma.bonusRate.count({ where: { companyId } });
  if (existing > 0) return console.log("BonusRate already exists — skipping.");
  await prisma.bonusRate.create({
    data: { companyId, code: "BONUS-STD", calculationType: "BASIC_PROJECTION", ratePercent: 8.33, minRatePercent: 8.33, maxRatePercent: 20, wageEligibilityCeiling: 21000, calculationWageCeiling: 7000, minWorkingDays: 30, effectiveFrom: new Date("2026-04-01") },
  });
  console.log("Seeded 1 BonusRate row (BONUS-STD, statutory 8.33%-20%).");
}

async function seedAllowanceConfigs(companyId) {
  const existing = await prisma.allowanceConfig.count({ where: { companyId } });
  if (existing > 0) return console.log("AllowanceConfig already exists — skipping.");
  await prisma.allowanceConfig.create({ data: { companyId, componentCode: "HEAT", amount: 500, eligibilityType: "ALL" } });
  await prisma.allowanceConfig.create({ data: { companyId, componentCode: "WASH", amount: 200, eligibilityType: "ALL" } });
  await prisma.allowanceConfig.create({ data: { companyId, componentCode: "EDUCATION", amount: 1000, eligibilityType: "ALL" } });
  console.log("Seeded 3 AllowanceConfig rows (HEAT, WASH, EDUCATION).");
}

async function seedBankFileTemplates(companyId) {
  const existing = await prisma.bankFileTemplate.count({ where: { companyId } });
  if (existing > 0) return console.log("BankFileTemplate already exists — skipping.");
  const mapping = JSON.stringify([
    { field: "employeeCode", label: "Employee ID", width: 10, pad: "left" },
    { field: "employeeName", label: "Beneficiary Name", width: 40, pad: "right" },
    { field: "bankAccountNo", label: "Account Number", width: 20, pad: "left" },
    { field: "ifscCode", label: "IFSC", width: 11, pad: "right" },
    { field: "netSalary", label: "Amount", width: 15, pad: "left" },
  ]);
  await prisma.bankFileTemplate.create({
    data: { companyId, code: "HDFC-NEFT", name: "HDFC Bank NEFT Upload", bankName: "HDFC Bank", fileFormat: "CSV", delimiter: ",", columnMapping: mapping, headerRow: true, footerRow: false },
  });
  await prisma.bankFileTemplate.create({
    data: { companyId, code: "SBI-SAL", name: "SBI Corporate Salary Upload", bankName: "State Bank of India", fileFormat: "TXT", delimiter: "|", columnMapping: mapping, headerRow: false, footerRow: true, footerTemplate: "TOTAL|{{count}}|{{sum}}" },
  });
  console.log("Seeded 2 BankFileTemplate rows (HDFC NEFT CSV, SBI fixed TXT).");
}

async function seedIncentivePolicies(companyId) {
  const existing = await prisma.incentivePolicy.count({ where: { companyId } });
  if (existing > 0) return console.log("IncentivePolicy already exists — skipping.");
  await prisma.incentivePolicy.create({ data: { companyId, type: "ATTENDANCE_BONUS", name: "Perfect Attendance Bonus", amount: 500, calculationType: "FLAT" } });
  await prisma.incentivePolicy.create({ data: { companyId, type: "SHIFT_BONUS", name: "Night Shift Bonus", amount: 300, calculationType: "FLAT", eligibleShiftCodes: "NIGHT" } });
  await prisma.incentivePolicy.create({ data: { companyId, type: "PRODUCTION", name: "Production Incentive", amount: 1000, calculationType: "FLAT" } });
  console.log("Seeded 3 IncentivePolicy rows.");
}

async function seedPmsIncentiveConfig(companyId) {
  const existing = await prisma.pmsIncentiveConfig.count({ where: { companyId } });
  if (existing > 0) return console.log("PmsIncentiveConfig already exists — skipping.");
  await prisma.pmsIncentiveConfig.create({
    data: { companyId, financialYear: "2026-27", effectiveFrom: new Date("2026-04-01"), effectiveTo: new Date("2027-03-31"), calculationBasis: "basic", incentiveType: "percentage", companyPercent: 5, status: "active" },
  });
  console.log("Seeded 1 PmsIncentiveConfig row (FY2026-27).");
}

async function seedOtIncentiveSlabs(companyId) {
  const existing = await prisma.oTIncentiveSlab.count({ where: { companyId } });
  if (existing > 0) return console.log("OTIncentiveSlab already exists — skipping.");
  await prisma.oTIncentiveSlab.create({ data: { companyId, code: "OT-SLAB-1", name: "0-25 hrs", minOtHours: 0, maxOtHours: 25, incentiveMultiplier: 1, effectiveFrom: new Date("2026-04-01") } });
  await prisma.oTIncentiveSlab.create({ data: { companyId, code: "OT-SLAB-2", name: "25-50 hrs", minOtHours: 25, maxOtHours: 50, incentiveMultiplier: 1.25, effectiveFrom: new Date("2026-04-01") } });
  await prisma.oTIncentiveSlab.create({ data: { companyId, code: "OT-SLAB-3", name: "50+ hrs", minOtHours: 50, maxOtHours: null, incentiveMultiplier: 1.5, effectiveFrom: new Date("2026-04-01") } });
  console.log("Seeded 3 OTIncentiveSlab rows (tiered 1x/1.25x/1.5x).");
}

// ─────────────────────────────────────────────────────────────────────────
// Per-employee / per-month data
// ─────────────────────────────────────────────────────────────────────────

async function seedDoubleMachineIncentive(companyId, employees) {
  const existing = await prisma.doubleMachineIncentive.count({ where: { companyId } });
  if (existing > 0) return console.log("DoubleMachineIncentive already exists — skipping.");
  await prisma.doubleMachineIncentive.create({
    data: { companyId, employeeId: employees[9].id, year: 2026, month: 9, doubleMachine: 400, attendanceBonus: 500, shiftIncentive: 300, otWeeklyInc: 200, employeeR: 0, status: "complete", approvedAt: new Date("2026-09-28") },
  });
  await prisma.doubleMachineIncentive.create({
    data: { companyId, employeeId: employees[10].id, year: 2026, month: 9, doubleMachine: 400, attendanceBonus: 0, shiftIncentive: 0, otWeeklyInc: 150, employeeR: 0, status: "process" },
  });
  console.log("Seeded 2 DoubleMachineIncentive rows (1 complete, 1 in process).");
}

async function seedManualArrears(companyId, employees, payrollRunId) {
  const existing = await prisma.manualArrear.count({ where: { companyId } });
  if (existing > 0) return console.log("ManualArrear already exists — skipping.");
  await prisma.manualArrear.create({
    data: { companyId, employeeId: employees[6].id, arrearType: "ALLOWANCE", amountType: "EARNING", amount: 2500, arrearYear: 2026, arrearMonth: 9, description: "Retro HRA correction for Apr-Aug 2026.", status: "APPLIED", appliedPayrollRunId: payrollRunId ?? null, appliedAt: payrollRunId ? new Date("2026-09-28") : null },
  });
  await prisma.manualArrear.create({
    data: { companyId, employeeId: employees[7].id, arrearType: "INCENTIVE", amountType: "EARNING", amount: 1000, arrearYear: 2026, arrearMonth: 10, description: "One-time referral incentive.", status: "PENDING" },
  });
  await prisma.manualArrear.create({
    data: { companyId, employeeId: employees[8].id, arrearType: "DEDUCTION_REVERSAL", amountType: "DEDUCTION", amount: 500, arrearYear: 2026, arrearMonth: 10, description: "Reverse an over-deducted uniform charge.", status: "APPROVED" },
  });
  console.log("Seeded 3 ManualArrear rows (APPLIED/PENDING/APPROVED across ALLOWANCE/INCENTIVE/DEDUCTION_REVERSAL).");
}

async function seedBonusRecords(companyId, employees) {
  const existing = await prisma.bonusRecord.count({ where: { companyId } });
  if (existing > 0) return console.log("BonusRecord already exists — skipping.");
  const defs = [
    { emp: employees[0], gross: 24000, basic: 12000, doj: new Date("2020-06-01"), status: "CALCULATED", pct: 8.33 },
    { emp: employees[1], gross: 35000, basic: 17500, doj: new Date("2019-01-15"), status: "NOT_ELIGIBLE_WAGE", pct: null },
    { emp: employees[2], gross: 22000, basic: 11000, doj: new Date("2026-08-01"), status: "NOT_ELIGIBLE_SERVICE", pct: null },
    { emp: employees[3], gross: 26000, basic: 13000, doj: new Date("2021-03-10"), status: "APPROVED", pct: 8.33 },
  ];
  for (const d of defs) {
    const years = (new Date("2027-03-31") - d.doj) / (365.25 * 24 * 3600 * 1000);
    const wageBase = Math.min(d.basic, 7000) * 12;
    const bonusAmount = d.pct ? Math.round((wageBase * d.pct) / 100) : null;
    await prisma.bonusRecord.create({
      data: {
        companyId, employeeId: d.emp.id, acYear: 2026,
        currentGross: d.gross, currentBasic: d.basic, doj: d.doj, yearsOfService: Number(years.toFixed(2)),
        eligibilityStatus: d.status === "CALCULATED" || d.status === "APPROVED" ? "ELIGIBLE" : d.status,
        eligibilityReason: d.status === "NOT_ELIGIBLE_WAGE" ? "Current gross exceeds the ₹21,000 statutory wage ceiling." : d.status === "NOT_ELIGIBLE_SERVICE" ? "Joined within the accounting year — minimum service not met." : null,
        calculationType: "BASIC_PROJECTION", annualBonusWage: d.pct ? wageBase : null,
        bonusPercent: d.pct, bonusAmount,
        status: d.status === "CALCULATED" || d.status === "APPROVED" ? d.status : "NOT_ELIGIBLE",
      },
    });
  }
  console.log("Seeded 4 BonusRecord rows (1 calculated, 1 approved, 1 wage-ineligible, 1 service-ineligible).");
}

async function seedEmployeeDeductionExclusions(employees) {
  const existing = await prisma.employeeDeductionExclusion.count({ where: { employeeId: { in: employees.map((e) => e.id) } } });
  if (existing > 0) return console.log("EmployeeDeductionExclusion already exists — skipping.");
  await prisma.employeeDeductionExclusion.create({ data: { employeeId: employees[11].id, deductionCode: "LWF", excluded: true } });
  await prisma.employeeDeductionExclusion.create({ data: { employeeId: employees[12].id, deductionCode: "LIC", excluded: true, overrideAmount: 0 } });
  console.log("Seeded 2 EmployeeDeductionExclusion rows.");
}

async function seedEmployeeCtc(companyId, employees) {
  const existing = await prisma.employeeCtc.count({ where: { employeeId: { in: employees.map((e) => e.id) } } });
  if (existing > 0) return console.log("EmployeeCtc already exists — skipping.");
  const comps = await prisma.salaryComponent.findMany({ where: { companyId, code: { in: ["BASIC", "HRA", "CONVEYANCE"] } } });
  const byCode = Object.fromEntries(comps.map((c) => [c.code, c]));
  let n = 0;
  for (const emp of employees.slice(0, 3)) {
    const basic = 15000 + emp.id * 500;
    const hra = Math.round(basic * 0.4);
    const conveyance = 1600;
    const employerPf = Math.round(basic * 0.12);
    const gratuity = Math.round((basic * 15) / 26 / 12);
    const monthlyCtc = basic + hra + conveyance + employerPf + gratuity;
    const ctc = await prisma.employeeCtc.create({
      data: {
        employeeId: emp.id, basic, hra, conveyanceAllowance: conveyance, employerPf, gratuity,
        monthlyCtc, annualCtc: monthlyCtc * 12, effectiveFrom: new Date("2026-04-01"),
      },
    });
    for (const [code, amount] of [["BASIC", basic], ["HRA", hra], ["CONVEYANCE", conveyance]]) {
      if (!byCode[code]) continue;
      await prisma.employeeCtcComponent.create({ data: { employeeCtcId: ctc.id, salaryComponentId: byCode[code].id, amount } });
    }
    n++;
  }
  console.log(`Seeded EmployeeCtc (+ components) for ${n} employees.`);
}

async function seedCanteenTokens(employees) {
  const existing = await prisma.canteenToken.count({ where: { employeeId: { in: employees.map((e) => e.id) } } });
  if (existing > 0) return console.log("CanteenToken already exists — skipping.");
  let n = 0;
  for (const [i, emp] of employees.slice(0, 5).entries()) {
    for (let d = 1; d <= 3; d++) {
      const tokens = 1 + (i % 2);
      await prisma.canteenToken.create({
        data: { employeeId: emp.id, date: new Date(`2026-09-0${d}`), tokensUsed: tokens, ratePerToken: 25, employeeContribution: tokens * 25 * 0.5, companyContribution: tokens * 25 * 0.5 },
      });
      n++;
    }
  }
  console.log(`Seeded ${n} CanteenToken rows across 5 employees × 3 days.`);
}

async function seedPetrolAllowanceEntries(employees) {
  const existing = await prisma.petrolAllowanceEntry.count({ where: { employeeId: { in: employees.map((e) => e.id) } } });
  if (existing > 0) return console.log("PetrolAllowanceEntry already exists — skipping.");
  const defs = [
    { emp: employees[13], km: 40, status: "APPROVED" },
    { emp: employees[14], km: 25, status: "PENDING" },
    { emp: employees[15], km: 60, status: "REJECTED" },
  ];
  for (const d of defs) {
    const eligible = d.km * 5;
    await prisma.petrolAllowanceEntry.create({
      data: {
        employeeId: d.emp.id, month: 9, year: 2026, travelDate: new Date("2026-09-15"), km: d.km, ratePerKm: 5,
        eligibleAmount: eligible, approvedAmount: d.status === "APPROVED" ? eligible : 0, status: d.status,
        rejectionReason: d.status === "REJECTED" ? "Trip not pre-authorized for this route." : null,
      },
    });
  }
  console.log("Seeded 3 PetrolAllowanceEntry rows (APPROVED/PENDING/REJECTED).");
}

async function main() {
  await assertDemoDatabase();
  const company = await prisma.company.findUnique({ where: { code: "DEMO" } });
  if (!company) { console.error('No "DEMO" company found.'); process.exit(1); }
  if (company.id !== 1) { console.error(`Expected DEMO company id to be 1, got ${company.id}.`); process.exit(1); }

  const employees = await prisma.employee.findMany({ where: { companyId: company.id }, orderBy: { id: "asc" } });
  if (employees.length < 16) { console.error(`Expected at least 16 employees, found ${employees.length}.`); process.exit(1); }
  const firstRun = await prisma.payrollRun.findFirst({ where: { companyId: company.id, status: { in: ["CALCULATED", "POSTED"] } } });

  await seedDeductionRates(company.id);
  await seedGrossSplitRules(company.id);
  await seedBenefitRates(company.id);
  await seedLwfAndStatePt(company.id);
  await seedSingletonConfigs(company.id);
  await seedBonusRates(company.id);
  await seedAllowanceConfigs(company.id);
  await seedBankFileTemplates(company.id);
  await seedIncentivePolicies(company.id);
  await seedPmsIncentiveConfig(company.id);
  await seedOtIncentiveSlabs(company.id);

  await seedDoubleMachineIncentive(company.id, employees);
  await seedManualArrears(company.id, employees, firstRun?.id);
  await seedBonusRecords(company.id, employees);
  await seedEmployeeDeductionExclusions(employees);
  await seedEmployeeCtc(company.id, employees);
  await seedCanteenTokens(employees);
  await seedPetrolAllowanceEntries(employees);

  console.log("Done.");
}

main()
  .catch((err) => { console.error(err); process.exit(1); })
  .finally(async () => { await prisma.$disconnect(); });
