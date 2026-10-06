/**
 * Seeds enough org data (shift, leave types, unit, levels, rating scale, a
 * performance cycle) plus ~24 fictional employees — in a 3-level reporting
 * hierarchy — and 3 extra login users (HR admin, a manager, a plain
 * employee) into the "DEMO" company, so every module has something real to
 * click through: ESS, Approvals (RM->HR chains have someone to route to),
 * Performance (goal/assessment flow), attendance/leave masters.
 *
 * SAFETY: refuses to run against any database whose name isn't exactly
 * "hrmsdemo" — this must never touch suki_hrms or kun_hrms. Idempotent:
 * every write is an upsert or an existence check first, safe to re-run.
 *
 *   node scripts/seed-demo-full.mjs
 */

import { readFileSync } from "node:fs";

for (const line of readFileSync(new URL("../.env", import.meta.url), "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
  if (!m) continue;
  const v = m[2].trim().replace(/^["']|["']$/g, "");
  if (!process.env[m[1]]) process.env[m[1]] = v;
}

const { PrismaClient } = await import("@prisma/client");
const bcrypt = (await import("bcryptjs")).default;
const prisma = new PrismaClient();

const DEMO_LOGIN_PASSWORD = "Demo@12345";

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

async function seedOrgBasics(companyId) {
  const employeeTypes = {};
  for (const [code, name] of [["2", "PERMANENT"], ["3", "CONTRACT"]]) {
    employeeTypes[name] = await prisma.employeeType.upsert({
      where: { code },
      update: { name },
      create: { code, name },
    });
  }
  // Keep the pre-existing INTERN type too.
  const intern = await prisma.employeeType.findUnique({ where: { code: "1" } });
  if (intern) employeeTypes.INTERN = intern;

  const unit = await prisma.unit.upsert({
    where: { companyId_code: { companyId, code: "DEMO-001" } },
    update: { name: "Head Office" },
    create: { companyId, code: "DEMO-001", name: "Head Office", address: "Demo HQ" },
  });

  const grade = await prisma.grade.findFirst({ where: { code: "JE1" } });
  const levelRows = [];
  for (const [code, name] of [["L1", "Junior"], ["L2", "Mid"], ["L3", "Senior"]]) {
    const existing = await prisma.level.findFirst({ where: { code, gradeId: grade?.id ?? null } });
    const level = existing
      ? await prisma.level.update({ where: { id: existing.id }, data: { name } })
      : await prisma.level.create({ data: { code, name, gradeId: grade?.id ?? null } });
    levelRows.push(level);
  }

  const shift = await prisma.shiftMaster.upsert({
    where: { code: "DEMO-GEN" },
    update: { name: "General Shift", startTime: "09:00", endTime: "18:00" },
    create: { code: "DEMO-GEN", name: "General Shift", startTime: "09:00", endTime: "18:00", graceMinutes: 10, breakMinutes: 30 },
  });

  const leaveTypes = {};
  for (const [code, name, days, carryForward] of [
    ["CL", "Casual Leave", 12, false],
    ["SL", "Sick Leave", 12, false],
    ["EL", "Earned Leave", 15, true],
  ]) {
    leaveTypes[code] = await prisma.leaveMaster.upsert({
      where: { code },
      update: { name, defaultAnnualDays: days, carryForwardAllowed: carryForward },
      create: { code, name, defaultAnnualDays: days, carryForwardAllowed: carryForward, isPaid: true },
    });
  }

  for (const [code, label, grade_, min, max, sortOrder] of [
    ["A_PLUS", "Outstanding", "A+", 90, 120, 1],
    ["A", "Exceeds Expectations", "A", 75, 89.99, 2],
    ["B", "Meets Expectations", "B", 60, 74.99, 3],
    ["C", "Needs Improvement", "C", 40, 59.99, 4],
    ["D", "Unsatisfactory", "D", 0, 39.99, 5],
  ]) {
    await prisma.ratingScale.upsert({
      where: { companyId_code: { companyId, code } },
      update: { label, grade: grade_, minScore: min, maxScore: max, sortOrder },
      create: { companyId, code, label, grade: grade_, minScore: min, maxScore: max, sortOrder },
    });
  }

  return { employeeTypes, unit, levels: levelRows, shift, leaveTypes };
}

async function seedPerformanceCycle(companyId) {
  return prisma.performanceCycle.upsert({
    where: { companyId_code: { companyId, code: "FY2026-27" } },
    update: {},
    create: {
      companyId,
      code: "FY2026-27",
      name: "FY 2026-27 Annual Cycle",
      cycleType: "ANNUAL",
      startDate: new Date("2026-04-01"),
      endDate: new Date("2027-03-31"),
      goalSettingStart: new Date("2026-04-01"),
      goalSettingEnd: new Date("2026-04-30"),
      status: "ACTIVE",
    },
  });
}

const FIRST_NAMES = ["Arun", "Priya", "Karthik", "Divya", "Suresh", "Lakshmi", "Vijay", "Anitha", "Ramesh", "Kavitha", "Senthil", "Meena", "Prakash", "Sangeetha", "Mohan", "Revathi", "Ganesh", "Deepa", "Rajesh", "Nithya", "Bala", "Shanthi", "Vignesh", "Pooja"];
const LAST_NAMES = ["Kumar", "Raman", "Pillai", "Nair", "Iyer", "Rao", "Shankar", "Murthy", "Reddy", "Menon"];

async function seedEmployees(companyId, org) {
  const deptCodes = ["20", "30", "40", "50", "60", "300"]; // SALES, HR, PRODUCTION, ACCOUNTS, QUALITY, IT & SYSTEM
  const depts = await prisma.department.findMany({ where: { code: { in: deptCodes } } });
  const designations = await prisma.designation.findMany({ take: 20, orderBy: { id: "asc" } });

  const existingCount = await prisma.employee.count({ where: { companyId } });
  if (existingCount > 0) {
    console.log(`${existingCount} employees already exist for DEMO — skipping employee creation (idempotent, not re-seeding).`);
    return await prisma.employee.findMany({ where: { companyId }, select: { id: true, employeeCode: true, firstName: true, lastName: true, userId: true } });
  }

  let seq = 1;
  const nextCode = () => `DEMO${String(seq++).padStart(3, "0")}`;
  const created = [];

  for (let d = 0; d < depts.length; d++) {
    const dept = depts[d];
    const manager = await createOneEmployee(companyId, org, nextCode(), dept, designations[(d * 3) % designations.length], null, d);
    created.push(manager);

    for (let i = 0; i < 3; i++) {
      const report = await createOneEmployee(companyId, org, nextCode(), dept, designations[(d * 3 + i + 1) % designations.length], manager.id, d * 3 + i + 1);
      created.push(report);
    }
  }
  console.log(`Created ${created.length} employees across ${depts.length} departments.`);
  return created;
}

async function createOneEmployee(companyId, org, code, dept, designation, managerId, seedIndex) {
  const firstName = FIRST_NAMES[seedIndex % FIRST_NAMES.length];
  const lastName = LAST_NAMES[seedIndex % LAST_NAMES.length];
  const joinDate = new Date(2022, (seedIndex % 12), 1 + (seedIndex % 20));
  const level = org.levels[seedIndex % org.levels.length];

  const employee = await prisma.employee.create({
    data: {
      companyId,
      employeeCode: code,
      firstName,
      lastName,
      status: "active",
      lifecycleState: "CONFIRMED",
      reportingManagerId: managerId,
      isActive: true,
      jobInfos: {
        create: {
          departmentId: dept.id,
          designationId: designation.id,
          employeeTypeId: org.employeeTypes.PERMANENT.id,
          unitId: org.unit.id,
          levelId: level.id,
          shiftMasterId: org.shift.id,
          joinDate,
          effectiveFrom: joinDate,
        },
      },
    },
  });
  return employee;
}

async function seedLoginUsers(companyId, employees) {
  const roles = await prisma.role.findMany({ where: { companyId } });
  const hrAdminRole = roles.find((r) => r.code === "hr-admin");
  const passwordHash = await bcrypt.hash(DEMO_LOGIN_PASSWORD, 10);

  // employees[0] is dept 1's manager (HR dept, per deptCodes order index 1) —
  // pick a manager with reports for the "manager" login, and a leaf employee
  // for the plain "employee" login.
  const managerEmp = employees.find((e) => employees.some((x) => x.reportingManagerId === e.id)) ?? employees[0];
  const hrEmp = employees[1] ?? employees[0];
  const leafEmp =
    employees.find((e) => e.id !== managerEmp.id && e.id !== hrEmp.id && !employees.some((x) => x.reportingManagerId === e.id)) ??
    employees[employees.length - 1];

  const logins = [
    { label: "HR Admin test login", email: "hr.demo@suki.hrms", employee: hrEmp, roleId: hrAdminRole?.id ?? null },
    { label: "Manager test login", email: "manager.demo@suki.hrms", employee: managerEmp, roleId: null },
    { label: "Employee test login", email: "employee.demo@suki.hrms", employee: leafEmp, roleId: null },
  ];

  for (const l of logins) {
    if (!l.employee) continue;
    const existingByEmail = await prisma.user.findUnique({ where: { email: l.email } });
    if (existingByEmail) {
      console.log(`${l.label} (${l.email}) already exists — skipping.`);
      continue;
    }
    const freshEmployee = await prisma.employee.findUnique({ where: { id: l.employee.id } });
    if (freshEmployee?.userId) {
      console.log(`${l.label}: employee ${freshEmployee.employeeCode} already has a login — skipping.`);
      continue;
    }
    const user = await prisma.user.create({
      data: { email: l.email, passwordHash, companyId, roleId: l.roleId, loginId: l.employee.employeeCode },
    });
    await prisma.employee.update({ where: { id: l.employee.id }, data: { userId: user.id } });
    console.log(`${l.label}: ${l.email} / ${DEMO_LOGIN_PASSWORD} (employee ${l.employee.employeeCode})`);
  }
}

async function main() {
  await assertDemoDatabase();
  const company = await getDemoCompany();
  console.log(`Seeding into company "${company.code}" (id ${company.id})`);

  const org = await seedOrgBasics(company.id);
  await seedPerformanceCycle(company.id);
  const employees = await seedEmployees(company.id, org);
  await seedLoginUsers(company.id, employees);

  console.log("Done.");
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
