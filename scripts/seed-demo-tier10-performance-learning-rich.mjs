/**
 * Performance + Learning — tier 10 "rich data" pass for the DEMO company.
 *
 * Earlier tiers left most of these screens with one or two rows each. This
 * tops every Performance and Learning page up to a realistic spread of
 * records in mixed states (draft → pending → approved → completed, passes and
 * fails, gaps and on-target), all linked to the real DEMO employees,
 * departments, designations and the masters seeded before.
 *
 * Performance: cycles (prior CLOSED + next DRAFT), 4 more KRAs × 2 KPIs,
 *   5 more goal templates, ~30 more FY 2026-27 goal sets across every status,
 *   a full FY 2025-26 history of COMPLETED, rated sets, KPI target revisions.
 * Learning: competencies, skills, requirements, employee levels (with gaps),
 *   programs, trainers, venues, mentors, methods, resources, providers,
 *   certifications, question bank, assessments, policies, budgets, induction,
 *   checklists, annual + monthly plans, 12 schedules with nominations,
 *   attendance, feedback, attempts, effectiveness, certificates, history,
 *   costs, training needs, OJT, IDPs, documents, external trainings, and
 *   CREATE/APPROVE audit entries so the Learning Audit Trail has history.
 *
 * SAFETY: refuses to run against anything but a database named "hrmsdemo".
 * Idempotent — every row is matched on a natural key first and only created
 * when missing, so re-running adds nothing.
 *
 *   node scripts/seed-demo-tier10-performance-learning-rich.mjs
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

const C = 1; // DEMO company
const ADMIN_USER = 2;
const HR_USER = 3;
const d = (s) => new Date(`${s}T00:00:00.000Z`);
const created = {};

const [{ db }] = await prisma.$queryRawUnsafe("SELECT DB_NAME() AS db");
if (db !== "hrmsdemo") {
  console.error(`REFUSING TO RUN: connected to "${db}", not "hrmsdemo".`);
  process.exit(1);
}
const company = await prisma.company.findUnique({ where: { id: C } });
if (company?.code !== "DEMO") {
  console.error("REFUSING TO RUN: company 1 is not DEMO.");
  process.exit(1);
}
console.log(`Connected to "${db}" / ${company.name} — seeding.`);

const AUDITED = new Set([
  "TrainingProgram", "TrainingPlan", "TrainingPlanLine", "MonthlyTrainingPlan", "TrainingSchedule",
  "TrainingNeedRequest", "TrainingNomination", "TrainingAttendance", "TrainingFeedback",
  "Assessment", "AssessmentAttempt", "QuestionBank", "TrainingEffectiveness", "TrainingCertificate",
  "TrainingBudget", "TrainingCostItem", "ExternalTraining", "InductionAssignment", "OjtAssignment",
  "TrainingChecklist", "TrainingPolicy", "TrainingDocument", "IndividualDevelopmentPlan",
  "EmployeeCompetency", "EmployeeSkillLevel", "TrainingMentor", "TrainingResource",
  "TrainingProvider", "CertificationMaster",
]);

async function audit(entityType, entityId, action, entityRef, when, after) {
  await prisma.auditLog.create({
    data: {
      companyId: C, entityType, entityId, entityRef: entityRef ? String(entityRef).slice(0, 50) : null, action,
      actorUserId: action === "APPROVE" ? ADMIN_USER : HR_USER, actorSource: "WEB",
      afterJson: after ? JSON.stringify(after) : null, remark: "Demo data",
      createdAt: when ?? new Date(),
    },
  });
}

/** Find by natural key, else create. Returns the row. */
async function ensure(Model, where, data, opts = {}) {
  const key = Model[0].toLowerCase() + Model.slice(1);
  const found = await prisma[key].findFirst({ where });
  if (found) return found;
  const row = await prisma[key].create({ data });
  created[Model] = (created[Model] ?? 0) + 1;
  if (AUDITED.has(Model)) {
    const when = opts.when ?? row.createdAt;
    await audit(Model, row.id, "CREATE", opts.ref, when, opts.snapshot);
    if (opts.approvedAt) await audit(Model, row.id, "APPROVE", opts.ref, opts.approvedAt);
    if (opts.rejectedAt) await audit(Model, row.id, "REJECT", opts.ref, opts.rejectedAt);
  }
  return row;
}

const pick = (arr, i) => arr[i % arr.length];

// ── Reference data ───────────────────────────────────────────────────────

const employees = await prisma.employee.findMany({
  where: { companyId: C, status: "active", NOT: { employeeCode: { in: ["DEMO037", "ZZEMP01"] } } },
  select: { id: true, employeeCode: true, firstName: true, lastName: true, reportingManagerId: true },
  orderBy: { id: "asc" },
});
const empById = new Map(employees.map((e) => [e.id, e]));
const jobs = await prisma.jobInfo.findMany({
  where: { employeeId: { in: employees.map((e) => e.id) } },
  select: { employeeId: true, departmentId: true, designationId: true },
});
const jobOf = new Map(jobs.map((j) => [j.employeeId, j]));
const name = (id) => { const e = empById.get(id); return e ? `${e.firstName} ${e.lastName ?? ""}`.trim() : `#${id}`; };
const deptOf = (id) => jobOf.get(id)?.departmentId ?? null;

const DEPT = { SALES: 1, HR: 2, PROD: 3, ACCTS: 4, QUALITY: 5, IT: 28 };
const levels = await prisma.skillLevel.findMany({ where: { companyId: C }, orderBy: { levelNumber: "asc" } });
const LV = Object.fromEntries(levels.map((l) => [l.levelNumber, l.id])); // 1..4

// ═══════════════════════════════════════════════════════════════════════
// PERFORMANCE
// ═══════════════════════════════════════════════════════════════════════

const cycleCur = await prisma.performanceCycle.findFirst({ where: { companyId: C, code: "FY2026-27" } });
const cyclePrev = await ensure("PerformanceCycle", { companyId: C, code: "FY2025-26" }, {
  companyId: C, code: "FY2025-26", name: "FY 2025-26 Annual Cycle", cycleType: "ANNUAL",
  startDate: d("2025-04-01"), endDate: d("2026-03-31"), goalSettingStart: d("2025-04-01"),
  goalSettingEnd: d("2025-04-30"), status: "CLOSED", chainType: "SELF_MANAGER_HR",
  selfAssessmentDeadlineDays: 7, achievementCapMinPct: 0, achievementCapMaxPct: 120,
});
await ensure("PerformanceCycle", { companyId: C, code: "FY2027-28" }, {
  companyId: C, code: "FY2027-28", name: "FY 2027-28 Annual Cycle", cycleType: "ANNUAL",
  startDate: d("2027-04-01"), endDate: d("2028-03-31"), goalSettingStart: d("2027-04-01"),
  goalSettingEnd: d("2027-04-30"), status: "DRAFT", chainType: "SELF_MANAGER_REVIEWER_HR",
  selfAssessmentDeadlineDays: 10, achievementCapMinPct: 0, achievementCapMaxPct: 120,
});

const NEW_KRAS = [
  { code: "KRA-CUST", name: "Customer Satisfaction", category: "Business",
    description: "Keep key customers satisfied and complaints closed on time", kpis: [
      { code: "KPI-CSAT", name: "Customer Satisfaction Score", measurementType: "RATING_1_5", unit: "Rating", target: 4, weightage: 60, frequency: "QUARTERLY" },
      { code: "KPI-COMPL", name: "Customer Complaints Logged", measurementType: "LOWER_IS_BETTER", unit: "complaints", target: 5, weightage: 40, frequency: "QUARTERLY" },
    ] },
  { code: "KRA-SAFETY", name: "Safety & Compliance", category: "Compliance",
    description: "Zero-harm workplace and clean audit findings", kpis: [
      { code: "KPI-INCID", name: "Reportable Safety Incidents", measurementType: "LOWER_IS_BETTER", unit: "incidents", target: 1, weightage: 50, frequency: "MONTHLY" },
      { code: "KPI-AUDIT", name: "Internal Audit Compliance", measurementType: "HIGHER_IS_BETTER", unit: "%", target: 95, weightage: 50, frequency: "HALF_YEARLY" },
    ] },
  { code: "KRA-COST", name: "Cost Optimisation", category: "Finance",
    description: "Reduce scrap and deliver documented cost savings", kpis: [
      { code: "KPI-SAVE", name: "Cost Savings Delivered", measurementType: "HIGHER_IS_BETTER", unit: "₹ lakh", target: 10, weightage: 50, frequency: "ANNUAL" },
      { code: "KPI-SCRAP", name: "Scrap / Rework Rate", measurementType: "LOWER_IS_BETTER", unit: "%", target: 3, weightage: 50, frequency: "MONTHLY" },
    ] },
  { code: "KRA-LEARN", name: "Learning & Development", category: "Development",
    description: "Build own capability through planned training and certification", kpis: [
      { code: "KPI-TRNHRS", name: "Training Hours Completed", measurementType: "HIGHER_IS_BETTER", unit: "hours", target: 24, weightage: 60, frequency: "ANNUAL" },
      { code: "KPI-CERTS", name: "Certifications Earned", measurementType: "HIGHER_IS_BETTER", unit: "certifications", target: 2, weightage: 40, frequency: "ANNUAL" },
    ] },
];
for (const k of NEW_KRAS) {
  const kra = await ensure("Kra", { companyId: C, code: k.code }, {
    companyId: C, code: k.code, name: k.name, description: k.description, category: k.category,
    defaultWeightage: 25, status: "ACTIVE", effectiveFrom: d("2026-04-01"),
  });
  for (const p of k.kpis) {
    await ensure("Kpi", { companyId: C, code: p.code }, {
      companyId: C, kraId: kra.id, code: p.code, name: p.name, description: p.name,
      measurementType: p.measurementType, unit: p.unit, target: p.target, weightage: p.weightage,
      frequency: p.frequency, dataSource: "Monthly MIS", status: "ACTIVE",
    });
  }
}
const allKras = await prisma.kra.findMany({ where: { companyId: C }, include: { kpis: true } });
const KRA = Object.fromEntries(allKras.map((k) => [k.code, k]));

const TEMPLATES = [
  { code: "GT-SALES", name: "Sales Executive Template", departmentId: DEPT.SALES, status: "ACTIVE",
    description: "Revenue, new logos and customer satisfaction for the sales team",
    kras: [["KRA-SALES", 60], ["KRA-CUST", 40]] },
  { code: "GT-PROD", name: "Production Team Template", departmentId: DEPT.PROD, status: "ACTIVE",
    description: "Quality, safety and cost goals for shop-floor roles",
    kras: [["KRA-QUALITY", 40], ["KRA-SAFETY", 30], ["KRA-COST", 30]] },
  { code: "GT-QA", name: "Quality Assurance Template", departmentId: DEPT.QUALITY, status: "ACTIVE",
    description: "Defect control, audit compliance and certification goals for QA",
    kras: [["KRA-QUALITY", 50], ["KRA-SAFETY", 30], ["KRA-LEARN", 20]] },
  { code: "GT-MGR", name: "People Manager Template", departmentId: null, status: "DRAFT",
    description: "For first-line managers — team health, process and capability",
    kras: [["KRA-PEOPLE", 40], ["KRA-PROCESS", 30], ["KRA-LEARN", 30]] },
  { code: "GT-FY25", name: "FY 2025-26 Standard Template", departmentId: null, status: "INACTIVE",
    description: "Last year's company-wide template, kept for history",
    kras: [["KRA-SALES", 50], ["KRA-QUALITY", 50]] },
];
const TPL = {};
for (const t of TEMPLATES) {
  let tpl = await prisma.goalTemplate.findFirst({ where: { companyId: C, code: t.code } });
  if (!tpl) {
    tpl = await prisma.goalTemplate.create({ data: {
      companyId: C, code: t.code, name: t.name, description: t.description,
      departmentId: t.departmentId, status: t.status, createdByUserId: HR_USER,
    } });
    created.GoalTemplate = (created.GoalTemplate ?? 0) + 1;
    for (const [code, w] of t.kras) {
      const kra = KRA[code];
      const tk = await prisma.goalTemplateKra.create({ data: {
        templateId: tpl.id, kraId: kra.id, weightage: w, kraCode: kra.code, kraName: kra.name, kraCategory: kra.category,
      } });
      for (const kpi of kra.kpis) {
        await prisma.goalTemplateKpi.create({ data: {
          templateKraId: tk.id, kpiId: kpi.id, description: kpi.name, measurementType: kpi.measurementType,
          unit: kpi.unit, target: kpi.target, weightage: kpi.weightage, frequency: kpi.frequency,
        } });
      }
    }
  }
  TPL[t.code] = { ...tpl, kras: t.kras };
}
const stdTpl = await prisma.goalTemplate.findFirst({ where: { companyId: C, code: "GT-STANDARD" } });
TPL["GT-STANDARD"] = { ...stdTpl, kras: [["KRA-SALES", 50], ["KRA-QUALITY", 50]] };

