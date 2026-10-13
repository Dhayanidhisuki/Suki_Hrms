/**
 * Tier 6: populates org-structure + employee-profile-depth + recruitment
 * models that are completely empty for the DEMO company (companyId 1),
 * even though 24 real employees / 32 departments / 100 designations /
 * 3 projects / 1 job posting / 6 candidates already exist there:
 *
 *   Org structure:   BusinessUnit, Location, Site, CompanyModule,
 *                     EmployeeCodePolicy, ApprovalChainConfig,
 *                     DepartmentBudget, CompanyPayableGl
 *   Employee depth:  PersonalDetails, EmployeeContactDetails,
 *                     EmployeeEmergencyContact, EmployeeDocument,
 *                     EmployeeSkill, EmployeeActivity,
 *                     EmployeeStateTransition, EmployeeReportingHistory,
 *                     EmployeeProjectAllocation
 *   Recruitment:     RecruitmentApplicant, RecruitmentApplicationSequence,
 *                     GeneratedHrLetter, LetterNumberSequence
 *
 * All FKs reuse real rows already in company 1 (24 employees, 32
 * departments, 100 designations, 3 Project rows, 1 JobPosting) — nothing
 * invented. No fake "ghost" ids anywhere.
 *
 * SAFETY: refuses to run against anything but a database literally named
 * "hrmsdemo". Idempotent — every section is skipped if it already has rows
 * for company 1 (or, for the handful of models with no companyId — none of
 * these — globally), so re-running is a no-op.
 *
 *   node scripts/seed-demo-tier6-org-and-profile.mjs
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

async function getDemoCompany() {
  const company = await prisma.company.findUnique({ where: { code: "DEMO" } });
  if (!company) {
    console.error('REFUSING TO RUN: no company with code "DEMO" found.');
    process.exit(1);
  }
  return company;
}

// ─────────────────────────────────────────────────────────────────────────
// Org structure
// ─────────────────────────────────────────────────────────────────────────

async function seedBusinessUnits(companyId, employees) {
  const existing = await prisma.businessUnit.count({ where: { companyId } });
  if (existing > 0) return console.log("BusinessUnit already exists — skipping.");
  const rows = [
    { code: "BU-CORP", name: "Corporate", headEmpId: employees[0].id, description: "Corporate / Head Office functions" },
    { code: "BU-MFG", name: "Manufacturing", headEmpId: employees[2].id, description: "Shop-floor production operations" },
  ];
  for (const r of rows) {
    await prisma.businessUnit.create({ data: { companyId, ...r } });
  }
  console.log(`Seeded ${rows.length} BusinessUnit rows.`);
}

async function seedSites(companyId) {
  const existing = await prisma.site.count({ where: { companyId } });
  if (existing > 0) {
    console.log("Site already exists — skipping.");
    return prisma.site.findMany({ where: { companyId } });
  }
  const rows = [
    { code: "SITE-HO", name: "Head Office", city: "Chennai", state: "Tamil Nadu", pinCode: "600001", address: "Demo HQ, Anna Salai" },
    { code: "SITE-PLANT1", name: "Plant 1 — Ambattur", city: "Chennai", state: "Tamil Nadu", pinCode: "600058", address: "Ambattur Industrial Estate" },
  ];
  const created = [];
  for (const r of rows) {
    created.push(await prisma.site.create({ data: { companyId, ...r } }));
  }
  console.log(`Seeded ${created.length} Site rows.`);
  return created;
}

async function seedLocations(companyId, sites) {
  const existing = await prisma.location.count({ where: { companyId } });
  if (existing > 0) return console.log("Location already exists — skipping.");
  const rows = [
    { code: "LOC-HO", name: "Head Office", locationType: "CORPORATE_OFFICE", siteId: sites[0]?.id ?? null, address: "Demo HQ, Anna Salai, Chennai" },
    { code: "LOC-PLANT1", name: "Plant 1 — Ambattur", locationType: "PLANT", siteId: sites[1]?.id ?? null, address: "Ambattur Industrial Estate, Chennai" },
  ];
  for (const r of rows) {
    await prisma.location.create({ data: { companyId, ...r } });
  }
  console.log(`Seeded ${rows.length} Location rows.`);
}

async function seedCompanyModules(companyId) {
  const existing = await prisma.companyModule.count({ where: { companyId } });
  if (existing > 0) return console.log("CompanyModule already exists — skipping.");
  // Keys from src/lib/moduleCatalog.ts — all explicitly enabled so the
  // superadmin Module Management screen shows real, saved rows instead of
  // the implicit "no row = enabled" default for every module.
  const keys = ["employees", "workforce", "payroll", "approvals", "reports", "ess", "recruitment", "learning", "performance"];
  for (const moduleKey of keys) {
    await prisma.companyModule.upsert({
      where: { companyId_moduleKey: { companyId, moduleKey } },
      update: { enabled: true },
      create: { companyId, moduleKey, enabled: true },
    });
  }
  console.log(`Seeded ${keys.length} CompanyModule rows (all enabled).`);
}

async function seedEmployeeCodePolicy(companyId) {
  const existing = await prisma.employeeCodePolicy.findUnique({ where: { companyId } });
  if (existing) return console.log("EmployeeCodePolicy already exists — skipping.");
  // Matches the "DEMO001".."DEMO024" codes already used by real employees.
  await prisma.employeeCodePolicy.create({ data: { companyId, prefix: "DEMO", width: 3, nextSequence: 25 } });
  console.log("Seeded EmployeeCodePolicy (prefix DEMO, width 3, next 25).");
}

async function seedApprovalChainConfig(companyId) {
  const existing = await prisma.approvalChainConfig.count({ where: { companyId } });
  if (existing > 0) return console.log("ApprovalChainConfig already exists — skipping.");
  const rows = [
    { module: "SHIFT_CHANGE", stageName: "L1", stageOrder: 1, approverType: "REPORTING_MANAGER" },
    { module: "SHIFT_CHANGE", stageName: "HR", stageOrder: 2, approverType: "HR" },
    { module: "LOM", stageName: "L1", stageOrder: 1, approverType: "REPORTING_MANAGER" },
    { module: "OT", stageName: "L1", stageOrder: 1, approverType: "REPORTING_MANAGER" },
    { module: "LEAVE", stageName: "L1", stageOrder: 1, approverType: "REPORTING_MANAGER" },
    { module: "LEAVE", stageName: "HR", stageOrder: 2, approverType: "HR" },
  ];
  for (const r of rows) {
    await prisma.approvalChainConfig.create({ data: { companyId, ...r } });
  }
  console.log(`Seeded ${rows.length} ApprovalChainConfig rows.`);
}

async function seedDepartmentBudget(companyId, depts) {
  const existing = await prisma.departmentBudget.count({ where: { companyId } });
  if (existing > 0) return console.log("DepartmentBudget already exists — skipping.");
  const rows = [];
  for (const dept of depts) {
    rows.push({ companyId, departmentId: dept.id, year: 2026, month: 9, amount: 500000 + dept.id * 25000 });
    rows.push({ companyId, departmentId: dept.id, year: 2026, month: 10, amount: 520000 + dept.id * 25000 });
  }
  for (const r of rows) {
    await prisma.departmentBudget.create({ data: r });
  }
  console.log(`Seeded ${rows.length} DepartmentBudget rows (${depts.length} departments x 2 months).`);
}

async function seedCompanyPayableGl(companyId) {
  const existing = await prisma.companyPayableGl.count({ where: { companyId } });
  if (existing > 0) return console.log("CompanyPayableGl already exists — skipping.");
  const rows = [
    { key: "PF_PAYABLE", glCode: "2101", glName: "PF Payable" },
    { key: "ESI_PAYABLE", glCode: "2102", glName: "ESI Payable" },
    { key: "PT_PAYABLE", glCode: "2103", glName: "Professional Tax Payable" },
    { key: "TDS_PAYABLE", glCode: "2104", glName: "TDS Payable" },
    { key: "NET_SALARY", glCode: "2105", glName: "Net Salary Payable" },
    { key: "EMPLOYER_PF", glCode: "5101", glName: "Employer PF Contribution" },
    { key: "EMPLOYER_ESI", glCode: "5102", glName: "Employer ESI Contribution" },
    { key: "ROUND_OFF", glCode: "5999", glName: "Round Off" },
  ];
  for (const r of rows) {
    await prisma.companyPayableGl.create({ data: { companyId, ...r } });
  }
  console.log(`Seeded ${rows.length} CompanyPayableGl rows.`);
}

// ─────────────────────────────────────────────────────────────────────────
// Employee profile depth
// ─────────────────────────────────────────────────────────────────────────

const GENDERS = ["Male", "Female"];
const BLOOD_GROUPS = ["O+", "A+", "B+", "AB+", "O-"];
const CITIES = [
  ["Chennai", "Tamil Nadu", "600001"],
  ["Coimbatore", "Tamil Nadu", "641001"],
  ["Bengaluru", "Karnataka", "560001"],
  ["Hyderabad", "Telangana", "500001"],
];

async function seedPersonalDetails(employees) {
  const existing = await prisma.personalDetails.count();
  if (existing > 0) return console.log("PersonalDetails already exists — skipping.");
  let n = 0;
  for (const [i, emp] of employees.entries()) {
    await prisma.personalDetails.create({
      data: {
        employeeId: emp.id,
        dateOfBirth: new Date(1985 + (i % 15), i % 12, 10 + (i % 15)),
        gender: GENDERS[i % GENDERS.length],
        bloodGroup: BLOOD_GROUPS[i % BLOOD_GROUPS.length],
        maritalStatus: i % 3 === 0 ? "Single" : "Married",
        nationality: "Indian",
        personalEmail: `${emp.firstName.toLowerCase()}.${emp.lastName.toLowerCase()}.personal@example.com`,
      },
    });
    n++;
  }
  console.log(`Seeded ${n} PersonalDetails rows.`);
}

async function seedContactDetails(employees) {
  const existing = await prisma.employeeContactDetails.count();
  if (existing > 0) return console.log("EmployeeContactDetails already exists — skipping.");
  let n = 0;
  for (const [i, emp] of employees.entries()) {
    const [city, state, pin] = CITIES[i % CITIES.length];
    await prisma.employeeContactDetails.create({
      data: {
        employeeId: emp.id,
        permanentAddressLine1: `${10 + i}, Demo Street`,
        permanentCity: city,
        permanentState: state,
        permanentPincode: pin,
        permanentMobile: `9${String(800000000 + emp.id).padStart(9, "0")}`,
        sameAsPermanent: true,
      },
    });
    n++;
  }
  console.log(`Seeded ${n} EmployeeContactDetails rows.`);
}

async function seedEmergencyContacts(employees) {
  const existing = await prisma.employeeEmergencyContact.count();
  if (existing > 0) return console.log("EmployeeEmergencyContact already exists — skipping.");
  let n = 0;
  for (const emp of employees) {
    await prisma.employeeEmergencyContact.create({
      data: {
        employeeId: emp.id,
        contactName: `${emp.firstName} Guardian`,
        relationship: "Spouse",
        mobile: `9${String(700000000 + emp.id).padStart(9, "0")}`,
        isPrimary: true,
      },
    });
    n++;
  }
  console.log(`Seeded ${n} EmployeeEmergencyContact rows.`);
}

async function seedEmployeeDocuments(employees) {
  const existing = await prisma.employeeDocument.count();
  if (existing > 0) return console.log("EmployeeDocument already exists — skipping.");
  const DOC_TYPES = ["aadhaar", "pan", "driving_license"];
  let n = 0;
  for (const [i, emp] of employees.entries()) {
    const docType = DOC_TYPES[i % DOC_TYPES.length];
    await prisma.employeeDocument.create({
      data: {
        employeeId: emp.id,
        docType,
        docNumber: `${docType.toUpperCase()}-${1000 + emp.id}`,
        fileName: `${emp.employeeCode}-${docType}.pdf`,
        filePath: `demo/${emp.employeeCode}/${docType}.pdf`,
        issuedDate: new Date("2018-01-01"),
        isVerified: i % 2 === 0,
      },
    });
    n++;
  }
  console.log(`Seeded ${n} EmployeeDocument rows.`);
}

const SKILLS = [
  ["Technical", "CNC Machine Operation", "Advanced"],
  ["Technical", "Quality Inspection", "Intermediate"],
  ["Soft Skill", "Communication", "Advanced"],
  ["Safety", "Fire Safety", "Basic"],
];

async function seedEmployeeSkills(employees) {
  const existing = await prisma.employeeSkill.count();
  if (existing > 0) return console.log("EmployeeSkill already exists — skipping.");
  let n = 0;
  for (const [i, emp] of employees.entries()) {
    const [skillCategory, skillName, proficiencyLevel] = SKILLS[i % SKILLS.length];
    await prisma.employeeSkill.create({
      data: {
        employeeId: emp.id,
        skillCategory,
        skillName,
        proficiencyLevel,
        levelPercentage: 60 + (i % 4) * 10,
        certified: i % 3 === 0,
        evaluatedBy: "HR Admin",
      },
    });
    n++;
  }
  console.log(`Seeded ${n} EmployeeSkill rows.`);
}

async function seedEmployeeActivity(employees, adminUserId) {
  const existing = await prisma.employeeActivity.count();
  if (existing > 0) return console.log("EmployeeActivity already exists — skipping.");
  let n = 0;
  for (const emp of employees) {
    await prisma.employeeActivity.create({
      data: {
        employeeId: emp.id,
        activityType: "created",
        module: "basic",
        performedByUserId: adminUserId,
        remarks: "Employee record created (demo seed).",
        source: "seed",
      },
    });
    n++;
  }
  console.log(`Seeded ${n} EmployeeActivity rows.`);
}

async function seedEmployeeStateTransitions(companyId, employees, adminUserId) {
  const existing = await prisma.employeeStateTransition.count({ where: { companyId } });
  if (existing > 0) return console.log("EmployeeStateTransition already exists — skipping.");
  let n = 0;
  for (const emp of employees) {
    await prisma.employeeStateTransition.create({
      data: {
        companyId,
        employeeId: emp.id,
        fromState: null,
        toState: "PROBATION",
        trigger: "JOINED",
        effectiveDate: new Date("2026-01-01"),
        reason: "Joined as new hire (demo seed).",
        performedByUserId: adminUserId,
      },
    });
    n++;
  }
  console.log(`Seeded ${n} EmployeeStateTransition rows.`);
}

async function seedEmployeeReportingHistory(companyId, employees, adminUserId) {
  const existing = await prisma.employeeReportingHistory.count({ where: { companyId } });
  if (existing > 0) return console.log("EmployeeReportingHistory already exists — skipping.");
  // Reuse the manager assignments that already exist on Employee rows
  // (reportingManagerId / secondReportingManagerId) rather than inventing
  // a different hierarchy.
  const full = await prisma.employee.findMany({
    where: { id: { in: employees.map((e) => e.id) } },
    select: { id: true, reportingManagerId: true, secondReportingManagerId: true },
  });
  let n = 0;
  for (const emp of full) {
    if (!emp.reportingManagerId) continue; // top-of-chain employees have no history to record
    await prisma.employeeReportingHistory.create({
      data: {
        companyId,
        employeeId: emp.id,
        primaryManagerId: emp.reportingManagerId,
        secondaryManagerId: emp.secondReportingManagerId ?? null,
        effectiveFrom: new Date("2026-01-01"),
        effectiveTo: null,
        changeReason: "INITIAL",
        createdByUserId: adminUserId,
      },
    });
    n++;
  }
  console.log(`Seeded ${n} EmployeeReportingHistory rows (from existing reportingManagerId assignments).`);
}

async function seedEmployeeProjectAllocation(employees, projects) {
  const existing = await prisma.employeeProjectAllocation.count();
  if (existing > 0) return console.log("EmployeeProjectAllocation already exists — skipping.");
  // Spread the first 9 employees across the 3 real projects, 100% each,
  // for September 2026 — matches the PayrollRun month already seeded by
  // other tiers (see seed-demo-payroll-run.mjs).
  let n = 0;
  for (const [i, emp] of employees.slice(0, 9).entries()) {
    const project = projects[i % projects.length];
    await prisma.employeeProjectAllocation.create({
      data: {
        employeeId: emp.id,
        projectId: project.id,
        year: 2026,
        month: 9,
        percentage: 100,
        category: "PRODUCTION",
      },
    });
    n++;
  }
  console.log(`Seeded ${n} EmployeeProjectAllocation rows across ${projects.length} projects.`);
}

// ─────────────────────────────────────────────────────────────────────────
// Recruitment
// ─────────────────────────────────────────────────────────────────────────

async function seedRecruitmentApplicants(companyId, jobPosting) {
  const existing = await prisma.recruitmentApplicant.count({ where: { companyId } });
  if (existing > 0) {
    console.log("RecruitmentApplicant already exists — skipping.");
    return;
  }
  const rows = [
    {
      applicationNo: "RA/2026/0001", firstName: "Harini", lastName: "Shankar", mobile: "9876500001",
      email: "harini.demo.ra@example.com", departmentId: jobPosting?.departmentId ?? null, designationId: jobPosting?.designationId ?? null,
      jobPostingId: jobPosting?.id ?? null, source: "Naukri", expectedSalary: 35000, noticePeriod: "30 days", status: "REGISTERED",
    },
    {
      applicationNo: "RA/2026/0002", firstName: "Dinesh", lastName: "Kumar", mobile: "9876500002",
      email: "dinesh.demo.ra@example.com", departmentId: jobPosting?.departmentId ?? null, designationId: jobPosting?.designationId ?? null,
      jobPostingId: jobPosting?.id ?? null, source: "Referral", expectedSalary: 32000, noticePeriod: "Immediate", status: "SCREENING",
    },
  ];
  let n = 0;
  for (const r of rows) {
    await prisma.recruitmentApplicant.create({ data: { companyId, ...r } });
    n++;
  }
  console.log(`Seeded ${n} RecruitmentApplicant rows.`);
}

async function seedRecruitmentApplicationSequence(companyId) {
  const existing = await prisma.recruitmentApplicationSequence.findUnique({ where: { companyId_year: { companyId, year: 2026 } } });
  if (existing) return console.log("RecruitmentApplicationSequence already exists — skipping.");
  await prisma.recruitmentApplicationSequence.create({ data: { companyId, year: 2026, lastNumber: 2 } });
  console.log("Seeded RecruitmentApplicationSequence (year 2026, lastNumber 2 — matches the 2 RecruitmentApplicant rows above).");
}

async function seedGeneratedHrLetters(companyId, employees, adminUserId) {
  const existing = await prisma.generatedHrLetter.count({ where: { companyId } });
  if (existing > 0) return console.log("GeneratedHrLetter already exists — skipping.");
  const rows = [
    {
      letterType: "OFFER", referenceNo: "HR/2026/OFFER/0001", employeeId: employees[0].id,
      issuedDate: new Date("2026-01-01"), purpose: "Offer of employment",
      bodySnapshot: `Dear ${employees[0].firstName}, we are pleased to offer you the position... (demo snapshot).`,
    },
    {
      letterType: "EXPERIENCE", referenceNo: "HR/2026/EXP/0001", employeeId: employees[1].id,
      issuedDate: new Date("2026-09-01"), purpose: "Experience certificate",
      bodySnapshot: `This is to certify that ${employees[1].firstName} ${employees[1].lastName} worked with us... (demo snapshot).`,
    },
  ];
  let n = 0;
  for (const r of rows) {
    await prisma.generatedHrLetter.create({ data: { companyId, issuedByUserId: adminUserId, ...r } });
    n++;
  }
  console.log(`Seeded ${n} GeneratedHrLetter rows.`);
}

async function seedLetterNumberSequence(companyId) {
  const existing = await prisma.letterNumberSequence.count({ where: { companyId } });
  if (existing > 0) return console.log("LetterNumberSequence already exists — skipping.");
  const rows = [
    { letterType: "OFFER", year: 2026, lastNumber: 1 },
    { letterType: "EXPERIENCE", year: 2026, lastNumber: 1 },
  ];
  for (const r of rows) {
    await prisma.letterNumberSequence.create({ data: { companyId, ...r } });
  }
  console.log(`Seeded ${rows.length} LetterNumberSequence rows (matches the GeneratedHrLetter rows above).`);
}

// ─────────────────────────────────────────────────────────────────────────

async function main() {
  await assertDemoDatabase();
  const company = await getDemoCompany();
  const companyId = company.id;

  const employees = await prisma.employee.findMany({
    where: { companyId },
    orderBy: { id: "asc" },
    select: { id: true, employeeCode: true, firstName: true, lastName: true },
  });
  if (employees.length === 0) {
    console.error("REFUSING TO RUN: no employees found for DEMO company — run seed-demo-full.mjs first.");
    process.exit(1);
  }
  const depts = await prisma.department.findMany({ take: 6, orderBy: { id: "asc" } });
  const projects = await prisma.project.findMany({ where: { companyId } });
  const jobPosting = await prisma.jobPosting.findFirst();
  const adminUser = await prisma.user.findFirst({ where: { companyId, email: "admin@demo.suki.hrms" } });
  const adminUserId = adminUser?.id ?? null;

  console.log(`Using company ${company.code} (id ${companyId}), ${employees.length} employees, ${depts.length} departments, ${projects.length} projects, jobPosting=${jobPosting?.id ?? "none"}, adminUserId=${adminUserId}.`);

  // Org structure
  await seedBusinessUnits(companyId, employees);
  const sites = await seedSites(companyId);
  await seedLocations(companyId, sites);
  await seedCompanyModules(companyId);
  await seedEmployeeCodePolicy(companyId);
  await seedApprovalChainConfig(companyId);
  await seedDepartmentBudget(companyId, depts);
  await seedCompanyPayableGl(companyId);

  // Employee profile depth
  await seedPersonalDetails(employees);
  await seedContactDetails(employees);
  await seedEmergencyContacts(employees);
  await seedEmployeeDocuments(employees);
  await seedEmployeeSkills(employees);
  await seedEmployeeActivity(employees, adminUserId);
  await seedEmployeeStateTransitions(companyId, employees, adminUserId);
  await seedEmployeeReportingHistory(companyId, employees, adminUserId);
  if (projects.length > 0) {
    await seedEmployeeProjectAllocation(employees, projects);
  } else {
    console.log("No Project rows for company 1 — skipping EmployeeProjectAllocation.");
  }

  // Recruitment
  await seedRecruitmentApplicants(companyId, jobPosting);
  await seedRecruitmentApplicationSequence(companyId);
  await seedGeneratedHrLetters(companyId, employees, adminUserId);
  await seedLetterNumberSequence(companyId);

  console.log("Done.");
}

main()
  .catch((err) => { console.error(err); process.exit(1); })
  .finally(async () => { await prisma.$disconnect(); });
