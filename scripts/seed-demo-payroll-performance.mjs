/**
 * Mocks two things for the DEMO company:
 *
 * 1. Performance: KRA/KPI masters + one Active GoalTemplate, then 7 employees
 *    pushed through EVERY stage of goal-setting + assessment (ACCEPTED,
 *    SELF_ASSESSMENT, MANAGER_ASSESSMENT, REVIEWER_ASSESSMENT,
 *    HR_FINALIZATION, COMPLETED, ASSESSMENT_RETURNED) so every Performance
 *    screen built this week has a real example to open.
 *
 * 2. Payroll: a live EmployeeSalaryRevision + component breakdown for all 24
 *    employees (payroll's actual read path — NOT the legacy SalaryStructure,
 *    see payrollCalculation.ts's own header comment), plus 3 sample
 *    SalaryRevisionRequest rows across the approval chain.
 *
 * NOT done here, deliberately: a mocked PayrollRun/PayrollLine. The real
 * calculation engine also needs PfRate/EsiRate/ProfessionalTaxSlab/TDSSlab/
 * OTPlan masters, none of which exist yet for DEMO — hand-faking a
 * PayrollLine's numbers would make the screen look populated without the
 * actual engine having run, which defeats the point of testing it. Seed
 * those statutory masters first (flagged to the user), then run a REAL
 * Calculate from the UI/API so what you see is the engine's real output.
 *
 * SAFETY: refuses to run against anything but a database literally named
 * "hrmsdemo". Idempotent per section — skips a section if it already has
 * rows, safe to re-run.
 *
 *   node scripts/seed-demo-payroll-performance.mjs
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
// Performance
// ─────────────────────────────────────────────────────────────────────────
async function seedKraKpi(companyId) {
  const existing = await prisma.kra.count({ where: { companyId } });
  if (existing > 0) {
    console.log(`${existing} KRAs already exist — skipping KRA/KPI/template seed.`);
    return null;
  }

  const KRA_DEFS = [
    { code: "KRA-SALES", name: "Sales Growth", category: "Business", kpis: [
      { code: "KPI-REV", name: "Revenue Target Achievement", measurementType: "HIGHER_IS_BETTER", unit: "%", target: 100, weightage: 60 },
      { code: "KPI-NEWCLI", name: "New Client Acquisition", measurementType: "HIGHER_IS_BETTER", unit: "clients", target: 10, weightage: 40 },
    ] },
    { code: "KRA-QUALITY", name: "Quality & Delivery", category: "Operations", kpis: [
      { code: "KPI-DEFECT", name: "Defect Rate", measurementType: "LOWER_IS_BETTER", unit: "%", target: 2, weightage: 50 },
      { code: "KPI-ONTIME", name: "On-Time Delivery", measurementType: "HIGHER_IS_BETTER", unit: "%", target: 95, weightage: 50 },
    ] },
    { code: "KRA-PEOPLE", name: "People Management", category: "Leadership", kpis: [
      { code: "KPI-ATTR", name: "Team Attrition", measurementType: "LOWER_IS_BETTER", unit: "%", target: 10, weightage: 50 },
      { code: "KPI-ENGAGE", name: "Team Engagement Score", measurementType: "RATING_1_5", unit: "Rating", target: 4, weightage: 50 },
    ] },
    { code: "KRA-PROCESS", name: "Process Improvement", category: "Operations", kpis: [
      { code: "KPI-AUTOMATE", name: "Processes Automated", measurementType: "HIGHER_IS_BETTER", unit: "count", target: 4, weightage: 50 },
      { code: "KPI-COST", name: "Cost Savings Achieved", measurementType: "HIGHER_IS_BETTER", unit: "%", target: 8, weightage: 50 },
    ] },
  ];

  const kras = [];
  for (const def of KRA_DEFS) {
    const kra = await prisma.kra.create({
      data: { companyId, code: def.code, name: def.name, description: def.name, category: def.category, effectiveFrom: new Date("2026-04-01") },
    });
    const kpis = [];
    for (const k of def.kpis) {
      kpis.push(await prisma.kpi.create({
        data: { companyId, kraId: kra.id, code: k.code, name: k.name, description: k.name, measurementType: k.measurementType, unit: k.unit, target: k.target, weightage: k.weightage, frequency: "ANNUAL" },
      }));
    }
    kras.push({ kra, kpis });
  }

  const template = await prisma.goalTemplate.create({
    data: { companyId, code: "GT-STANDARD", name: "Standard Annual Template", status: "ACTIVE" },
  });
  // Two KRAs in the template, 50/50 — Sales Growth and Quality & Delivery.
  for (const { kra, kpis, weight } of [
    { ...kras[0], weight: 50 },
    { ...kras[1], weight: 50 },
  ]) {
    const templateKra = await prisma.goalTemplateKra.create({
      data: { templateId: template.id, kraId: kra.id, weightage: weight, kraCode: kra.code, kraName: kra.name, kraCategory: kra.category },
    });
    for (const kpi of kpis) {
      await prisma.goalTemplateKpi.create({
        data: {
          templateKraId: templateKra.id, kpiId: kpi.id, description: kpi.name,
          measurementType: kpi.measurementType, unit: kpi.unit, target: kpi.target, weightage: kpi.weightage, frequency: "ANNUAL",
        },
      });
    }
  }

  console.log(`Seeded ${kras.length} KRAs, ${kras.reduce((n, k) => n + k.kpis.length, 0)} KPIs, and template ${template.code}.`);
  return { kras: kras.slice(0, 2), template }; // only the 2 KRAs used by the template
}

function scoreFor(target, measurementType, pct) {
  // actual that yields roughly `pct`% achievement for a HIGHER_IS_BETTER/
  // LOWER_IS_BETTER/RATING_1_5 KPI — good enough for believable mock data.
  if (measurementType === "LOWER_IS_BETTER") return Number((target * (100 / pct)).toFixed(2));
  if (measurementType === "RATING_1_5") return Math.min(5, Math.max(1, Math.round((target * pct) / 100)));
  return Number(((target * pct) / 100).toFixed(2));
}

async function buildGoalSet(companyId, cycle, employee, template, kras, { status, chainType, fillThrough, remark }) {
  const goalSet = await prisma.employeeGoalSet.create({
    data: {
      companyId, employeeId: employee.id, cycleId: cycle.id, templateId: template.id,
      status: "ACCEPTED", assignedByUserId: null, submittedAt: new Date("2026-04-05"), acceptedAt: new Date("2026-04-10"),
      chainType, selfAssessmentDueAt: new Date("2026-10-20"),
    },
  });

  for (const { kra, kpis } of kras) {
    const goalKra = await prisma.employeeGoalKra.create({
      data: { goalSetId: goalSet.id, kraId: kra.id, weightage: 50, kraCode: kra.code, kraName: kra.name, kraCategory: kra.category },
    });
    for (const kpi of kpis) {
      const data = {
        goalKraId: goalKra.id, kpiId: kpi.id, description: kpi.name, measurementType: kpi.measurementType,
        unit: kpi.unit, target: kpi.target, weightage: kpi.weightage, startDate: cycle.startDate, endDate: cycle.endDate, frequency: "ANNUAL",
      };
      if (fillThrough >= 1) {
        data.actualValue = scoreFor(Number(kpi.target), kpi.measurementType, 85 + Math.random() * 20);
        data.selfRating = 4;
        data.employeeComments = "Met target comfortably this cycle.";
        const { achievementPct } = computeScore(kpi.measurementType, Number(kpi.target), data.actualValue);
        data.achievementPct = achievementPct;
        data.weightedScore = achievementPct != null ? Number(((achievementPct * kpi.weightage) / 100).toFixed(2)) : null;
      }
      if (fillThrough >= 2) {
        data.managerRating = 4;
        data.managerComments = "Agree with self-assessment, good progress.";
      }
      if (fillThrough >= 3) {
        data.reviewerRating = 4;
      }
      await prisma.employeeGoalKpi.create({ data });
    }
  }

  const updateData = { status };
  if (fillThrough >= 1) updateData.selfAssessmentSubmittedAt = new Date("2026-10-15");
  if (fillThrough >= 2) updateData.managerAssessmentSubmittedAt = new Date("2026-10-18");
  if (fillThrough >= 3) updateData.reviewerAssessmentSubmittedAt = new Date("2026-10-20");
  if (status === "COMPLETED" || status === "HR_FINALIZATION") {
    const kraRows = await prisma.employeeGoalKra.findMany({ where: { goalSetId: goalSet.id }, include: { kpis: true } });
    let total = 0, weightSum = 0;
    for (const k of kraRows) {
      const scored = k.kpis.filter((p) => p.weightedScore != null);
      if (scored.length === 0) continue;
      const kraScore = scored.reduce((s, p) => s + Number(p.weightedScore), 0);
      total += (kraScore * Number(k.weightage)) / 100;
      weightSum += Number(k.weightage);
    }
    const overall = weightSum > 0 ? Number(((total / weightSum) * 100).toFixed(2)) : null;
    if (overall != null) {
      updateData.overallAchievementPct = overall;
      updateData.overallScore = overall;
      if (status === "COMPLETED") {
        const band = await prisma.ratingScale.findFirst({ where: { companyId, isActive: true, minScore: { lte: overall }, maxScore: { gte: overall } } });
        updateData.ratingScaleId = band?.id ?? null;
        updateData.hrFinalizedAt = new Date("2026-10-25");
      }
    }
  }
  if (status === "ASSESSMENT_RETURNED") {
    updateData.returnedToStage = "SELF_ASSESSMENT";
    updateData.returnedByStage = "MANAGER_ASSESSMENT";
    updateData.returnRemark = remark ?? "Please re-check the revenue figure, looks understated.";
  }

  await prisma.employeeGoalSet.update({ where: { id: goalSet.id }, data: updateData });
  return goalSet;
}

function computeScore(measurementType, target, actual) {
  let raw = null;
  if (measurementType === "HIGHER_IS_BETTER" || measurementType === "RATING_1_5") raw = target === 0 ? null : (actual / target) * 100;
  else if (measurementType === "LOWER_IS_BETTER") raw = actual === 0 ? null : (target / actual) * 100;
  if (raw == null) return { achievementPct: null };
  return { achievementPct: Number(Math.min(120, Math.max(0, raw)).toFixed(2)) };
}

async function seedPerformanceAssessments(companyId) {
  const seeded = await seedKraKpi(companyId);
  if (!seeded) return;
  const { kras, template } = seeded;

  const cycle = await prisma.performanceCycle.findFirst({ where: { companyId, code: "FY2026-27" } });
  const employees = await prisma.employee.findMany({ where: { companyId }, orderBy: { id: "asc" }, take: 8 });
  if (employees.length < 8) { console.log("Not enough employees for the performance mock — skipping."); return; }

  // Give employees[6] a second reporting manager so the Reviewer stage has
  // someone real to act on it.
  await prisma.employee.update({ where: { id: employees[6].id }, data: { secondReportingManagerId: employees[0].id } });

  const PLAN = [
    { emp: employees[1], status: "ACCEPTED", chainType: "SELF_MANAGER_HR", fillThrough: 0 },
    { emp: employees[2], status: "SELF_ASSESSMENT", chainType: "SELF_MANAGER_HR", fillThrough: 0 },
    { emp: employees[3], status: "MANAGER_ASSESSMENT", chainType: "SELF_MANAGER_HR", fillThrough: 1 },
    { emp: employees[4], status: "ASSESSMENT_RETURNED", chainType: "SELF_MANAGER_HR", fillThrough: 1 },
    { emp: employees[5], status: "HR_FINALIZATION", chainType: "SELF_MANAGER_HR", fillThrough: 2 },
    { emp: employees[6], status: "REVIEWER_ASSESSMENT", chainType: "SELF_MANAGER_REVIEWER_HR", fillThrough: 2 },
    { emp: employees[7], status: "COMPLETED", chainType: "SELF_MANAGER_HR", fillThrough: 2 },
  ];

  for (const p of PLAN) {
    await buildGoalSet(companyId, cycle, p.emp, template, kras, p);
    console.log(`Goal set for ${p.emp.employeeCode}: ${p.status}`);
  }
}

// ─────────────────────────────────────────────────────────────────────────
// Payroll — live salary (EmployeeSalaryRevision), not legacy SalaryStructure
// ─────────────────────────────────────────────────────────────────────────
async function seedSalaryRevisions(companyId) {
  const existing = await prisma.employeeSalaryRevision.count({ where: { employee: { companyId } } });
  if (existing > 0) {
    console.log(`${existing} EmployeeSalaryRevision rows already exist — skipping.`);
    return;
  }

  const comps = await prisma.salaryComponent.findMany({ where: { companyId, code: { in: ["BASIC", "HRA", "CONVEYANCE", "SPL_ALLOW"] } } });
  const byCode = Object.fromEntries(comps.map((c) => [c.code, c]));
  const employees = await prisma.employee.findMany({ where: { companyId }, include: { jobInfos: { where: { effectiveTo: null } } } });

  let n = 0;
  for (const emp of employees) {
    const base = 28000 + (emp.id % 12) * 2500; // spread of grosses
    const basic = Math.round(base * 0.4);
    const hra = Math.round(base * 0.2);
    const conveyance = 1600;
    const splAllow = base - basic - hra - conveyance;
    const gross = basic + hra + conveyance + splAllow;

    const revision = await prisma.employeeSalaryRevision.create({
      data: { employeeId: emp.id, financialYear: "2026-27", grossSalary: gross, netSalary: Math.round(gross * 0.85), effectiveFrom: emp.jobInfos[0]?.joinDate ?? new Date("2022-01-01") },
    });
    for (const [code, amount] of [["BASIC", basic], ["HRA", hra], ["CONVEYANCE", conveyance], ["SPL_ALLOW", splAllow]]) {
      if (!byCode[code]) continue;
      await prisma.employeeSalaryComponent.create({ data: { salaryRevisionId: revision.id, salaryComponentId: byCode[code].id, amount } });
    }
    n++;
  }
  console.log(`Created live salary (EmployeeSalaryRevision + components) for ${n} employees.`);
}

async function seedSalaryRevisionRequests(companyId) {
  const existing = await prisma.salaryRevisionRequest.count({ where: { companyId } });
  if (existing > 0) {
    console.log(`${existing} SalaryRevisionRequest rows already exist — skipping.`);
    return;
  }
  const employees = await prisma.employee.findMany({ where: { companyId }, take: 3, skip: 8 });
  const defs = [
    { status: "SUBMITTED", type: "ANNUAL_INCREMENT", pct: 8 },
    { status: "PENDING_HR", type: "PROMOTION", pct: 15 },
    { status: "APPROVED", type: "ANNUAL_INCREMENT", pct: 10 },
  ];
  for (let i = 0; i < employees.length && i < defs.length; i++) {
    const emp = employees[i];
    const current = await prisma.employeeSalaryRevision.findFirst({ where: { employeeId: emp.id, effectiveTo: null } });
    const currentGross = current ? Number(current.grossSalary) : 30000;
    const revised = Math.round(currentGross * (1 + defs[i].pct / 100));
    await prisma.salaryRevisionRequest.create({
      data: {
        companyId, employeeId: emp.id, revisionType: defs[i].type, revisionMethod: "PERCENTAGE",
        currentGross, incrementPercent: defs[i].pct, revisedGross: revised,
        effectiveFrom: new Date("2026-11-01"), status: defs[i].status,
        remarks: `Mock ${defs[i].type.toLowerCase().replace("_", " ")} for demo testing.`,
      },
    });
  }
  console.log(`Created ${Math.min(employees.length, defs.length)} SalaryRevisionRequest rows (SUBMITTED / PENDING_HR / APPROVED).`);
}

async function main() {
  await assertDemoDatabase();
  const company = await prisma.company.findUnique({ where: { code: "DEMO" } });
  if (!company) { console.error('No "DEMO" company found.'); process.exit(1); }

  await seedPerformanceAssessments(company.id);
  await seedSalaryRevisions(company.id);
  await seedSalaryRevisionRequests(company.id);

  console.log("Done. NOTE: no PayrollRun was created — see the script header for why (statutory masters not seeded yet).");
}

main()
  .catch((err) => { console.error(err); process.exit(1); })
  .finally(async () => { await prisma.$disconnect(); });