const scales = (await prisma.ratingScale.findMany({ where: { companyId: C, isActive: true } }))
  .map((s) => ({ ...s, minScore: Number(s.minScore), maxScore: Number(s.maxScore) }));

function rawPct(type, target, actual) {
  if (type === "LOWER_IS_BETTER") return actual === 0 ? 120 : (target / actual) * 100;
  return (actual / target) * 100;
}
const cap = (x) => Number(Math.min(Math.max(x, 0), 120).toFixed(2));
function actualFor(type, target, f) {
  if (type === "RATING_1_5") return Math.max(1, Math.min(5, Math.round(target * f * 2) / 2));
  if (type === "LOWER_IS_BETTER") return Number((target / f).toFixed(1));
  return Number((target * f).toFixed(1));
}
const toRating = (pct) => Math.max(1, Math.min(5, Math.round(pct / 22)));

const STAGE_ORDER = ["DRAFT", "PENDING_ACCEPTANCE", "RETURNED", "ACCEPTED", "SELF_ASSESSMENT",
  "MANAGER_ASSESSMENT", "ASSESSMENT_RETURNED", "REVIEWER_ASSESSMENT", "HR_FINALIZATION", "COMPLETED"];
const at = (s) => STAGE_ORDER.indexOf(s);

/**
 * Create one goal set with KRAs/KPIs from a template and fill in every field
 * the given status implies (acceptance, self scores, manager scores, rating).
 */
async function seedGoalSet({ cycle, employeeId, tplCode, status, chainType, factor, year }) {
  const exists = await prisma.employeeGoalSet.findFirst({ where: { companyId: C, employeeId, cycleId: cycle.id } });
  if (exists) return;
  const tpl = TPL[tplCode];
  const y = year; // cycle start year
  const s = at(status);
  const accepted = s >= at("ACCEPTED") && status !== "RETURNED";
  const selfDone = s >= at("MANAGER_ASSESSMENT");
  const mgrDone = s >= at("REVIEWER_ASSESSMENT") || (status === "COMPLETED");
  const revDone = chainType === "SELF_MANAGER_REVIEWER_HR" && s >= at("HR_FINALIZATION");
  const set = await prisma.employeeGoalSet.create({ data: {
    companyId: C, employeeId, cycleId: cycle.id, templateId: tpl.id, status, chainType,
    assignedByUserId: HR_USER,
    submittedAt: s >= at("PENDING_ACCEPTANCE") ? d(`${y}-04-06`) : null,
    acceptedAt: accepted ? d(`${y}-04-12`) : null,
    returnedAt: status === "RETURNED" ? d(`${y}-04-14`) : null,
    employeeRemark: status === "RETURNED" ? "Scrap target of 3% is not achievable on the old press line — please revise to 4%." : null,
    selfAssessmentDueAt: s >= at("SELF_ASSESSMENT") ? d(`${y}-10-20`) : null,
    selfAssessmentSubmittedAt: selfDone ? d(`${y}-10-16`) : null,
    selfAssessmentSkipped: false,
    managerAssessmentSubmittedAt: mgrDone ? d(`${y}-10-24`) : null,
    managerActionByUserId: mgrDone ? 4 : null,
    reviewerAssessmentSubmittedAt: revDone ? d(`${y}-10-28`) : null,
    reviewerActionByUserId: revDone ? ADMIN_USER : null,
    hrFinalizedAt: status === "COMPLETED" ? d(`${y}-11-05`) : null,
    hrFinalizedByUserId: status === "COMPLETED" ? HR_USER : null,
    returnedToStage: status === "ASSESSMENT_RETURNED" ? "SELF_ASSESSMENT" : null,
    returnedByStage: status === "ASSESSMENT_RETURNED" ? "MANAGER_ASSESSMENT" : null,
    returnRemark: status === "ASSESSMENT_RETURNED" ? "Attach the audit report as evidence for the compliance score." : null,
  } });
  let total = 0, wsum = 0;
  let i = 0;
  for (const [code, kraW] of tpl.kras) {
    const kra = KRA[code];
    const gk = await prisma.employeeGoalKra.create({ data: {
      goalSetId: set.id, kraId: kra.id, weightage: kraW, kraCode: kra.code, kraName: kra.name, kraCategory: kra.category,
    } });
    let kraScore = 0;
    for (const kpi of kra.kpis) {
      const f = factor + ((i++ % 3) - 1) * 0.06;
      const target = Number(kpi.target);
      const actual = actualFor(kpi.measurementType, target, f);
      const pct = cap(rawPct(kpi.measurementType, target, actual));
      const w = Number(kpi.weightage);
      const ws = Number(((pct * w) / 100).toFixed(2));
      kraScore += ws;
      await prisma.employeeGoalKpi.create({ data: {
        goalKraId: gk.id, kpiId: kpi.id, description: kpi.name, measurementType: kpi.measurementType,
        unit: kpi.unit, target, weightage: w, frequency: kpi.frequency,
        startDate: cycle.startDate, endDate: cycle.endDate, evidenceRequired: kpi.measurementType !== "RATING_1_5",
        actualValue: selfDone ? actual : null,
        selfRating: selfDone ? toRating(pct) : null,
        employeeComments: selfDone ? pick(["Achieved through weekly reviews with the team.", "Shortfall due to the July machine breakdown.", "Exceeded after the new customer onboarding.", "On track; evidence uploaded to the shared drive."], i) : null,
        achievementPct: mgrDone ? pct : null,
        weightedScore: mgrDone ? ws : null,
        managerRating: mgrDone ? toRating(pct) : null,
        managerComments: mgrDone ? pick(["Agree with self-assessment.", "Good effort, consistent delivery.", "Needs to improve follow-through next cycle.", "Strong result, verified against MIS."], i) : null,
        reviewerRating: revDone ? toRating(pct) : null,
        reviewerComments: revDone ? "Reviewed — consistent with department results." : null,
      } });
    }
    total += kraScore * kraW; wsum += kraW;
  }
  if (mgrDone) {
    const overall = Number((total / wsum).toFixed(2));
    const band = scales.find((b) => overall >= b.minScore && overall <= b.maxScore);
    await prisma.employeeGoalSet.update({ where: { id: set.id }, data: {
      overallAchievementPct: overall, overallScore: overall,
      ratingScaleId: status === "COMPLETED" ? band?.id ?? null : null,
    } });
  }
  created.EmployeeGoalSet = (created.EmployeeGoalSet ?? 0) + 1;
}

const tplForDept = (id) => ({ [DEPT.SALES]: "GT-SALES", [DEPT.PROD]: "GT-PROD", [DEPT.QUALITY]: "GT-QA" }[deptOf(id)] ?? "GT-STANDARD");
const CUR_PLAN = [
  [1, "ACCEPTED", 1.0], [9, "PENDING_ACCEPTANCE", 1.0], [10, "DRAFT", 1.0], [12, "RETURNED", 1.0],
  [13, "SELF_ASSESSMENT", 1.0], [14, "MANAGER_ASSESSMENT", 0.92], [15, "MANAGER_ASSESSMENT", 1.05],
  [16, "HR_FINALIZATION", 0.97], [17, "COMPLETED", 1.02], [18, "COMPLETED", 0.8], [19, "REVIEWER_ASSESSMENT", 1.08],
  [20, "SELF_ASSESSMENT", 1.0], [21, "PENDING_ACCEPTANCE", 1.0], [22, "ACCEPTED", 1.0], [23, "HR_FINALIZATION", 0.88],
  [24, "COMPLETED", 1.12], [25, "SELF_ASSESSMENT", 1.0], [26, "COMPLETED", 0.55], [27, "PENDING_ACCEPTANCE", 1.0],
  [28, "MANAGER_ASSESSMENT", 0.9], [1059, "ASSESSMENT_RETURNED", 0.85], [1060, "ACCEPTED", 1.0],
  [1061, "ACCEPTED", 1.0], [1062, "SELF_ASSESSMENT", 1.0], [1063, "MANAGER_ASSESSMENT", 0.95],
  [1064, "COMPLETED", 0.75], [1065, "HR_FINALIZATION", 1.04], [1066, "PENDING_ACCEPTANCE", 1.0],
  [1070, "SELF_ASSESSMENT", 1.0], [1071, "MANAGER_ASSESSMENT", 1.1], [1072, "COMPLETED", 0.98],
];
for (const [employeeId, status, factor] of CUR_PLAN) {
  if (!empById.has(employeeId)) continue;
  await seedGoalSet({
    cycle: cycleCur, employeeId, tplCode: tplForDept(employeeId), status, factor, year: 2026,
    chainType: status === "REVIEWER_ASSESSMENT" ? "SELF_MANAGER_REVIEWER_HR" : "SELF_MANAGER_HR",
  });
}
// Prior year — everyone who was here then has a finished, rated set.
const PREV_FACTORS = [1.1, 0.95, 0.82, 1.03, 0.7, 1.15, 0.9, 0.62, 1.0, 0.86, 1.07, 0.78, 0.97, 1.12, 0.45, 0.93];
let pi = 0;
for (const e of employees.filter((x) => x.id <= 28)) {
  await seedGoalSet({ cycle: cyclePrev, employeeId: e.id, tplCode: "GT-FY25", status: "COMPLETED",
    chainType: "SELF_MANAGER_HR", factor: pick(PREV_FACTORS, pi++), year: 2025 });
}

// KPI target revisions on sets still before self-assessment submission.
if ((await prisma.kpiRevision.count()) === 0) {
  const openSets = await prisma.employeeGoalSet.findMany({
    where: { companyId: C, cycleId: cycleCur.id, status: { in: ["ACCEPTED", "SELF_ASSESSMENT"] } },
    include: { kras: { include: { kpis: true } } }, take: 7, orderBy: { id: "asc" },
  });
  const REV = [
    ["pending", "Plant shutdown in Dec cuts available production days by 12."],
    ["approved", "Key customer's order deferred to next FY — target re-based."],
    ["rejected", "Request lacks supporting data; keep the original target."],
    ["pending", "New product line moved to this team mid-year."],
    ["approved", "Territory split with the new sales hire from August."],
    ["pending", "Audit scope widened to two more cells."],
    ["rejected", "Shortfall is execution, not target setting."],
  ];
  for (const [i, set] of openSets.entries()) {
    const kpi = set.kras[0]?.kpis[0];
    if (!kpi) continue;
    const [status, reason] = REV[i];
    const orig = Number(kpi.target);
    await prisma.kpiRevision.create({ data: {
      goalKpiId: kpi.id, originalTarget: orig, revisedTarget: Number((orig * (kpi.measurementType === "LOWER_IS_BETTER" ? 1.2 : 0.85)).toFixed(1)),
      revisionDate: d("2026-09-15"), reason, status, requestedByUserId: 4,
      approvedByUserId: status !== "pending" ? HR_USER : null, approvedAt: status !== "pending" ? d("2026-09-22") : null,
      rejectionReason: status === "rejected" ? "Not supported by department MIS." : null,
    } });
    // Approving a revision moves the KPI target (same as the approve route).
    if (status === "approved") await prisma.employeeGoalKpi.update({ where: { id: kpi.id }, data: { target: Number((orig * (kpi.measurementType === "LOWER_IS_BETTER" ? 1.2 : 0.85)).toFixed(1)) } });
    created.KpiRevision = (created.KpiRevision ?? 0) + 1;
  }
}

// ═══════════════════════════════════════════════════════════════════════
// LEARNING — masters
// ═══════════════════════════════════════════════════════════════════════

