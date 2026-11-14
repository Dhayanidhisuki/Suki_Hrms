/**
 * Step 1 of the Neo Heights data onboarding — creates the Company, Unit, and
 * global org masters (Department/Designation/EmployeeType/Category) that
 * Employee/JobInfo rows for Neo Heights will reference.
 *
 * Source: Neo Heights.zip Phase 1 workbook, "Employee details" + "Org
 * structure" sheets, extracted read-only from ERPDB_NEO_HEIGHTS (2026-11-05).
 *
 * Idempotent (upsert by unique code) — safe to re-run.
 *   node scripts/seed-neo-heights-company-and-org.mjs
 */

import { readFileSync } from "node:fs";
import path from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
for (const line of readFileSync(path.join(ROOT, ".env"), "utf8").split("\n")) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
  if (!m) continue;
  const v = m[2].trim().replace(/^["']|["']$/g, "");
  if (!process.env[m[1]]) process.env[m[1]] = v;
}
const { PrismaClient } = await import("@prisma/client");
const prisma = new PrismaClient();

async function assertDatabase(expected) {
  const [{ db }] = await prisma.$queryRawUnsafe("SELECT DB_NAME() AS db");
  if (db !== expected) {
    console.error(`REFUSING TO RUN: connected to "${db}", not "${expected}".`);
    process.exit(1);
  }
}

// From Employee details + Org structure sheets
const DEPARTMENTS = [
  "ADMIN", "BUSINESS DEVELOPMENT", "FINANCE & ACCOUNTS", "HR", "HSE",
  "INTERIOR", "IT", "MGMT", "PANELS", "PROCUREMENT", "PROJECTS", "QA & QC",
  "WORKER",
];

const DESIGNATIONS = [
  "ACCOUNTS EXECUTIVE", "AGM", "ASSISTANT", "ASSISTANT MANAGER",
  "BUSINESS DEVELOPMENT MANAGER", "CEO", "CHRO", "CONSULTANT",
  "DEPUTY MANAGER", "DESIGN ENGINEER", "DESIGNER", "DGM",
  "DOCUMENT CONTROLLER", "DRIVER", "ELECTRICIAN", "ENGINEER",
  "ESTIMATION ENGINEER", "EXECUTIVE", "FITTER", "GENERAL MANAGER",
  "INCHARGE", "JCB-OPERATOR", "JUNIOR BUSTBER TECHNICIAN",
  "JUNIOR ENGINEER", "JUNIOR EXECUTIVE", "JUNIOR OFFICER",
  "JUNIOR SITE ENGINEER", "MACHINE- OPERATOR", "MANAGER",
  "MANAGER-CHENNAL PARTNER & MARKETING", "MEP - MECHANICAL ENGINEER",
  "OFFICER", "P&M MAINTENANCE", "PLANNING AND BILLING ENGINEER", "PLUMBER",
  "PRE SALES ASSOCIATE", "PROJECT MANAGER", "QA / QC ENGINEER",
  "QC ENGINEER", "QUANTITY SURVERYOR", "SAFETY OFFICER",
  "SENIOR DESIGN LEAD", "SENIOR ELECTRICAL ENGINEER", "SENIOR ELECTRICIAN",
  "SENIOR ENGINEER", "SENIOR EXECUTIVE", "SENIOR MANAGER", "SENIOR OFFICER",
  "SENIOR PLUMBER", "SENIOR PROJECT MANAGER", "SENIOR SITE ENGINEER",
  "SENIOR SUPERVISOR", "SENIOR TECHNICIAN", "SITE DRIVER", "SITE ENGINEER",
  "SITE ENGINEER - PEB", "SUPERVISOR", "TESTING ENGINEER", "VICE PRESIDENT",
];

const EMPLOYEE_TYPES = ["Permanent"];
const CATEGORIES = ["Employee"];

function pad(n, width) {
  return String(n).padStart(width, "0");
}

try {
  await assertDatabase("neohrms");

  const company = await prisma.company.upsert({
    where: { code: "NEOHEIGHTS" },
    update: { name: "Neo Heights" },
    create: { code: "NEOHEIGHTS", name: "Neo Heights" },
  });
  console.log(`Company: ${company.code} (id ${company.id})`);

  const unit = await prisma.unit.upsert({
    where: { companyId_code: { companyId: company.id, code: "NHB" } },
    update: { name: "Neo Heights" },
    create: { companyId: company.id, code: "NHB", name: "Neo Heights" },
  });
  console.log(`Unit: ${unit.code} (id ${unit.id})`);

  for (const [i, name] of DEPARTMENTS.entries()) {
    const code = `NHDEPT${pad(i + 1, 2)}`;
    await prisma.department.upsert({
      where: { code },
      update: { name },
      create: { code, name },
    });
  }
  console.log(`Departments upserted: ${DEPARTMENTS.length}`);

  for (const [i, name] of DESIGNATIONS.entries()) {
    const code = `NHDESG${pad(i + 1, 2)}`;
    await prisma.designation.upsert({
      where: { code },
      update: { name: name.slice(0, 100) },
      create: { code, name: name.slice(0, 100) },
    });
  }
  console.log(`Designations upserted: ${DESIGNATIONS.length}`);

  for (const [i, name] of EMPLOYEE_TYPES.entries()) {
    const code = `NHTYPE${pad(i + 1, 2)}`;
    await prisma.employeeType.upsert({
      where: { code },
      update: { name },
      create: { code, name },
    });
  }
  console.log(`Employee types upserted: ${EMPLOYEE_TYPES.length}`);

  for (const [i, name] of CATEGORIES.entries()) {
    const code = `NHCAT${pad(i + 1, 2)}`;
    await prisma.category.upsert({
      where: { code },
      update: { name },
      create: { code, name },
    });
  }
  console.log(`Categories upserted: ${CATEGORIES.length}`);

  console.log("\nStep 1 done.");
} finally {
  await prisma.$disconnect();
}
