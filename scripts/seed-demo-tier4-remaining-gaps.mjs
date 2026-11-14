/**
 * Closes most of the remaining gaps from the full module audit:
 * Separation + Gratuity + F&F (needs a real separated employee — none
 * existed), Loans, Employee profile depth (KYC/Education/Experience/
 * Dependents/Passport/Assets), UserScope, GateLocation, GNR material
 * movement, Biometric sync history.
 *
 * NOT covered here (flagged, not done — too large for one pass):
 * Learning module depth beyond what's already seeded (TrainingAttendance,
 * Feedback, Skill/Competency, IDP, Induction, Certificates, Budgets — ~10
 * more models, 35-page module).
 *
 * SAFETY: refuses to run against anything but a database literally named
 * "hrmsdemo". Idempotent — skips a section if it already has rows.
 *
 *   node scripts/seed-demo-tier4-remaining-gaps.mjs
 */

import { readFileSync } from "node:fs";

for (const line of readFileSync(new URL("../.env", import.meta.url), "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
  if (!m) continue;
  const v = m[2].trim().replace(/^["']|["']$/g, "");
  if (!process.env[m[1]]) process.env[m[1]] = v;
}

const { PrismaClient } = await import("@prisma/client");
const { encryptField } = await import("../src/lib/crypto.ts");
const prisma = new PrismaClient();

async function assertDemoDatabase() {
  const [{ db }] = await prisma.$queryRawUnsafe("SELECT DB_NAME() AS db");
  if (db !== "hrmsdemo") {
    console.error(`REFUSING TO RUN: connected to database "${db}", not "hrmsdemo". Check DATABASE_URL.`);
    process.exit(1);
  }
  console.log(`Connected to "${db}" — confirmed safe to seed.`);
}

// ── Separation + Gratuity + F&F ────────────────────────────────────────────
async function seedSeparation(companyId, employees, adminUserId) {
  const fnfExisting = await prisma.fnFSettlement.count({ where: { companyId } });
  if (fnfExisting > 0) return console.log("FnFSettlement already exists — skipping separation/gratuity/F&F seed.");

  const emp = employees[13]; // pick an otherwise-unused employee
  let exitInterview = await prisma.exitInterview.findUnique({ where: { employeeId: emp.id } });
  if (!exitInterview) {
    await prisma.employee.update({ where: { id: emp.id }, data: { isActive: false, lifecycleState: "SEPARATED" } });
    exitInterview = await prisma.exitInterview.create({
      data: {
        employeeId: emp.id, exitDate: new Date("2026-10-31"), exitReason: "Better opportunity",
        exitType: "resignation", resignationDate: new Date("2026-09-30"), noticePeriodDays: 30,
        noticeServedDays: 31, clearanceStatus: "CLEARED", approvedLastWorkingDay: new Date("2026-10-31"), rehireEligible: true,
      },
    });
  }
  const clearanceCount = await prisma.exitClearanceCheck.count({ where: { exitInterviewId: exitInterview.id } });
  if (clearanceCount === 0) {
    for (const code of ["MANAGER", "IT", "FINANCE", "HR"]) {
      await prisma.exitClearanceCheck.create({ data: { exitInterviewId: exitInterview.id, checkCode: code, status: "CLEARED", clearedByUserId: adminUserId, clearedAt: new Date() } });
    }
  }
  console.log(`Separation set up for ${emp.employeeCode} — ExitInterview + 4 clearances, all CLEARED.`);

  let policy = await prisma.gratuityPolicy.findFirst({ where: { companyId, code: "GP-STD" } });
  if (!policy) {
    policy = await prisma.gratuityPolicy.create({
      data: { companyId, code: "GP-STD", policyName: "Standard Gratuity Policy", maxGratuityCeiling: 2000000, effectiveFrom: new Date("2026-04-01") },
    });
  }
  const existingGrat = await prisma.gratuityRecord.findFirst({ where: { companyId, employeeId: emp.id } });
  if (!existingGrat) {
    await prisma.gratuityRecord.create({
      data: {
        companyId, employeeId: emp.id, exitInterviewId: exitInterview.id,
        doj: new Date("2022-01-01"), separationDate: new Date("2026-10-31"), qualifyingServiceYears: 4.83,
        eligibilityStatus: "NOT_ELIGIBLE_SERVICE", eligibilityReason: "Less than 5 years of qualifying service.",
        status: "NOT_ELIGIBLE",
      },
    });
    console.log(`Seeded GratuityPolicy + a NOT_ELIGIBLE GratuityRecord for ${emp.employeeCode} (under 5 years' service — a realistic common case).`);
  }

  const existingFnF = await prisma.fnFSettlement.findFirst({ where: { companyId, employeeId: emp.id } });
  if (!existingFnF) {
    await prisma.fnFSettlement.create({
      data: {
        companyId, employeeId: emp.id, exitInterviewId: exitInterview.id, lastWorkingDay: new Date("2026-10-31"),
        unpaidSalary: 38000, leaveEncashment: 6500, leaveEncashmentDays: 5, noticePay: 0,
        totalPayable: 44500, totalRecovery: 0, netPayable: 44500, status: "submitted",
        submittedByUserId: adminUserId, submittedAt: new Date(),
      },
    });
    console.log(`Seeded FnFSettlement for ${emp.employeeCode} — status SUBMITTED, ready for Manager/Finance approval testing.`);
  }
}

// ── Loans ───────────────────────────────────────────────────────────────────
async function seedLoans(companyId, employees, adminUserId) {
  const existing = await prisma.loan.count({ where: { companyId } });
  if (existing > 0) return console.log("Loan rows already exist — skipping.");

  const loanType = await prisma.loanType.upsert({
    where: { code: "PERSONAL" }, update: {},
    create: { code: "PERSONAL", name: "Personal Loan", minAmount: 10000, maxAmount: 200000, description: "Interest-free personal loan." },
  });

  const DEFS = [
    { emp: employees[14], status: "pending", principal: 50000 },
    { emp: employees[15], status: "active", principal: 60000, installmentsPaid: 3 },
  ];
  for (const d of DEFS) {
    const tenure = 12;
    const installment = Math.round(d.principal / tenure);
    const loan = await prisma.loan.create({
      data: {
        companyId, employeeId: d.emp.id, loanTypeId: loanType.id, code: `LN-${d.emp.employeeCode}`,
        principal: d.principal, tenureMonths: tenure, installmentAmount: installment,
        disbursementDate: new Date("2026-08-01"), status: d.status, requestedByUserId: adminUserId,
        ...(d.status === "active" ? { approvedByUserId: adminUserId, approvedAt: new Date("2026-08-02"), disbursedByUserId: adminUserId, disbursedAt: new Date("2026-08-05") } : {}),
        principalPaid: (d.installmentsPaid ?? 0) * installment, installmentsPaid: d.installmentsPaid ?? 0,
        outstandingBalance: d.principal - (d.installmentsPaid ?? 0) * installment,
      },
    });
    if (d.status === "active") {
      for (let i = 1; i <= (d.installmentsPaid ?? 0); i++) {
        await prisma.loanInstallment.create({
          data: { loanId: loan.id, installmentNumber: i, dueDate: new Date(2026, 8 + i, 1), principalComponent: installment, interestComponent: 0, totalAmount: installment, status: "deducted", deductedAt: new Date(2026, 8 + i, 1) },
        });
      }
    }
    console.log(`Loan ${loan.code} for ${d.emp.employeeCode} — ${d.status}.`);
  }
}

// ── Employee profile depth ─────────────────────────────────────────────────
async function seedProfileDepth(employees) {
  const existing = await prisma.employeeKyc.count({ where: { employeeId: { in: employees.map((e) => e.id) } } });
  if (existing > 0) return console.log("EmployeeKyc rows already exist — skipping profile-depth seed.");

  const picks = employees.slice(0, 6);
  for (const [i, emp] of picks.entries()) {
    await prisma.employeeKyc.create({
      data: {
        employeeId: emp.id, pfNumber: `PF${1000 + i}`, uanNumber: `UAN${100000000 + i}`,
        panNumberEnc: encryptField(`ABCDE${1000 + i}F`), aadhaarNumberEnc: encryptField(`${900000000000 + i}`),
        verificationStatus: i % 2 === 0 ? "verified" : "pending",
      },
    });
    await prisma.employeeBankDetail.upsert({
      where: { employeeId: emp.id }, update: {},
      create: { employeeId: emp.id, bankName: "State Bank of India", branchName: "Chennai Main", accountNumber: `${30000000000 + i}`, ifscCode: "SBIN0001234", accountType: "savings" },
    });
    await prisma.employeeEducation.create({ data: { employeeId: emp.id, qualification: "B.E.", institution: "Anna University", yearOfPassing: 2018, percentage: 72.5 } });
    await prisma.employeeExperience.create({ data: { employeeId: emp.id, companyName: "Previous Employer Pvt Ltd", designation: "Associate", fromDate: new Date("2018-06-01"), toDate: new Date("2021-12-31") } });
    await prisma.employeeDependent.create({ data: { employeeId: emp.id, name: "Dependent " + emp.employeeCode, relationship: "spouse" } });
    await prisma.employeePassport.create({ data: { employeeId: emp.id, passportNumber: `N${1000000 + i}`, countryOfIssue: "India", verificationStatus: "verified" } });
  }
  console.log(`Seeded KYC/bank/education/experience/dependent/passport for ${picks.length} employees.`);

  const assetDefs = [["LAPTOP", "Laptop"], ["MOBILE", "Mobile Phone"], ["ID_CARD", "ID Card"]];
  const assets = [];
  for (const [code, name] of assetDefs) {
    assets.push(await prisma.assetMaster.upsert({ where: { code }, update: { name }, create: { code, name } }));
  }
  for (const [i, emp] of picks.slice(0, 3).entries()) {
    await prisma.employeeAssetAllocation.create({ data: { employeeId: emp.id, assetMasterId: assets[i % assets.length].id, serialNumber: `SN-${1000 + i}`, assetValue: 45000 } });
  }
  console.log(`Seeded ${assets.length} AssetMaster rows + 3 allocations.`);
}

// ── Admin / misc ────────────────────────────────────────────────────────────
async function seedUserScope(companyId, adminUserId) {
  const existing = await prisma.userScope.count({ where: { companyId } });
  if (existing > 0) return console.log("UserScope already exists — skipping.");
  const hrLogin = await prisma.user.findUnique({ where: { email: "hr.demo@suki.hrms" } });
  if (!hrLogin) return console.log("hr.demo login not found — skipping UserScope.");
  const dept = await prisma.department.findFirst({ where: { code: "30" } }); // HR
  await prisma.userScope.create({ data: { companyId, userId: hrLogin.id, scopeType: "DEPARTMENT", scopeValues: String(dept?.id ?? ""), isActive: true, createdByUserId: adminUserId } });
  console.log("Seeded 1 UserScope example (HR login scoped to HR department).");
}

async function seedGateAndBiometric(companyId, adminUserId) {
  const existing = await prisma.gateLocation.count({ where: { companyId } });
  if (existing === 0) {
    await prisma.gateLocation.create({ data: { companyId, code: "GATE-1", name: "Main Gate" } });
    console.log("Seeded 1 GateLocation.");
  } else {
    console.log("GateLocation already exists — skipping.");
  }

  const gnrExisting = await prisma.gateNumberRegister.count({ where: { companyId } });
  if (gnrExisting === 0) {
    const DEFS = [
      { gnrNo: "GNR/IN/0001", dcNo: "DC-1001", movementType: "MATERIAL_INWARD", status: "INWARD_RECORDED" },
      { gnrNo: "GNR/OUT/0001", dcNo: "DC-1002", movementType: "MATERIAL_OUTWARD", status: "AWAITING_AUTHORIZATION" },
    ];
    for (const d of DEFS) {
      await prisma.gateNumberRegister.create({ data: { companyId, ...d, counterpartyType: "SUPPLIER", counterpartyName: "Acme Logistics", dcDate: new Date() } });
    }
    console.log(`Seeded ${DEFS.length} GateNumberRegister rows.`);
  } else {
    console.log("GateNumberRegister already exists — skipping.");
  }

  const syncExisting = await prisma.biometricSyncRun.count({ where: { companyId } });
  if (syncExisting === 0) {
    await prisma.biometricSyncRun.create({
      data: {
        companyId, trigger: "scheduled", rangeStart: new Date("2026-10-05"), rangeEnd: new Date("2026-10-06"),
        status: "success", rowsFetched: 48, daysCreated: 40, daysUpdated: 8, daysUnchanged: 0,
        triggeredByUserId: adminUserId, finishedAt: new Date(),
      },
    });
    console.log("Seeded 1 BiometricSyncRun (success).");
  } else {
    console.log("BiometricSyncRun already exists — skipping.");
  }
}

async function main() {
  await assertDemoDatabase();
  const company = await prisma.company.findUnique({ where: { code: "DEMO" } });
  if (!company) { console.error('No "DEMO" company found.'); process.exit(1); }
  const admin = await prisma.user.findUnique({ where: { email: "admin@demo.suki.hrms" } });
  const employees = await prisma.employee.findMany({ where: { companyId: company.id }, orderBy: { id: "asc" } });

  await seedSeparation(company.id, employees, admin.id);
  await seedLoans(company.id, employees, admin.id);
  await seedProfileDepth(employees);
  await seedUserScope(company.id, admin.id);
  await seedGateAndBiometric(company.id, admin.id);

  console.log("Done.");
}

main()
  .catch((err) => { console.error(err); process.exit(1); })
  .finally(async () => { await prisma.$disconnect(); });