const COMPETENCIES = [
  ["COMP-COMM", "Effective Communication", "Behavioural", "Clear written and verbal communication with peers and customers."],
  ["COMP-PROB", "Problem Solving", "Behavioural", "Root-cause thinking using 5-Why and fishbone."],
  ["COMP-QMS", "Quality Management Systems", "Functional", "ISO 9001 / IATF clauses applied on the shop floor."],
  ["COMP-SAFE", "Safety Awareness", "Functional", "Hazard identification, PPE and safe work permits."],
  ["COMP-MACH", "Machine Operation", "Technical", "Set-up, operation and first-level maintenance of CNC and press machines."],
  ["COMP-CUST", "Customer Focus", "Behavioural", "Understanding and acting on customer needs."],
  ["COMP-DIGI", "Digital Literacy", "Technical", "Confident use of ERP, spreadsheets and collaboration tools."],
];
const COMP = { "COMP-LEAD": await prisma.competency.findFirst({ where: { companyId: C, code: "COMP-LEAD" } }) };
for (const [code, nm, category, description] of COMPETENCIES) {
  COMP[code] = await ensure("Competency", { companyId: C, code }, { companyId: C, code, name: nm, category, type: category === "Technical" ? "TECHNICAL" : "CORE", description });
}
const SKILLS = [
  ["SK-CNC", "CNC Machine Operation", "Technical"], ["SK-GDT", "GD&T Drawing Reading", "Technical"],
  ["SK-5S", "5S & Kaizen", "Process"], ["SK-SPC", "Statistical Process Control", "Quality"],
  ["SK-ERP", "ERP / SAP Usage", "Digital"], ["SK-NEG", "Negotiation", "Soft Skill"],
  ["SK-PRES", "Presentation Skills", "Soft Skill"], ["SK-FIRE", "Fire Safety & First Aid", "Safety"],
];
const SK = { "SK-EXCEL": await prisma.skill.findFirst({ where: { companyId: C, code: "SK-EXCEL" } }) };
for (const [code, nm, category] of SKILLS) {
  SK[code] = await ensure("Skill", { companyId: C, code }, { companyId: C, code, name: nm, category, description: `${nm} — assessed on the 4-level scale.` });
}
await ensure("SkillLevel", { companyId: C, levelNumber: 5 }, { companyId: C, levelNumber: 5, name: "Master / Trainer", description: "Can train and certify others.", color: "#7c3aed" });

const COMP_REQ = [
  ["COMP-COMM", DEPT.SALES, "Sales Executive", 3], ["COMP-CUST", DEPT.SALES, "Sales Executive", 3],
  ["COMP-MACH", DEPT.PROD, "Operator", 2], ["COMP-SAFE", DEPT.PROD, "Operator", 3],
  ["COMP-QMS", DEPT.QUALITY, "Quality Inspector", 3], ["COMP-PROB", DEPT.QUALITY, "Quality Engineer", 3],
  ["COMP-DIGI", DEPT.ACCTS, "Accountant", 3], ["COMP-COMM", DEPT.HR, "HR Executive", 3],
  ["COMP-DIGI", DEPT.IT, "Systems Engineer", 4], ["COMP-LEAD", DEPT.PROD, "Shift Incharge", 3],
];
for (const [code, departmentId, jobRole, lvl] of COMP_REQ) {
  // jobRole left null: a role-scoped requirement only matches JobInfo.jobTitle, which is
  // blank for demo employees — department scope makes the gaps show in Skill Matrix.
  void jobRole;
  await ensure("CompetencyRequirement", { companyId: C, competencyId: COMP[code].id, departmentId },
    { companyId: C, competencyId: COMP[code].id, departmentId, jobRole: null, requiredLevelId: LV[lvl] });
}
const SKILL_REQ = [
  ["SK-CNC", DEPT.PROD, "Operator", 2], ["SK-5S", DEPT.PROD, "Operator", 2], ["SK-FIRE", DEPT.PROD, "Operator", 2],
  ["SK-SPC", DEPT.QUALITY, "Quality Engineer", 3], ["SK-GDT", DEPT.QUALITY, "Quality Inspector", 3],
  ["SK-NEG", DEPT.SALES, "Sales Executive", 3], ["SK-PRES", DEPT.SALES, "Sales Executive", 3],
  ["SK-ERP", DEPT.ACCTS, "Accountant", 3], ["SK-EXCEL", DEPT.ACCTS, "Accountant", 3], ["SK-ERP", DEPT.IT, "Systems Engineer", 4],
];
for (const [code, departmentId, jobRole, lvl] of SKILL_REQ) {
  void jobRole;
  await ensure("SkillRequirement", { companyId: C, skillId: SK[code].id, departmentId },
    { companyId: C, skillId: SK[code].id, departmentId, jobRole: null, requiredLevelId: LV[lvl] });
}

// Employee levels per department — some on target, some with a 1-2 level gap.
const DEPT_COMPS = {
  [DEPT.SALES]: [["COMP-COMM", "COMP-CUST"], ["SK-NEG", "SK-PRES"]],
  [DEPT.HR]: [["COMP-COMM", "COMP-LEAD"], ["SK-EXCEL", "SK-PRES"]],
  [DEPT.PROD]: [["COMP-MACH", "COMP-SAFE"], ["SK-CNC", "SK-5S", "SK-FIRE"]],
  [DEPT.ACCTS]: [["COMP-DIGI", "COMP-PROB"], ["SK-ERP", "SK-EXCEL"]],
  [DEPT.QUALITY]: [["COMP-QMS", "COMP-PROB"], ["SK-SPC", "SK-GDT"]],
  [DEPT.IT]: [["COMP-DIGI", "COMP-PROB"], ["SK-ERP", "SK-EXCEL"]],
};
let li = 0;
for (const e of employees) {
  const set = DEPT_COMPS[deptOf(e.id)] ?? [["COMP-COMM", "COMP-SAFE"], ["SK-5S", "SK-FIRE"]];
  for (const code of set[0]) {
    const cur = pick([1, 2, 3, 2, 4, 1, 3, 2], li++);
    await ensure("EmployeeCompetency", { companyId: C, employeeId: e.id, competencyId: COMP[code].id },
      { companyId: C, employeeId: e.id, competencyId: COMP[code].id, currentLevelId: LV[cur], targetLevelId: LV[Math.min(4, cur + 1)] });
  }
  for (const code of set[1]) {
    const cur = pick([2, 1, 3, 2, 4, 3, 1], li++);
    await ensure("EmployeeSkillLevel", { companyId: C, employeeId: e.id, skillId: SK[code].id },
      { companyId: C, employeeId: e.id, skillId: SK[code].id, currentLevelId: LV[cur], targetLevelId: LV[Math.min(4, cur + 1)] });
  }
}

// Programs
const PROGRAMS = [
  ["TP-002", "Fire Safety & First Aid", "SAFETY", "INTERNAL", "CLASSROOM", 6, "HOURS", true, true, true, 12, "YEARLY", 18000, "COMP-SAFE", "SK-FIRE", "All shop-floor and office staff"],
  ["TP-003", "5S & Kaizen Fundamentals", "TECHNICAL", "INTERNAL", "WORKSHOP", 1, "DAYS", false, true, false, null, null, 12000, "COMP-PROB", "SK-5S", "Production and stores teams"],
  ["TP-004", "CNC Machine Operation — Level 2", "TECHNICAL", "INTERNAL", "OJT", 5, "DAYS", false, true, true, 24, null, 25000, "COMP-MACH", "SK-CNC", "Operators with 6+ months on CNC"],
  ["TP-005", "GD&T Drawing Reading", "FUNCTIONAL", "INTERNAL", "CLASSROOM", 2, "DAYS", false, true, false, null, null, 16000, "COMP-QMS", "SK-GDT", "Quality inspectors and NPD engineers"],
  ["TP-006", "SPC for Quality Engineers", "FUNCTIONAL", "EXTERNAL", "WORKSHOP", 2, "DAYS", false, true, true, 36, null, 40000, "COMP-QMS", "SK-SPC", "Quality engineers"],
  ["TP-007", "Effective Business Communication", "BEHAVIORAL", "INTERNAL", "CLASSROOM", 8, "HOURS", false, false, false, null, null, 10000, "COMP-COMM", "SK-PRES", "Executives and team leads"],
  ["TP-008", "First-Time Manager Programme", "LEADERSHIP", "EXTERNAL", "SEMINAR", 3, "DAYS", false, true, true, null, null, 60000, "COMP-LEAD", null, "Newly promoted managers and shift incharges"],
  ["TP-009", "POSH Awareness", "COMPLIANCE", "INTERNAL", "ONLINE", 2, "HOURS", true, true, true, 12, "YEARLY", 0, null, null, "All employees"],
  ["TP-010", "Advanced Excel for Business", "TECHNICAL", "INTERNAL", "ONLINE", 6, "HOURS", false, true, false, null, null, 5000, "COMP-DIGI", "SK-EXCEL", "Accounts, HR and sales coordinators"],
  ["TP-011", "Customer Negotiation Skills", "BEHAVIORAL", "EXTERNAL", "WORKSHOP", 1, "DAYS", false, false, false, null, null, 22000, "COMP-CUST", "SK-NEG", "Sales team"],
  ["TP-012", "ISO 9001 Internal Auditor", "COMPLIANCE", "EXTERNAL", "CLASSROOM", 3, "DAYS", false, true, true, 36, null, 45000, "COMP-QMS", null, "QA and process owners"],
];
const PROG = { "TP-001": await prisma.trainingProgram.findFirst({ where: { companyId: C, code: "TP-001" } }) };
for (const [code, nm, category, type, method, duration, durationUnit, isMandatory, assessmentRequired, certificationRequired, validityMonths, refresherFrequency, estimatedCost, comp, skill, targetAudience] of PROGRAMS) {
  PROG[code] = await ensure("TrainingProgram", { companyId: C, code }, {
    companyId: C, code, name: nm, category, type, method, duration, durationUnit, isMandatory,
    assessmentRequired, certificationRequired, validityMonths, refresherFrequency, estimatedCost,
    competencyId: comp ? COMP[comp].id : null, skillId: skill ? SK[skill].id : null, targetAudience,
    objective: `Build working capability in ${nm.toLowerCase()}.`,
    learningOutcome: `Participants apply ${nm.toLowerCase()} on the job within 30 days.`,
  }, { ref: code, when: d("2026-07-01") });
}

const TRAINERS = [
  { name: "Senthil Kumar", employeeId: 14, isExternal: false, expertise: "CNC Operation, Machine Set-up", rating: 4.4, experienceYears: 11, email: "senthil.k@demo-hrms.test", phone: "9876500041" },
  { name: "Kavitha Menon", employeeId: 12, isExternal: false, expertise: "Quality Systems, SPC, GD&T", rating: 4.6, experienceYears: 9, email: "kavitha.m@demo-hrms.test", phone: "9876500042" },
  { name: "Meena Raman", employeeId: 15, isExternal: false, expertise: "Excel, ERP, Reporting", rating: 4.2, experienceYears: 7, email: "meena.r@demo-hrms.test", phone: "9876500043" },
  { name: "Dr. Ashok Varadan", isExternal: true, vendor: "LeadForward Academy", commercialRate: 35000, contractDetails: "Per-day fee incl. material; travel billed at actuals.", expertise: "Leadership, Coaching", certifications: "ICF PCC", rating: 4.7, experienceYears: 18, email: "ashok@leadforwardacademy.example.com", phone: "9876500044" },
  { name: "Farah Siddiqui", isExternal: true, vendor: "QualityFirst Institute", commercialRate: 20000, contractDetails: "Per-day fee; certification exam billed separately.", expertise: "ISO 9001, Internal Audit, SPC", certifications: "IRCA Lead Auditor", rating: 4.5, experienceYears: 14, email: "farah@qualityfirst.example.com", phone: "9876500045" },
  { name: "Ravi Prasad", isExternal: true, vendor: "SafeWork Consultants", commercialRate: 12000, contractDetails: "Per-session fee.", expertise: "Fire Safety, First Aid, POSH", certifications: "NEBOSH IGC, St John First Aid", rating: 4.3, experienceYears: 10, email: "ravi@safeworkconsultants.example.com", phone: "9876500046" },
];
const TR = { rohit: await prisma.trainer.findFirst({ where: { companyId: C, name: "Rohit Mehta" } }), priya: await prisma.trainer.findFirst({ where: { companyId: C, name: "Priya Nair" } }) };
for (const t of TRAINERS) TR[t.name] = await ensure("Trainer", { companyId: C, name: t.name }, { companyId: C, ...t });

const VENUES = [
  ["Plant 1 Training Centre", 30, "Plant 1 — Ambattur", "Ground Floor", "Admin Block", "Projector, PA system, 30 chairs, whiteboard"],
  ["Shop Floor Bay 3 (OJT)", 8, "Plant 1 — Ambattur", "Ground Floor", "Machine Shop", "CNC VMC-3, demo fixtures, safety barriers"],
  ["Board Room", 12, "Head Office", "3rd Floor", "Main Building", "85\" display, video-conference kit"],
  ["Online — MS Teams", 100, "Virtual", null, null, "Teams licence, breakout rooms, recording"],
];
const VEN = { hall: await prisma.trainingVenue.findFirst({ where: { companyId: C, name: "Conference Hall A" } }), roomB: await prisma.trainingVenue.findFirst({ where: { companyId: C, name: "Training Room B" } }) };
for (const [nm, capacity, location, floor, building, equipment] of VENUES) {
  VEN[nm] = await ensure("TrainingVenue", { companyId: C, name: nm }, { companyId: C, name: nm, capacity, location, floor, building, equipment });
}

const MENTORS = [
  [14, "Senthil Kumar", "SME", "CNC set-up and first-piece approval", "[1061,1062,1063]", "2026-08-01", "2027-01-31", "Operators run VMC set-ups unassisted."],
  [12, "Kavitha Menon", "Coach", "Quality inspection, SPC charts", "[18,19]", "2026-09-01", "2027-02-28", "Inspectors own SPC charts for their cells."],
  [6, "Suresh Iyer", "Buddy", "Purchase process and vendor onboarding", "[1057,1058]", "2026-10-15", "2026-12-15", "New joiners raise POs independently."],
  [1, "Arun Kumar", "Coach", "Sales leadership, key accounts", "[5,9]", "2026-07-01", "2027-03-31", "Ready to own a key-account portfolio."],
  [21, "Lakshmi Rao", "SME", "ERP and IT systems", "[22,23]", "2026-09-15", "2026-12-31", "Team handles L1 ERP tickets."],
];
for (const [employeeId, nm, role, expertise, assignedToIds, s, e, expectedOutcome] of MENTORS) {
  await ensure("TrainingMentor", { companyId: C, name: nm }, { companyId: C, employeeId, name: nm, role, expertise, assignedToIds, startDate: d(s), endDate: d(e), expectedOutcome, email: `${nm.split(" ")[0].toLowerCase()}@demo-hrms.test` });
}

const METHODS = [
  ["OJT", "On the Job", "Hands-on training at the workstation under a mentor.", "INTERNAL", "OFFLINE"],
  ["ELRN", "Self-paced e-Learning", "Recorded modules with an end quiz.", "INTERNAL", "ONLINE"],
  ["SEMNR", "Seminar", "Expert talk followed by Q&A.", "EXTERNAL", "OFFLINE"],
  ["SIM", "Simulation / Demo", "Machine or process simulation in a safe set-up.", "INTERNAL", "OFFLINE"],
  ["WBNR", "Webinar", "Vendor-run live online session.", "EXTERNAL", "ONLINE"],
];
for (const [code, nm, description, delivery, mode] of METHODS) {
  await ensure("TrainingMethod", { companyId: C, code }, { companyId: C, code, name: nm, description, delivery, mode });
}

const RESOURCES = [
  ["Projector #2", "PROJECTOR", VEN["Plant 1 Training Centre"].id, "PRJ-2025-07", 1, "AVAILABLE"],
  ["Portable PA System", "AUDIO", VEN["Plant 1 Training Centre"].id, "PA-2023-02", 1, "BOOKED"],
  ["First-Aid Training Mannequin", "EQUIPMENT", VEN.hall.id, "CPR-MNQ-01", 2, "AVAILABLE"],
  ["Fire Extinguisher Demo Kit", "EQUIPMENT", VEN.hall.id, "FX-DEMO-04", 4, "AVAILABLE"],
  ["Vernier & Gauge Set", "TOOL", VEN["Shop Floor Bay 3 (OJT)"].id, "QC-GAUGE-11", 6, "BOOKED"],
  ["Video-Conference Camera", "AV", VEN["Board Room"].id, "VC-CAM-02", 1, "AVAILABLE"],
];
for (const [nm, resourceType, venueId, serialNumber, quantity, status] of RESOURCES) {
  await ensure("TrainingResource", { companyId: C, name: nm }, { companyId: C, name: nm, resourceType, venueId, serialNumber, quantity, status });
}

const PROVIDERS = [
  ["QualityFirst Institute", "Farah Siddiqui", "training@qualityfirst.example.com", "9876500051", "https://qualityfirst.example.com", "Quality, ISO, Internal Audit", 4.5, "Chennai"],
  ["TechSkill CNC Academy", "Manoj Pillai", "info@techskillcnc.example.com", "9876500052", "https://techskillcnc.example.com", "CNC, Machining, Tooling", 4.1, "Coimbatore"],
  ["NetLearn Online", "Support Desk", "support@netlearn.example.com", "9876500053", "https://netlearn.example.com", "Excel, ERP, Digital", 3.9, "Online"],
  ["Lumina Soft Skills", "Rekha Iyer", "rekha@luminasoftskills.example.com", "9876500054", null, "Communication, Negotiation, Presentation", 4.4, "Bengaluru"],
];
const PRV = { safework: await prisma.trainingProvider.findFirst({ where: { companyId: C, name: "SafeWork Consultants" } }), lead: await prisma.trainingProvider.findFirst({ where: { companyId: C, name: "LeadForward Academy" } }) };
for (const [nm, contactName, email, phone, website, categories, rating, address] of PROVIDERS) {
  PRV[nm] = await ensure("TrainingProvider", { companyId: C, name: nm }, { companyId: C, name: nm, contactName, email, phone, website, categories, rating, address });
}

const CERTS = [
  ["ISO 9001 Internal Auditor", "QualityFirst Institute", 36, "Quality", false, "Qualifies the holder to audit QMS processes internally."],
  ["CNC Operator — Level 2", "TechSkill CNC Academy", 24, "Technical", false, "Independent set-up and operation of 3-axis VMC."],
  ["POSH Awareness", "Internal — HR", 12, "Compliance", true, "Annual mandatory awareness on prevention of sexual harassment."],
  ["Fire Warden", "SafeWork Consultants", 24, "Safety", true, "Designated fire warden per floor / shift."],
  ["Six Sigma Yellow Belt", "QualityFirst Institute", null, "Quality", false, "Basic DMAIC problem-solving."],
];
for (const [nm, issuingBody, validityMonths, category, isMandatory, description] of CERTS) {
  await ensure("CertificationMaster", { companyId: C, name: nm }, { companyId: C, name: nm, issuingBody, validityMonths, category, isMandatory, description });
}

// Checklists
const CHECKLISTS = [
  ["Post-Training Closure Checklist", "POST", ["Attendance uploaded", "Feedback forms collected", "Assessment scores entered", "Certificates issued to passers", "Trainer invoice received"]],
  ["OJT Sign-off Checklist", "GENERAL", ["Safety briefing completed", "Machine set-up demonstrated", "Trainee ran first piece under supervision", "First-piece approved by QA", "Mentor sign-off"]],
  ["External Training Pre-requisites", "PRE", ["Manager approval on file", "PO raised", "Travel and stay booked", "Bond / agreement signed if cost > ₹25,000"]],
];
const CL = { pre: await prisma.trainingChecklist.findFirst({ where: { companyId: C, name: "Pre-Training Logistics Checklist" } }) };
for (const [nm, checklistType, items] of CHECKLISTS) {
  const existing = await prisma.trainingChecklist.findFirst({ where: { companyId: C, name: nm } });
  CL[nm] = existing ?? await ensure("TrainingChecklist", { companyId: C, name: nm }, { companyId: C, name: nm, checklistType });
  if (!existing) for (const [i, label] of items.entries()) {
    await prisma.trainingChecklistItem.create({ data: { checklistId: CL[nm].id, label, sortOrder: i + 1, isMandatory: i < 3 } });
  }
}

// Question bank + assessments
const QB = [
  { group: "Fire Safety — Knowledge Check", program: "TP-002", comp: "COMP-SAFE", skill: "SK-FIRE", passMark: 70, durationMinutes: 20, qs: [
    ["Which extinguisher is used on an electrical fire?", "MCQ", ["Water", "CO2", "Foam", "Sand only"], "CO2", 2, "EASY"],
    ["The PASS technique stands for Pull, Aim, Squeeze, Sweep.", "TRUE_FALSE", ["True", "False"], "True", 1, "EASY"],
    ["What is the first action on discovering a fire?", "MCQ", ["Raise the alarm", "Collect belongings", "Use the lift", "Call a friend"], "Raise the alarm", 2, "EASY"],
    ["Compression to breath ratio for adult CPR is…", "MCQ", ["15:2", "30:2", "5:1", "10:1"], "30:2", 2, "MEDIUM"],
    ["Describe how to treat a minor burn.", "SHORT_ANSWER", null, null, 3, "MEDIUM"],
  ] },
  { group: "CNC Level 2 — Practical Theory", program: "TP-004", comp: "COMP-MACH", skill: "SK-CNC", passMark: 75, durationMinutes: 30, qs: [
    ["G00 in a CNC program means…", "MCQ", ["Linear feed", "Rapid positioning", "Dwell", "Spindle stop"], "Rapid positioning", 2, "EASY"],
    ["Tool length offset is set using the G43 code.", "TRUE_FALSE", ["True", "False"], "True", 1, "MEDIUM"],
    ["Which code stops the spindle?", "MCQ", ["M03", "M04", "M05", "M30"], "M05", 2, "EASY"],
    ["Work offset G54 is stored relative to…", "MCQ", ["Machine zero", "Tool tip", "Part top", "Chuck face"], "Machine zero", 2, "HARD"],
    ["List the checks before first-piece machining.", "SHORT_ANSWER", null, null, 3, "MEDIUM"],
  ] },
  { group: "Communication Skills — Self Check", program: "TP-007", comp: "COMP-COMM", skill: "SK-PRES", passMark: 60, durationMinutes: 15, qs: [
    ["Active listening includes paraphrasing what you heard.", "TRUE_FALSE", ["True", "False"], "True", 1, "EASY"],
    ["The best structure for a status email is…", "MCQ", ["Long background first", "Summary, details, next steps", "Only attachments", "Random order"], "Summary, details, next steps", 2, "EASY"],
    ["Rate your confidence presenting to senior leadership.", "RATING", ["1", "2", "3", "4", "5"], null, 5, "EASY"],
    ["Write one way to handle an angry customer call.", "SHORT_ANSWER", null, null, 3, "MEDIUM"],
  ] },
];
const QGROUP = {};
for (const g of QB) {
  let grp = await prisma.questionBankGroup.findFirst({ where: { companyId: C, name: g.group } });
  if (!grp) {
    grp = await prisma.questionBankGroup.create({ data: {
      companyId: C, name: g.group, description: `Question pool for ${PROG[g.program].name}.`, passMark: g.passMark,
      durationMinutes: g.durationMinutes, randomQuestions: false, negativeMarking: false,
      competencyId: COMP[g.comp].id, skillId: SK[g.skill].id, trainingProgramId: PROG[g.program].id,
    } });
    created.QuestionBankGroup = (created.QuestionBankGroup ?? 0) + 1;
  }
  const ids = [];
  for (const [question, questionType, options, correctAnswer, maxScore, difficulty] of g.qs) {
    const q = await ensure("QuestionBank", { companyId: C, question }, {
      companyId: C, groupId: grp.id, question, questionType, options: options ? JSON.stringify(options) : null,
      correctAnswer, maxScore, difficulty, competencyId: COMP[g.comp].id, skillId: SK[g.skill].id,
      category: PROG[g.program].category, topic: PROG[g.program].name,
    }, { ref: `Q: ${question.slice(0, 30)}` });
    ids.push(q.id);
  }
  QGROUP[g.program] = { grp, ids, qs: g.qs, passMark: g.passMark };
}

// Policies + budgets
const POLICIES = [
  { name: "Mandatory Compliance Training Policy", policyNumber: "L&D-POL-002", version: "1.0", minAttendancePercent: 100, assessmentRequired: true, feedbackRequired: true, nominationCutoffDays: 3, mandatoryTrainingGraceDays: 30, minTrainingHoursPerYear: 8, approvalStatus: "APPROVED", approvedAt: d("2026-04-10"), effectiveFrom: d("2026-04-01"), applicableGroup: "All employees",
    eligibilityRules: "Applies to every employee from the date of joining.", refresherRules: "Fire Safety and POSH refreshers every 12 months.", hrResponsibilities: "HR schedules sessions and tracks overdue employees monthly." },
  { name: "External Training & Reimbursement Policy", policyNumber: "L&D-POL-003", version: "0.9", minAttendancePercent: 90, assessmentRequired: false, feedbackRequired: true, nominationCutoffDays: 14, externalBudgetCap: 75000, minTrainingHoursPerYear: 0, approvalStatus: "DRAFT", effectiveFrom: d("2027-01-01"), applicableGroup: "Staff — Grade E1 and above",
    reimbursementRules: "Course fee paid by company; travel per travel policy.", cancellationRules: "No-show without approval: fee recovered from salary.", employeeObligations: "Service bond of 12 months for courses above ₹50,000.", externalTrainingRules: "Needs HOD + HR approval and an approved vendor." },
];
// isActive:false — the app enforces only the newest *active* policy (ignores approvalStatus/dates),
// so these stay inactive to keep "Learning & Development Policy 2026" in force.
for (const p of POLICIES) await ensure("TrainingPolicy", { companyId: C, name: p.name }, { companyId: C, ...p, isActive: false, approvedByUserId: p.approvedAt ? ADMIN_USER : null }, { ref: p.policyNumber, approvedAt: p.approvedAt });

const BUDGETS = [
  ["2026-27", DEPT.PROD, "Technical", 350000, 320000, 142500], ["2026-27", DEPT.QUALITY, "Quality", 220000, 220000, 96000],
  ["2026-27", DEPT.SALES, "Behavioural", 180000, 150000, 44000], ["2026-27", DEPT.HR, "Compliance", 90000, 90000, 18000],
  ["2026-27", DEPT.IT, "Digital", 120000, 100000, 15000], ["2026-27", null, "Leadership", 400000, 350000, 180000],
  ["2025-26", DEPT.PROD, "Technical", 300000, 300000, 287000], ["2025-26", null, "Compliance", 150000, 150000, 149000],
];
for (const [year, departmentId, category, allocatedAmount, approvedAmount, utilizedAmount] of BUDGETS) {
  await ensure("TrainingBudget", { companyId: C, year, departmentId, category },
    { companyId: C, year, departmentId, category, allocatedAmount, approvedAmount, utilizedAmount }, { ref: `${year} ${category}` });
}

// Induction
const INDUCTIONS = [
  ["Production Shop-floor Induction", DEPT.PROD, 5, ["Plant tour & safety zones", "PPE issue and usage", "Machine basics & LOTO", "Quality basics — first-piece approval", "5S on the line"]],
  ["Sales Onboarding", DEPT.SALES, 4, ["Product portfolio", "Key accounts walk-through", "CRM & quotation process", "Pricing approval matrix"]],
  ["Quality Lab Induction", DEPT.QUALITY, 3, ["Lab instruments & calibration", "Inspection standards", "NCR / CAPA process"]],
];
const IND = { "New Joiner Induction": await prisma.inductionProgram.findFirst({ where: { companyId: C, name: "New Joiner Induction" } }) };
for (const [nm, departmentId, durationDays, topics] of INDUCTIONS) {
  IND[nm] = await ensure("InductionProgram", { companyId: C, name: nm }, {
    companyId: C, name: nm, departmentId, durationDays, description: `${durationDays}-day induction for new ${nm.split(" ")[0].toLowerCase()} joiners.`,
    topicsJson: JSON.stringify(topics.map((t, i) => ({ day: i + 1, topic: t }))),
  });
}
const IND_ASSIGN = [
  [1057, "Production Shop-floor Induction", "2026-10-20", "2026-10-25", "COMPLETED"], [1058, "Production Shop-floor Induction", "2026-10-20", "2026-10-25", "COMPLETED"],
  [1061, "Production Shop-floor Induction", "2026-11-03", "2026-11-08", "IN_PROGRESS"], [1062, "Production Shop-floor Induction", "2026-11-03", "2026-11-08", "IN_PROGRESS"],
  [1075, "Production Shop-floor Induction", "2026-11-12", "2026-11-17", "PENDING"], [1076, "Quality Lab Induction", "2026-11-12", "2026-11-15", "PENDING"],
  [1059, "New Joiner Induction", "2026-09-01", "2026-09-04", "COMPLETED"], [1060, "New Joiner Induction", "2026-09-01", "2026-09-04", "COMPLETED"],
  [1077, "Sales Onboarding", "2026-10-01", "2026-10-05", "CANCELLED"], [1078, "New Joiner Induction", "2026-11-10", "2026-11-13", "IN_PROGRESS"],
];
for (const [employeeId, prog, s, t, status] of IND_ASSIGN) {
  const p = IND[prog];
  const topics = p.topicsJson ? JSON.parse(p.topicsJson) : [{ topic: "Company policy" }, { topic: "Safety" }, { topic: "Systems walkthrough" }];
  const done = status === "COMPLETED" ? topics.length : status === "IN_PROGRESS" ? Math.ceil(topics.length / 2) : 0;
  await ensure("InductionAssignment", { companyId: C, employeeId, inductionProgramId: p.id }, {
    companyId: C, employeeId, inductionProgramId: p.id, assignedDate: d(s), targetDate: d(t), status,
    completedDate: status === "COMPLETED" ? d(t) : null, employeeConfirmed: status === "COMPLETED", confirmedAt: status === "COMPLETED" ? d(t) : null,
    checklistJson: JSON.stringify(topics.map((x, i) => ({ label: x.topic, done: i < done }))),
  }, { ref: name(employeeId), when: d(s) });
}

// ═══════════════════════════════════════════════════════════════════════
// LEARNING — plans, schedules and everything that hangs off a session
// ═══════════════════════════════════════════════════════════════════════

const PLANS = [
  { title: "Production Training Plan 2026-27", dept: DEPT.PROD, status: "APPROVED", stage: 5, approvedAt: "2026-04-20", budget: 320000, lines: [
    ["TP-002", 8, "Senthil Kumar", 25, 18000, "HIGH", true, "APPROVED", "WORKER", "INTERNAL"],
    ["TP-003", 9, "Senthil Kumar", 20, 12000, "MEDIUM", false, "SCHEDULED", "WORKER", "INTERNAL"],
    ["TP-004", 11, "Senthil Kumar", 6, 25000, "HIGH", false, "APPROVED", "WORKER", "INTERNAL"],
    ["TP-008", 1, "Dr. Ashok Varadan", 4, 60000, "MEDIUM", false, "APPROVED", "STAFF", "EXTERNAL"],
  ] },
  { title: "Quality Training Plan 2026-27", dept: DEPT.QUALITY, status: "UNDER_REVIEW", stage: 2, budget: 220000, lines: [
    ["TP-005", 9, "Kavitha Menon", 8, 16000, "HIGH", false, "APPROVED", "STAFF", "INTERNAL"],
    ["TP-006", 12, "Farah Siddiqui", 5, 40000, "HIGH", false, "SUBMITTED", "STAFF", "EXTERNAL"],
    ["TP-012", 2, "Farah Siddiqui", 4, 45000, "MEDIUM", false, "SUBMITTED", "STAFF", "EXTERNAL"],
  ] },
  { title: "Sales Capability Plan 2026-27", dept: DEPT.SALES, status: "SUBMITTED", stage: 1, budget: 150000, lines: [
    ["TP-007", 10, "Meena Raman", 10, 10000, "MEDIUM", false, "SUBMITTED", "STAFF", "INTERNAL"],
    ["TP-011", 1, "Dr. Ashok Varadan", 8, 22000, "HIGH", false, "SUBMITTED", "STAFF", "EXTERNAL"],
  ] },
  { title: "HR & Admin Training Plan 2026-27", dept: DEPT.HR, status: "DRAFT", stage: 0, budget: 90000, lines: [
    ["TP-009", 12, "Ravi Prasad", 50, 0, "HIGH", true, "DRAFT", "STAFF", "INTERNAL"],
    ["TP-010", 2, "Meena Raman", 6, 5000, "LOW", false, "DRAFT", "STAFF", "INTERNAL"],
  ] },
  { title: "IT Systems Training Plan 2026-27", dept: DEPT.IT, status: "RETURNED", stage: 1, budget: 100000, rejection: "Split the ERP course by module and re-submit with headcount.", lines: [
    ["TP-010", 11, "Meena Raman", 4, 5000, "MEDIUM", false, "RETURNED", "STAFF", "INTERNAL"],
  ] },
];
const PLAN = {};
for (const p of PLANS) {
  const exists = await prisma.trainingPlan.findFirst({ where: { companyId: C, title: p.title } });
  const lineTotal = p.lines.reduce((s, l) => s + l[4], 0);
  PLAN[p.title] = exists ?? await ensure("TrainingPlan", { companyId: C, title: p.title }, {
    companyId: C, year: "2026-27", departmentId: p.dept, title: p.title, status: p.status, currentStageOrder: p.stage,
    totalEstimatedCost: lineTotal, totalApprovedBudget: p.status === "APPROVED" ? p.budget : null,
    approvedByUserId: p.approvedAt ? ADMIN_USER : null, approvedAt: p.approvedAt ? d(p.approvedAt) : null,
    rejectionReason: p.rejection ?? null, rejectedByUserId: p.rejection ? ADMIN_USER : null, rejectedAt: p.rejection ? d("2026-10-30") : null,
  }, { ref: p.title, when: d("2026-04-05"), approvedAt: p.approvedAt ? d(p.approvedAt) : null });
  for (const [prog, month, trainer, count, cost, priority, isMandatory, status, traineeCategory, trainerType] of p.lines) {
    const pr = PROG[prog];
    await ensure("TrainingPlanLine", { companyId: C, trainingPlanId: PLAN[p.title].id, trainingProgramId: pr.id }, {
      companyId: C, trainingPlanId: PLAN[p.title].id, trainingProgramId: pr.id, competencyId: pr.competencyId, plannedMonth: month,
      trainerId: TR[trainer].id, trainingMethod: pr.method, duration: pr.duration, durationUnit: pr.durationUnit,
      participantCount: count, estimatedCost: cost, approvedAmount: status === "APPROVED" || status === "SCHEDULED" ? cost : null,
      priority, isMandatory, status, traineeCategory, trainerType, targetDepartments: JSON.stringify([p.dept]),
      schedulePeriod: "MONTH_WISE", monthFrom: month, monthTo: month, expectedOutcome: pr.learningOutcome,
      tnaReference: `TNA-2026-${String(pr.id).padStart(3, "0")}`,
    }, { ref: `${p.title} · ${pr.name}` });
  }
}

// Schedules — past (completed), today (in progress), upcoming, cancelled.
const SCHED = [
  { key: "fire-aug", prog: "TP-002", title: "Fire Safety & First Aid — Aug Batch", date: "2026-08-20", start: "09:30", end: "15:30", venue: VEN.hall, trainer: "Ravi Prasad", dept: DEPT.PROD, status: "COMPLETED", emps: [1059, 1060, 1061, 1062, 1063, 1064, 1065, 1066], assess: "TP-002" },
  { key: "5s-sep", prog: "TP-003", title: "5S & Kaizen — Plant 1", date: "2026-09-10", start: "09:00", end: "17:00", venue: VEN["Plant 1 Training Centre"], trainer: "Senthil Kumar", dept: DEPT.PROD, status: "COMPLETED", emps: [1067, 1068, 1069, 1070, 1071, 1072, 16, 17] },
  { key: "gdt-sep", prog: "TP-005", title: "GD&T Drawing Reading — QA", date: "2026-09-24", start: "09:30", end: "17:30", venue: VEN.roomB, trainer: "Kavitha Menon", dept: DEPT.QUALITY, status: "COMPLETED", emps: [17, 18, 19, 20, 1057, 1058] },
  { key: "comm-oct", prog: "TP-007", title: "Effective Business Communication — Oct", date: "2026-10-08", start: "10:00", end: "18:00", venue: VEN["Board Room"], trainer: "Meena Raman", dept: DEPT.SALES, status: "COMPLETED", emps: [1, 5, 9, 10, 11, 25, 26], assess: "TP-007" },
  { key: "cnc-oct", prog: "TP-004", title: "CNC Level 2 — OJT Batch 1", date: "2026-10-19", start: "08:30", end: "16:30", venue: VEN["Shop Floor Bay 3 (OJT)"], trainer: "Senthil Kumar", dept: DEPT.PROD, status: "COMPLETED", emps: [1061, 1062, 1063, 1064, 1065, 1066], assess: "TP-004" },
  { key: "posh-oct", prog: "TP-009", title: "POSH Awareness — All Staff (Online)", date: "2026-10-28", start: "15:00", end: "17:00", venue: VEN["Online — MS Teams"], trainer: "Ravi Prasad", dept: null, status: "COMPLETED", emps: [2, 3, 4, 6, 7, 8, 12, 13, 14, 15, 21, 22, 23, 24, 27, 28], link: "https://teams.example.com/l/posh-oct" },
  { key: "excel-nov", prog: "TP-010", title: "Advanced Excel — Accounts & HR", date: "2026-11-14", start: "14:00", end: "17:00", venue: VEN["Online — MS Teams"], trainer: "Meena Raman", dept: DEPT.ACCTS, status: "IN_PROGRESS", emps: [13, 14, 15, 16, 3, 4], link: "https://teams.example.com/l/excel-nov" },
  { key: "fire-nov", prog: "TP-002", title: "Fire Safety & First Aid — Nov Batch", date: "2026-11-21", start: "09:30", end: "15:30", venue: VEN.hall, trainer: "Ravi Prasad", dept: DEPT.PROD, status: "SCHEDULED", emps: [1067, 1068, 1069, 1070, 1071, 1072, 1073, 1074] },
  { key: "spc-dec", prog: "TP-006", title: "SPC for Quality Engineers", date: "2026-12-07", start: "09:30", end: "17:30", venue: VEN["Plant 1 Training Centre"], trainer: "Farah Siddiqui", dept: DEPT.QUALITY, status: "SCHEDULED", emps: [17, 18, 19, 20, 1057] },
  { key: "neg-jan", prog: "TP-011", title: "Customer Negotiation Skills Workshop", date: "2027-01-12", start: "09:30", end: "17:30", venue: VEN["Board Room"], trainer: "Dr. Ashok Varadan", dept: DEPT.SALES, status: "PENDING", emps: [5, 9, 10, 11, 25, 26, 1] },
  { key: "ftm-jan", prog: "TP-008", title: "First-Time Manager Programme — Cohort 1", date: "2027-01-20", start: "09:00", end: "17:00", venue: VEN.hall, trainer: "Dr. Ashok Varadan", dept: null, status: "SCHEDULED", emps: [1059, 1060, 13, 17, 21] },
  { key: "5s-nov-x", prog: "TP-003", title: "5S & Kaizen — Stores (cancelled)", date: "2026-11-05", start: "09:00", end: "17:00", venue: VEN["Plant 1 Training Centre"], trainer: "Senthil Kumar", dept: DEPT.PROD, status: "CANCELLED", emps: [1073, 1074, 1075] },
];
const hrs = (s, e) => { const [a, b] = s.split(":").map(Number); const [c, x] = e.split(":").map(Number); return (c * 60 + x - a * 60 - b) / 60; };
const S = {};
for (const s of SCHED) {
  const pr = PROG[s.prog];
  const line = await prisma.trainingPlanLine.findFirst({ where: { companyId: C, trainingProgramId: pr.id } });
  S[s.key] = await ensure("TrainingSchedule", { companyId: C, title: s.title }, {
    companyId: C, trainingProgramId: pr.id, trainingPlanLineId: line?.id ?? null, title: s.title,
    scheduledDate: d(s.date), startTime: s.start, endTime: s.end, duration: hrs(s.start, s.end), durationUnit: "HOURS",
    method: pr.method, venueId: s.venue.id, meetingLink: s.link ?? null, trainerId: TR[s.trainer].id,
    coordinator: "Priya Raman (HR)", maxParticipants: Math.max(s.emps.length + 4, 10), minParticipants: 4,
    targetDepartmentId: s.dept, targetEmployeeIds: JSON.stringify(s.emps), checklistId: CL.pre?.id ?? null,
    assessmentRequired: !!s.assess, feedbackRequired: true, certificationRequired: !!pr.certificationRequired,
    materials: `${pr.name} — participant handbook (PDF)`, status: s.status,
  }, { ref: s.title, when: d("2026-07-15") });
  s.row = S[s.key];
}

// Assessments for programs with a question group
const ASSESS = {};
for (const [prog, info] of Object.entries(QGROUP)) {
  const sched = SCHED.find((x) => x.assess === prog);
  for (const type of ["PRE", "POST"]) {
    const title = `${PROG[prog].name} — ${type === "PRE" ? "Pre" : "Post"}-Training Assessment`;
    ASSESS[`${prog}-${type}`] = await ensure("Assessment", { companyId: C, title }, {
      companyId: C, trainingProgramId: PROG[prog].id, trainingScheduleId: sched?.row.id ?? null, title,
      description: type === "PRE" ? "Baseline check before the session." : "Knowledge check after the session.",
      assessmentType: type, passingScore: info.passMark, durationMinutes: info.grp.durationMinutes, maxAttempts: type === "PRE" ? 1 : 2,
      questionIds: JSON.stringify(info.ids), promoteOnPass: type === "POST" && prog === "TP-004",
      promoteToLevelId: type === "POST" && prog === "TP-004" ? LV[3] : null,
    }, { ref: title });
  }
}
await ensure("Assessment", { companyId: C, title: "Annual Safety Refresher — Periodic Check" }, {
  companyId: C, trainingProgramId: PROG["TP-002"].id, title: "Annual Safety Refresher — Periodic Check",
  description: "Yearly re-check for employees whose fire safety certificate is due.", assessmentType: "PERIODIC",
  passingScore: 70, durationMinutes: 20, maxAttempts: 3, questionIds: JSON.stringify(QGROUP["TP-002"].ids), promoteOnPass: false,
});

// Per-session transactional rows
const ATT_PATTERN = ["PRESENT", "PRESENT", "PRESENT", "LATE", "PRESENT", "ABSENT", "PRESENT", "EXCUSED"];
const FEEDBACK = [
  "Very practical, would like more hands-on time.", "Trainer explained clearly with plant examples.",
  "Venue was a bit warm in the afternoon.", "Good session — handouts were useful.",
  "Pace was fast for beginners.", "Excellent, relevant to my daily work.",
];
let certSeq = 100;
let k = 0;
for (const s of SCHED) {
  const row = s.row;
  const pr = PROG[s.prog];
  const dur = hrs(s.start, s.end);
  for (const [i, employeeId] of s.emps.entries()) {
    if (!empById.has(employeeId)) continue;
    const upcoming = ["SCHEDULED", "PENDING"].includes(s.status);
    const nomStatus = s.status === "CANCELLED" ? "CANCELLED"
      : upcoming ? pick(["APPROVED", "APPROVED", "PENDING", "PENDING", "REJECTED", "RETURNED", "APPROVED"], i)
      : "APPROVED";
    const mgr = empById.get(employeeId)?.reportingManagerId ?? null;
    const nom = await ensure("TrainingNomination", { companyId: C, trainingScheduleId: row.id, employeeId }, {
      companyId: C, trainingScheduleId: row.id, employeeId, managerEmployeeId: mgr,
      reason: pr.isMandatory ? "MANDATORY" : pick(["SKILL_GAP", "TNA", "MANAGER", "PROMOTION", "NEW_JOINING", "PLAN"], i),
      priority: pick(["HIGH", "MEDIUM", "MEDIUM", "LOW"], i), nominationDate: new Date(d(s.date).getTime() - 20 * 864e5),
      status: nomStatus, currentStageOrder: nomStatus === "APPROVED" ? 2 : nomStatus === "PENDING" ? 1 : 1,
      approvedByUserId: nomStatus === "APPROVED" ? HR_USER : null, approvedAt: nomStatus === "APPROVED" ? new Date(d(s.date).getTime() - 12 * 864e5) : null,
      rejectionReason: nomStatus === "REJECTED" ? "Peak production week — nominate for the next batch." : nomStatus === "RETURNED" ? "Add the skill-gap reference from the matrix." : null,
      rejectedByUserId: nomStatus === "REJECTED" ? HR_USER : null, rejectedAt: nomStatus === "REJECTED" ? new Date(d(s.date).getTime() - 10 * 864e5) : null,
    }, { ref: `${name(employeeId)} → ${s.title}`, when: new Date(d(s.date).getTime() - 20 * 864e5),
      approvedAt: nomStatus === "APPROVED" ? new Date(d(s.date).getTime() - 12 * 864e5) : null,
      rejectedAt: nomStatus === "REJECTED" ? new Date(d(s.date).getTime() - 10 * 864e5) : null });

    if (s.status !== "COMPLETED" && s.status !== "IN_PROGRESS") continue;
    const att = s.status === "IN_PROGRESS" ? "PRESENT" : pick(ATT_PATTERN, i + k);
    const attended = att === "ABSENT" || att === "EXCUSED" ? 0 : att === "LATE" ? Number((dur * 0.85).toFixed(1)) : dur;
    const pct = Math.round((attended / dur) * 100);
    await ensure("TrainingAttendance", { companyId: C, trainingScheduleId: row.id, employeeId }, {
      companyId: C, trainingScheduleId: row.id, employeeId, nominationId: nom.id, status: att,
      attendedDuration: attended, scheduledDuration: dur, attendancePercent: pct, markedByUserId: HR_USER, markedAt: d(s.date),
      remarks: att === "LATE" ? "Joined after the first module." : att === "EXCUSED" ? "On approved leave." : null,
    }, { ref: `${name(employeeId)} · ${s.title}`, when: d(s.date) });
    if (s.status === "IN_PROGRESS" || attended === 0) continue;

    const base = 3 + ((i + k) % 3 === 0 ? 2 : (i + k) % 3 === 1 ? 1 : 0);
    await ensure("TrainingFeedback", { companyId: C, trainingScheduleId: row.id, employeeId }, {
      companyId: C, trainingScheduleId: row.id, employeeId, trainerRating: Math.min(5, base), contentRating: Math.min(5, base),
      venueRating: Math.max(2, base - 1), overallRating: Math.min(5, base), materialRating: Math.max(3, base - 1),
      durationRating: pick([3, 4, 4, 5], i), relevanceRating: Math.min(5, base + 0), learningOutcomeRating: Math.min(5, base),
      comments: pick(FEEDBACK, i + k), submittedAt: new Date(d(s.date).getTime() + 864e5),
    }, { ref: `${name(employeeId)} · ${s.title}`, when: new Date(d(s.date).getTime() + 864e5) });

    // assessment attempt
    let score = null, result = null;
    if (s.assess) {
      const info = QGROUP[s.assess];
      const assessment = ASSESS[`${s.assess}-POST`];
      const max = info.qs.reduce((t, q) => t + q[4], 0);
      const ratio = pick([0.95, 0.8, 0.6, 0.9, 0.5, 0.85, 1, 0.7], i + k);
      const total = Math.round(max * ratio);
      score = Math.round((total / max) * 100);
      result = score >= info.passMark ? "PASS" : "FAIL";
      const answers = info.qs.map((q, qi) => ({ questionId: info.ids[qi], answer: q[3] ?? "Answered in own words.", score: qi < info.qs.length - 1 || ratio > 0.8 ? q[4] : 0 }));
      await ensure("AssessmentAttempt", { companyId: C, assessmentId: assessment.id, employeeId }, {
        companyId: C, assessmentId: assessment.id, employeeId, answersJson: JSON.stringify(answers), questionIdsJson: JSON.stringify(info.ids),
        totalScore: total, maxScore: max, scorePercent: score, result, attemptNumber: 1, timeTakenSeconds: 600 + i * 45,
        startedAt: d(s.date), submittedAt: d(s.date),
      }, { ref: `${name(employeeId)} · ${assessment.title}`, when: d(s.date) });
      const pre = ASSESS[`${s.assess}-PRE`];
      await ensure("AssessmentAttempt", { companyId: C, assessmentId: pre.id, employeeId }, {
        companyId: C, assessmentId: pre.id, employeeId, questionIdsJson: JSON.stringify(info.ids),
        totalScore: Math.round(max * 0.45), maxScore: max, scorePercent: 45, result: "FAIL", attemptNumber: 1, timeTakenSeconds: 480,
        startedAt: d(s.date), submittedAt: d(s.date),
      }, { ref: `${name(employeeId)} · ${pre.title}`, when: d(s.date) });
    }

    // certificate for passers of certifying programs
    let certNo = null;
    if (pr.certificationRequired && result !== "FAIL") {
      certNo = `CERT-${pr.code}-${String(++certSeq).padStart(4, "0")}`;
      const existing = await prisma.trainingCertificate.findFirst({ where: { companyId: C, employeeId, trainingScheduleId: row.id } });
      if (existing) certNo = existing.certificateNumber;
      else await ensure("TrainingCertificate", { companyId: C, certificateNumber: certNo }, {
        companyId: C, employeeId, trainingScheduleId: row.id, trainingProgramId: pr.id, certificateNumber: certNo,
        issueDate: new Date(d(s.date).getTime() + 2 * 864e5),
        expiryDate: pr.validityMonths ? new Date(d(s.date).getTime() + pr.validityMonths * 30.4 * 864e5) : null, issuedByUserId: HR_USER,
      }, { ref: certNo, when: new Date(d(s.date).getTime() + 2 * 864e5) });
    }

    await ensure("TrainingHistory", { companyId: C, employeeId, trainingScheduleId: row.id }, {
      companyId: C, employeeId, trainingScheduleId: row.id, trainingProgramId: pr.id, programName: pr.name, competencyId: pr.competencyId,
      scheduledDate: d(s.date), method: pr.method, attendanceStatus: att, attendancePercent: pct, score, result,
      certificateNumber: certNo, certifiedDate: certNo ? d(s.date) : null, trainerId: TR[s.trainer].id, venueId: s.venue.id,
      duration: dur, cost: Math.round(Number(pr.estimatedCost ?? 0) / s.emps.length),
      effectivenessRating: pick(["EXCELLENT", "GOOD", "GOOD", "AVERAGE"], i + k), status: "COMPLETED",
    });

    // effectiveness for about two-thirds of completed attendees
    if ((i + k) % 3 !== 2) {
      const preS = pick([35, 40, 50, 45, 30, 55], i);
      const postS = Math.min(100, preS + pick([40, 30, 15, 35, 20, 45], i + k));
      const rating = postS - preS >= 35 ? "EXCELLENT" : postS - preS >= 25 ? "GOOD" : postS - preS >= 15 ? "AVERAGE" : "POOR";
      await ensure("TrainingEffectiveness", { companyId: C, trainingScheduleId: row.id, employeeId }, {
        companyId: C, trainingScheduleId: row.id, employeeId, preScore: preS, postScore: postS, scoreImprovement: postS - preS,
        level1Reaction: Math.min(5, base), level2Learning: postS, level3Behavior: Math.max(2, base - 1), level4Results: Math.max(2, base - 1),
        effectivenessRating: rating, evaluationStage: pick(["D30", "D60", "D90"], i),
        applicationOfLearning: Math.max(2, base - 1), behavioralChange: Math.max(2, base - 1), skillImprovement: Math.min(5, base),
        productivityImprovement: pick([3, 4, 3, 5], i), qualityImprovement: pick([4, 3, 4, 5], i),
        additionalTrainingRequired: rating === "POOR" || rating === "AVERAGE", followUpRequired: rating === "POOR",
        trainingOutcome: pick(["Applies the method independently on the line.", "Fewer rework cases since training.", "Uses the new template in all weekly reports.", "Still needs supervision on complex jobs."], i + k),
        recommendation: rating === "POOR" ? "Repeat the module with a mentor." : rating === "AVERAGE" ? "Pair with a buddy for 4 weeks." : "No further training needed this cycle.",
        evaluationDate: new Date(d(s.date).getTime() + 30 * 864e5),
      }, { ref: `${name(employeeId)} · ${s.title}`, when: new Date(d(s.date).getTime() + 30 * 864e5) });
    }
  }
  k++;

  if (s.status === "COMPLETED" || s.status === "IN_PROGRESS") {
    const fee = Number(pr.estimatedCost ?? 0);
    for (const [head, share, description] of [["TRAINER_FEE", 0.6, `Trainer fee — ${s.trainer}`], ["MATERIAL", 0.15, "Handbooks and printed material"], ["FOOD", 0.15, "Lunch and tea for participants"], ["VENUE", 0.1, s.venue.name]]) {
      const amount = Math.round(fee * share);
      if (amount <= 0) continue;
      await ensure("TrainingCostItem", { companyId: C, trainingScheduleId: row.id, head }, { companyId: C, trainingScheduleId: row.id, head, amount, description }, { ref: `${s.title} · ${head}`, when: d(s.date) });
    }
  }
}

// Monthly plans
const MONTHLY = [
  [2026, 9, DEPT.PROD, "COMPLETED", "Production Training Plan 2026-27", [["TP-003", "2026-09-10", "Senthil Kumar", "Plant 1 Training Centre", 8, "COMPLETED"]]],
  [2026, 11, DEPT.PROD, "APPROVED", "Production Training Plan 2026-27", [["TP-002", "2026-11-21", "Ravi Prasad", "hall", 8, "SCHEDULED"], ["TP-003", "2026-11-05", "Senthil Kumar", "Plant 1 Training Centre", 3, "CANCELLED"], ["TP-004", "2026-11-26", "Senthil Kumar", "Shop Floor Bay 3 (OJT)", 6, "PLANNED"]]],
  [2026, 12, DEPT.QUALITY, "SUBMITTED", "Quality Training Plan 2026-27", [["TP-006", "2026-12-07", "Farah Siddiqui", "Plant 1 Training Centre", 5, "PLANNED"], ["TP-005", "2026-12-15", "Kavitha Menon", "roomB", 6, "PLANNED"]]],
  [2027, 1, DEPT.SALES, "DRAFT", "Sales Capability Plan 2026-27", [["TP-011", "2027-01-12", "Dr. Ashok Varadan", "Board Room", 7, "PLANNED"], ["TP-008", "2027-01-20", "Dr. Ashok Varadan", "hall", 5, "POSTPONED"]]],
];
for (const [year, month, departmentId, status, planTitle, lines] of MONTHLY) {
  const exists = await prisma.monthlyTrainingPlan.findFirst({ where: { companyId: C, year, month, departmentId } });
  if (exists) continue;
  const mp = await ensure("MonthlyTrainingPlan", { companyId: C, year, month, departmentId }, {
    companyId: C, trainingPlanId: PLAN[planTitle].id, year, month, departmentId, status,
    remarks: status === "SUBMITTED" ? "Waiting for HOD review." : null,
    approvedByUserId: ["APPROVED", "COMPLETED"].includes(status) ? ADMIN_USER : null,
    approvedAt: ["APPROVED", "COMPLETED"].includes(status) ? new Date(Date.UTC(year, month - 2, 25)) : null,
  }, { ref: `${year}-${String(month).padStart(2, "0")}`, when: new Date(Date.UTC(year, month - 2, 20)),
    approvedAt: ["APPROVED", "COMPLETED"].includes(status) ? new Date(Date.UTC(year, month - 2, 25)) : null });
  for (const [prog, date, trainer, venue, count, lstatus] of lines) {
    const pr = PROG[prog];
    await prisma.monthlyTrainingPlanLine.create({ data: {
      companyId: C, monthlyPlanId: mp.id, trainingProgramId: pr.id, departmentId, employeeGroup: departmentId === DEPT.PROD ? "Operators" : "Staff",
      participantCount: count, trainerId: TR[trainer].id, plannedDate: d(date), duration: pr.duration, durationUnit: pr.durationUnit,
      venueId: VEN[venue].id, method: pr.method, budget: Number(pr.estimatedCost ?? 0), estimatedCost: Number(pr.estimatedCost ?? 0), status: lstatus,
    } });
    created.MonthlyTrainingPlanLine = (created.MonthlyTrainingPlanLine ?? 0) + 1;
  }
}

// Training needs
const NEEDS = [
  [1061, "TP-004", "COMP-MACH", "SK-CNC", "SKILL_GAP", "Matrix shows Beginner vs required Intermediate on CNC.", "HIGH", "APPROVED", 1, 2, "MEDIUM", "Set-up time 40% above standard.", "OJT"],
  [1062, "TP-004", "COMP-MACH", "SK-CNC", "SKILL_GAP", "Needs independent VMC set-up.", "HIGH", "APPROVED", 1, 2, "MEDIUM", "Depends on senior operator for every set-up.", "OJT"],
  [18, "TP-006", "COMP-QMS", "SK-SPC", "PERFORMANCE", "Cpk studies done incorrectly in two audits.", "HIGH", "SUBMITTED", 2, 3, "MEDIUM", "Customer audit finding risk.", "Workshop"],
  [19, "TP-012", "COMP-QMS", null, "AUDIT_FINDING", "IATF audit asked for more qualified internal auditors.", "CRITICAL", "PENDING", 2, 3, "MEDIUM", "Certification at risk.", "Classroom"],
  [5, "TP-011", "COMP-CUST", "SK-NEG", "MANAGER_RECOMMENDATION", "Discounts approved above matrix in Q2.", "MEDIUM", "APPROVED", 2, 3, "LOW", "Margin erosion on two key accounts.", "Workshop"],
  [9, "TP-007", "COMP-COMM", "SK-PRES", "EMPLOYEE_REQUEST", "Wants to present monthly reviews to customers.", "LOW", "RESOLVED", 2, 3, "LOW", "Better customer reviews.", "Classroom"],
  [1059, "TP-008", "COMP-LEAD", null, "PROMOTION", "Promoted to shift incharge in Sep.", "HIGH", "APPROVED", 1, 3, "HIGH", "Manages 9 operators without prior training.", "Seminar"],
  [1060, "TP-008", "COMP-LEAD", null, "SUCCESSION_PLANNING", "Successor for production manager role.", "MEDIUM", "SUBMITTED", 2, 3, "MEDIUM", "Bench strength for plant 2.", "Seminar"],
  [14, "TP-010", "COMP-DIGI", "SK-EXCEL", "CAREER_DEVELOPMENT", "Wants to automate the monthly reconciliation.", "LOW", "DRAFT", 2, 3, "LOW", "Saves ~2 days of close every month.", "Online"],
  [22, "TP-010", "COMP-DIGI", "SK-ERP", "TRANSFER", "Moved from stores to IT support.", "MEDIUM", "RETURNED", 1, 3, "HIGH", "Cannot handle L1 ERP tickets yet.", "Online"],
  [1073, "TP-002", "COMP-SAFE", "SK-FIRE", "NEW_JOINING", "Mandatory safety induction for new joiner.", "HIGH", "APPROVED", 1, 2, "MEDIUM", "Statutory requirement.", "Classroom"],
  [26, "TP-011", "COMP-CUST", "SK-NEG", "LEGAL_REGULATORY", "Contract terms negotiated without legal review.", "MEDIUM", "REJECTED", 2, 3, "LOW", "Contract risk.", "Workshop"],
];
for (const [employeeId, prog, comp, skill, source, reason, priority, status, cur, req, gapLevel, businessImpact, proposedMethod] of NEEDS) {
  if (!empById.has(employeeId)) continue;
  const approved = ["APPROVED", "RESOLVED"].includes(status);
  await ensure("TrainingNeedRequest", { companyId: C, employeeId, trainingProgramId: PROG[prog].id }, {
    companyId: C, employeeId, trainingProgramId: PROG[prog].id, competencyId: COMP[comp].id, skillId: skill ? SK[skill].id : null,
    source, reason, priority, status, currentStageOrder: approved ? 2 : status === "DRAFT" ? 0 : 1, tnaYear: 2026,
    tnaReference: `TNA-2026-${String(employeeId).padStart(4, "0")}`, category: PROG[prog].category,
    currentLevelId: LV[cur], requiredLevelId: LV[req], gapLevel, businessImpact, isMandatory: !!PROG[prog].isMandatory,
    proposedMethod, proposedTrainer: pick(["Senthil Kumar", "Kavitha Menon", "Dr. Ashok Varadan", "Farah Siddiqui"], employeeId),
    targetDate: d(pick(["2026-12-15", "2027-01-31", "2027-02-28"], employeeId)), estimatedCost: Number(PROG[prog].estimatedCost ?? 0) / 4,
    managerRemarks: pick(["Supported — schedule before year-end.", "Please align with the annual plan.", null], employeeId),
    approvedByUserId: approved ? HR_USER : null, approvedAt: approved ? d("2026-10-10") : null,
    rejectionReason: status === "REJECTED" ? "Covered by the legal team's contract checklist instead." : status === "RETURNED" ? "Attach the ERP skill assessment." : null,
    rejectedByUserId: status === "REJECTED" ? HR_USER : null, rejectedAt: status === "REJECTED" ? d("2026-10-12") : null,
  }, { ref: `${name(employeeId)} · ${PROG[prog].name}`, when: d("2026-09-28"), approvedAt: approved ? d("2026-10-10") : null,
    rejectedAt: status === "REJECTED" ? d("2026-10-12") : null });
}

// OJT
const OJT = [
  [1061, 14, "Senthil Kumar", "COMP-MACH", "TP-004", "2026-10-19", "2026-11-30", "IN_PROGRESS", "VMC set-up, G54 offsets, first-piece", "Set-up time down from 90 to 55 min.", null],
  [1062, 14, "Senthil Kumar", "COMP-MACH", "TP-004", "2026-10-19", "2026-11-30", "IN_PROGRESS", "VMC set-up, tool change", "Needs practice on tool length offsets.", null],
  [1063, 14, "Senthil Kumar", "COMP-MACH", "TP-004", "2026-08-01", "2026-09-15", "COMPLETED", "VMC set-up, program edit", "Runs set-ups independently.", 86],
  [1057, 12, "Kavitha Menon", "COMP-QMS", "TP-005", "2026-10-21", "2026-12-15", "IN_PROGRESS", "Height gauge, CMM basics", "Reading drawings well; CMM pending.", null],
  [1058, 12, "Kavitha Menon", "COMP-QMS", "TP-005", "2026-08-10", "2026-09-30", "COMPLETED", "Incoming inspection, sampling plans", "Signed off for incoming inspection.", 91],
  [1067, 16, "Senthil Kumar", "COMP-SAFE", "TP-003", "2026-09-12", "2026-10-12", "CANCELLED", "5S audit", "Transferred to stores before completion.", null],
];
for (const [employeeId, mentor, trainer, comp, prog, s, e, status, skillsCovered, observation, score] of OJT) {
  if (!empById.has(employeeId)) continue;
  await ensure("OjtAssignment", { companyId: C, employeeId, trainingProgramId: PROG[prog].id }, {
    companyId: C, employeeId, mentorEmployeeId: mentor, trainerId: TR[trainer].id, competencyId: COMP[comp].id, trainingProgramId: PROG[prog].id,
    startDate: d(s), endDate: d(e), checklistId: CL["OJT Sign-off Checklist"].id, skillsCovered, observation, status,
    assessmentId: ASSESS["TP-004-POST"]?.id && prog === "TP-004" ? ASSESS["TP-004-POST"].id : null, assessmentScore: score,
    signOffByUserId: status === "COMPLETED" ? HR_USER : null, signOffDate: status === "COMPLETED" ? d(e) : null,
    remarks: status === "CANCELLED" ? "Closed on transfer." : null,
  }, { ref: `${name(employeeId)} · OJT`, when: d(s) });
}

// IDPs
const IDP = [
  [5, "Key Account Negotiation", "Close two renewals without escalation on price.", "COMP-CUST", "SK-NEG", 2, 3, "TP-011", 1, "2026-10-01", "2027-03-31", "ACTIVE", "Shadowed Arun on the Lakshmi Auto renewal."],
  [1059, "Ready for Shift Incharge", "Lead a 9-person shift with zero safety incidents.", "COMP-LEAD", null, 1, 3, "TP-008", 13, "2026-09-15", "2027-06-30", "ACTIVE", "Completed first 6 weeks of coaching."],
  [18, "SPC Practitioner", "Own Cpk studies for all critical characteristics in cell 4.", "COMP-QMS", "SK-SPC", 2, 3, "TP-006", 12, "2026-11-01", "2027-02-28", "ACTIVE", null],
  [1063, "CNC Level 2 Certification", "Pass the CNC L2 assessment and run set-ups solo.", "COMP-MACH", "SK-CNC", 1, 2, "TP-004", 14, "2026-08-01", "2026-10-31", "COMPLETED", "Passed with 86%; signed off on 15 Sep."],
  [14, "Excel Automation", "Automate the monthly bank reconciliation.", "COMP-DIGI", "SK-EXCEL", 2, 3, "TP-010", 15, "2026-11-10", "2027-01-31", "ACTIVE", null],
  [22, "ERP L1 Support", "Close 80% of L1 ERP tickets without escalation.", "COMP-DIGI", "SK-ERP", 1, 3, "TP-010", 21, "2026-10-01", "2027-03-31", "ON_HOLD", "Paused during the server migration."],
  [9, "Customer Presentations", "Present monthly reviews to two key customers.", "COMP-COMM", "SK-PRES", 2, 3, "TP-007", 1, "2026-07-01", "2026-10-31", "COMPLETED", "Presented to both accounts in October."],
  [26, "Contract Basics", "Understand standard commercial terms.", "COMP-CUST", null, 2, 3, null, 1, "2026-06-01", "2026-09-30", "CANCELLED", "Replaced by legal review checklist."],
];
for (const [employeeId, title, goal, comp, skill, cur, tgt, prog, mentor, s, t, status, notes] of IDP) {
  if (!empById.has(employeeId)) continue;
  await ensure("IndividualDevelopmentPlan", { companyId: C, employeeId, title }, {
    companyId: C, employeeId, title, goal, competencyId: COMP[comp].id, skillId: skill ? SK[skill].id : null,
    currentLevelId: LV[cur], targetLevelId: LV[tgt], trainingProgramId: prog ? PROG[prog].id : null, mentorEmployeeId: mentor,
    startDate: d(s), targetDate: d(t), progressNotes: notes, status,
    approvedByUserId: status !== "CANCELLED" ? HR_USER : null, approvedAt: status !== "CANCELLED" ? d(s) : null,
  }, { ref: `${name(employeeId)} · ${title}`, when: d(s), approvedAt: status !== "CANCELLED" ? d(s) : null });
}

// Documents
const DOCS = [
  ["Fire Safety — Participant Handbook", "MATERIAL", "TP-002", null, null, "fire-safety-handbook.pdf", 1850000, "Issued to every batch."],
  ["CNC Level 2 — Set-up SOP", "MATERIAL", "TP-004", null, null, "cnc-l2-setup-sop.pdf", 960000, "Controlled copy rev C."],
  ["GD&T Quick Reference Card", "MATERIAL", "TP-005", null, null, "gdt-quick-reference.pdf", 420000, null],
  ["Fire Safety Aug Batch — Attendance Sheet", "ATTENDANCE_SHEET", "TP-002", "fire-aug", null, "fire-aug-attendance.pdf", 160000, "Signed by trainer."],
  ["POSH Awareness — Policy Document", "POLICY", "TP-009", null, null, "posh-policy-2026.pdf", 540000, "Approved by the IC on 1 Apr 2026."],
  ["SafeWork Consultants — Invoice Aug 2026", "INVOICE", "TP-002", "fire-aug", null, "safework-inv-aug2026.pdf", 95000, "Paid on 5 Sep."],
  ["CNC Level 2 Certificate — Sample", "CERTIFICATE", "TP-004", "cnc-oct", 1063, "cnc-l2-cert-sample.pdf", 210000, null],
  ["Communication Skills — Slide Deck", "MATERIAL", "TP-007", "comm-oct", null, "communication-deck.pptx", 3400000, "Shared after the session."],
];
for (const [title, docType, prog, sched, employeeId, file, fileSize, remarks] of DOCS) {
  await ensure("TrainingDocument", { companyId: C, title }, {
    companyId: C, title, docType, filePath: `training/${C}/${file}`, fileSize,
    mimeType: file.endsWith(".pptx") ? "application/vnd.openxmlformats-officedocument.presentationml.presentation" : "application/pdf",
    trainingProgramId: PROG[prog].id, trainingScheduleId: sched ? S[sched].id : null, employeeId, uploadedByUserId: HR_USER, remarks,
  }, { ref: title });
}

// External trainings
const EXT = [
  { title: "ISO 9001:2015 Internal Auditor Course", provider: "QualityFirst Institute", trainer: "Farah Siddiqui", prog: "TP-012", emps: [17, 19, 20], start: "2026-09-15", end: "2026-09-17", po: ["PO-2026-0512", 45000], inv: ["QF-INV-1189", 45000, "2026-09-20"], pay: ["PAID", 45000, "2026-10-05"], cert: true, status: "COMPLETED", part: "COMPLETED" },
  { title: "Leadership Essentials Seminar", provider: "LeadForward Academy", trainer: "Dr. Ashok Varadan", prog: "TP-008", emps: [1059, 1060], start: "2026-11-25", end: "2026-11-27", po: ["PO-2026-0598", 70000], inv: null, pay: ["UNPAID", 0, null], cert: false, status: "APPROVED", part: "NOMINATED" },
  { title: "Advanced CNC Programming (Fanuc)", provider: "TechSkill CNC Academy", trainer: "Manoj Pillai", prog: "TP-004", emps: [1063, 16], start: "2026-12-14", end: "2026-12-18", po: null, inv: null, pay: ["UNPAID", 0, null], cert: false, status: "SUBMITTED", part: "NOMINATED" },
  { title: "Negotiation Masterclass", provider: "Lumina Soft Skills", trainer: "Rekha Iyer", prog: "TP-011", emps: [5, 9], start: "2026-10-22", end: "2026-10-22", po: ["PO-2026-0560", 22000], inv: ["LSS-2026-077", 22000, "2026-10-25"], pay: ["PARTIAL", 11000, "2026-11-05"], cert: false, status: "IN_PROGRESS", part: "COMPLETED" },
  { title: "Excel Power Query Webinar", provider: "NetLearn Online", trainer: "NetLearn Faculty", prog: "TP-010", emps: [14, 15], start: "2026-08-12", end: "2026-08-12", po: null, inv: null, pay: ["UNPAID", 0, null], cert: false, status: "REJECTED", part: "NOMINATED", reject: "Same content covered by the internal Advanced Excel course." },
  { title: "SPC & MSA Workshop", provider: "QualityFirst Institute", trainer: "Farah Siddiqui", prog: "TP-006", emps: [18], start: "2027-01-28", end: "2027-01-29", po: null, inv: null, pay: ["UNPAID", 0, null], cert: false, status: "PLANNED", part: "NOMINATED" },
];
for (const x of EXT) {
  const exists = await prisma.externalTraining.findFirst({ where: { companyId: C, title: x.title } });
  if (exists) continue;
  const prv = PRV[x.provider];
  const et = await ensure("ExternalTraining", { companyId: C, title: x.title }, {
    companyId: C, title: x.title, providerName: x.provider, providerId: prv?.id ?? null, providerContact: prv?.contactName ?? null,
    trainerName: x.trainer, trainingProgramId: PROG[x.prog].id, employeeIds: JSON.stringify(x.emps), startDate: d(x.start), endDate: d(x.end),
    poNumber: x.po?.[0] ?? null, poAmount: x.po?.[1] ?? null, invoiceNumber: x.inv?.[0] ?? null, invoiceAmount: x.inv?.[1] ?? null,
    invoiceDate: x.inv ? d(x.inv[2]) : null, paymentStatus: x.pay[0], paidAmount: x.pay[1], paidDate: x.pay[2] ? d(x.pay[2]) : null,
    certificateIssued: x.cert, status: x.status, currentStageOrder: ["APPROVED", "IN_PROGRESS", "COMPLETED"].includes(x.status) ? 3 : 1,
    rejectionReason: x.reject ?? null,
  }, { ref: x.title, when: new Date(d(x.start).getTime() - 30 * 864e5),
    approvedAt: ["APPROVED", "IN_PROGRESS", "COMPLETED"].includes(x.status) ? new Date(d(x.start).getTime() - 20 * 864e5) : null,
    rejectedAt: x.status === "REJECTED" ? new Date(d(x.start).getTime() - 20 * 864e5) : null });
  for (const [i, employeeId] of x.emps.entries()) {
    let certificateId = null;
    if (x.cert) {
      const no = `EXT-${PROG[x.prog].code}-${employeeId}`;
      const c = await ensure("TrainingCertificate", { companyId: C, certificateNumber: no }, {
        companyId: C, employeeId, trainingProgramId: PROG[x.prog].id, certificateNumber: no, issueDate: d(x.end),
        expiryDate: new Date(d(x.end).getTime() + 36 * 30.4 * 864e5), issuedByUserId: HR_USER,
      }, { ref: no, when: d(x.end) });
      certificateId = c.id;
    }
    await prisma.externalTrainingParticipant.create({ data: {
      companyId: C, externalTrainingId: et.id, employeeId, status: x.part, certificateId,
      feedbackRating: x.part === "COMPLETED" || x.part === "ATTENDED" ? pick([5, 4, 4], i) : null,
      feedbackComments: x.part === "COMPLETED" ? "Well-structured; audit simulations were the best part." : x.part === "ATTENDED" ? "Useful role-plays." : null,
      effectivenessRating: x.part === "COMPLETED" ? pick(["EXCELLENT", "GOOD"], i) : null,
    } });
    created.ExternalTrainingParticipant = (created.ExternalTrainingParticipant ?? 0) + 1;
  }
}

console.log("\nCreated rows:");
for (const [m, n] of Object.entries(created).sort()) console.log(`  ${m.padEnd(30)} ${n}`);
if (Object.keys(created).length === 0) console.log("  (nothing — already seeded)");
await prisma.$disconnect();
